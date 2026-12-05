import * as fs from 'node:fs';
import * as http from 'node:http';
import * as os from 'node:os';
import * as path from 'node:path';
import express from 'express';
import type { ErrorRequestHandler, NextFunction, Request, Response } from 'express';
import { WebSocket, WebSocketServer } from 'ws';
import type { RawData } from 'ws';
import { WS_PATH, parseFlightResult, parsePilotRef } from '../shared/protocol';
import type { ClientMessage, ServerInfo, ServerMessage } from '../shared/protocol';
import { Leaderboard } from './leaderboard';
import { RateLimiter } from './rate-limit';

// Paths are resolved against the working directory so this file behaves the same under tsx and
// when bundled to dist/server/index.mjs.
const PORT = parsePort(process.env['PORT']);
const PUBLIC_URL = parsePublicUrl(process.env['PUBLIC_URL']);
const STATIC_DIR = path.resolve(
  process.cwd(),
  process.env['STATIC_DIR'] || 'dist/first-version/browser',
);
const DATA_FILE = path.resolve(process.cwd(), process.env['DATA_FILE'] || 'data/leaderboard.json');
const TRUST_PROXY = parseTrustProxy(process.env['TRUST_PROXY']);

const HEARTBEAT_MS = 30_000;
const HASHED_ASSET = /-[A-Z0-9]{8}\.[a-z0-9]+$/;

function parsePort(value: string | undefined): number {
  const port = Number(value);
  return Number.isInteger(port) && port > 0 && port < 65_536 ? port : 8787;
}

/**
 * Behind a cloud host's proxy, TRUST_PROXY=<hops> makes rate limits see real client IPs.
 * Default: only trust a local reverse proxy / tunnel agent, so clients can't spoof X-Forwarded-For.
 */
function parseTrustProxy(value: string | undefined): number | string {
  const hops = Number(value);
  return Number.isInteger(hops) && hops > 0 ? hops : 'loopback';
}

function parsePublicUrl(value: string | undefined): string | null {
  const trimmed = value?.trim().replace(/\/+$/, '');
  if (!trimmed) {
    return null;
  }
  try {
    new URL(trimmed);
  } catch {
    console.warn(`[server] Ignoring PUBLIC_URL "${value}": not an absolute URL.`);
    return null;
  }
  return trimmed;
}

/** Private LAN addresses first, then other interfaces; virtual adapters and link-local last. */
function lanUrls(port: number): string[] {
  const candidates: { url: string; rank: number }[] = [];
  for (const [name, addresses] of Object.entries(os.networkInterfaces())) {
    const virtual = /^(docker|br-|veth|vboxnet|vmnet|virbr|utun|tun|tap|zt|tailscale|bridge)/i.test(
      name,
    );
    for (const address of addresses ?? []) {
      if (address.family !== 'IPv4' || address.internal) {
        continue;
      }
      const ip = address.address;
      let rank = /^192\.168\./.test(ip)
        ? 0
        : /^10\./.test(ip)
          ? 1
          : /^172\.(1[6-9]|2\d|3[01])\./.test(ip)
            ? 2
            : 3;
      if (virtual) {
        rank += 4;
      }
      if (ip.startsWith('169.254.')) {
        rank = 9;
      }
      candidates.push({ url: `http://${ip}:${port}`, rank });
    }
  }
  return candidates.sort((a, b) => a.rank - b.rank).map((candidate) => candidate.url);
}

const leaderboard = new Leaderboard({ filePath: DATA_FILE });
// Venue Wi-Fi often puts every phone behind one NAT address, so the per-IP limit stays generous.
const scoreLimiter = new RateLimiter(60, 60_000);
const messageLimiter = new RateLimiter(20, 10_000);

// ---------------------------------------------------------------------------------------------
// HTTP API
// ---------------------------------------------------------------------------------------------

const app = express();
app.disable('x-powered-by');
app.set('trust proxy', TRUST_PROXY);

app.use('/api', (_req, res, next) => {
  res.setHeader('Cache-Control', 'no-store');
  next();
});

app.get('/api/health', (_req, res) => {
  res.json({ ok: true });
});

app.get('/api/leaderboard', (_req, res) => {
  res.json(leaderboard.snapshot());
});

app.get('/api/server-info', (_req, res) => {
  const info: ServerInfo = { publicUrl: PUBLIC_URL, lanUrls: lanUrls(PORT), port: PORT };
  res.json(info);
});

function limitScoreSubmissions(req: Request, res: Response, next: NextFunction): void {
  const ip = req.ip ?? req.socket.remoteAddress ?? 'unknown';
  if (!scoreLimiter.allow(ip)) {
    res.setHeader('Retry-After', '60');
    res.status(429).json({ error: 'Too many score submissions — try again in a minute.' });
    return;
  }
  next();
}

app.post(
  '/api/scores',
  limitScoreSubmissions,
  // text/plain too, so navigator.sendBeacon() with a JSON string also works.
  express.json({ limit: '8kb', type: ['application/json', 'text/plain'] }),
  (req, res) => {
    const result = parseFlightResult(req.body);
    if (!result) {
      res.status(400).json({ error: 'Invalid flight result.' });
      return;
    }
    const isNew = !leaderboard.has(result.runId);
    const response = leaderboard.add(result);
    res.json(response);
    if (isNew) {
      const { entry, rank, pilots } = response;
      console.log(
        `[score] ${entry.nickname} (${entry.airline}) ${entry.score} pts, ${entry.status} — rank ${rank}/${pilots}`,
      );
      broadcastToTvs({ type: 'player_finished', entry, rank, pilots });
    }
    broadcastToTvs({ type: 'leaderboard_update', leaderboard: leaderboard.snapshot() });
  },
);

app.use('/api', (_req, res) => {
  res.status(404).json({ error: 'Not found.' });
});

// ---------------------------------------------------------------------------------------------
// Angular build (production): static files + SPA fallback so deep links like /tv work.
// ---------------------------------------------------------------------------------------------

const hasStaticBuild = fs.existsSync(STATIC_DIR);
if (hasStaticBuild) {
  const indexHtml = path.join(STATIC_DIR, 'index.html');
  app.use(
    express.static(STATIC_DIR, {
      setHeaders(res, filePath) {
        res.setHeader(
          'Cache-Control',
          HASHED_ASSET.test(path.basename(filePath))
            ? 'public, max-age=31536000, immutable'
            : 'no-cache',
        );
      },
    }),
  );
  app.use((req, res, next) => {
    const isPageRequest =
      (req.method === 'GET' || req.method === 'HEAD') &&
      req.path !== WS_PATH &&
      !req.path.startsWith('/api/') &&
      path.extname(req.path) === '';
    if (!isPageRequest) {
      next();
      return;
    }
    res.setHeader('Cache-Control', 'no-cache');
    res.sendFile(indexHtml, (error) => {
      if (error) {
        next(error);
      }
    });
  });
}

const handleErrors: ErrorRequestHandler = (error, _req, res, next) => {
  if (res.headersSent) {
    next(error);
    return;
  }
  const status =
    typeof error?.status === 'number' && error.status >= 400 && error.status < 600
      ? error.status
      : 500;
  if (status >= 500) {
    console.error('[server] Request failed:', error);
  }
  const messages: Record<number, string> = { 404: 'Not found.', 413: 'Payload too large.' };
  res
    .status(status)
    .json({ error: messages[status] ?? (status < 500 ? 'Bad request.' : 'Server error.') });
};
app.use(handleErrors);

// ---------------------------------------------------------------------------------------------
// WebSocket: players report join/takeoff, TVs receive everything.
// ---------------------------------------------------------------------------------------------

interface Client {
  readonly id: string;
  role: 'player' | 'tv' | null;
  alive: boolean;
}

const server = http.createServer(app);
const wss = new WebSocketServer({ server, path: WS_PATH, maxPayload: 4096 });
const clients = new Map<WebSocket, Client>();
let nextClientId = 1;

function send(socket: WebSocket, message: ServerMessage): void {
  if (socket.readyState === WebSocket.OPEN) {
    socket.send(JSON.stringify(message));
  }
}

function broadcastToTvs(message: ServerMessage): void {
  const payload = JSON.stringify(message);
  for (const [socket, client] of clients) {
    if (client.role === 'tv' && socket.readyState === WebSocket.OPEN) {
      socket.send(payload);
    }
  }
}

function rawDataToString(data: RawData): string {
  if (Array.isArray(data)) {
    return Buffer.concat(data).toString('utf8');
  }
  return Buffer.isBuffer(data) ? data.toString('utf8') : Buffer.from(data).toString('utf8');
}

function parseClientMessage(text: string): ClientMessage | null {
  let value: unknown;
  try {
    value = JSON.parse(text);
  } catch {
    return null;
  }
  if (typeof value !== 'object' || value === null) {
    return null;
  }
  const record = value as Record<string, unknown>;
  const type = record['type'];
  switch (type) {
    case 'hello': {
      const role = record['role'];
      return role === 'player' || role === 'tv' ? { type, role } : null;
    }
    case 'player_joined':
    case 'player_takeoff': {
      const pilot = parsePilotRef(record['pilot']);
      return pilot ? { type, pilot } : null;
    }
    default:
      return null;
  }
}

function handleMessage(socket: WebSocket, client: Client, data: RawData, isBinary: boolean): void {
  if (isBinary || !messageLimiter.allow(client.id)) {
    return;
  }
  const message = parseClientMessage(rawDataToString(data));
  if (!message) {
    return;
  }
  switch (message.type) {
    case 'hello':
      if (message.role === 'tv' && client.role !== 'tv') {
        console.log(`[ws] TV #${client.id} connected`);
      }
      client.role = message.role;
      if (message.role === 'tv') {
        send(socket, { type: 'leaderboard_update', leaderboard: leaderboard.snapshot() });
      }
      return;
    case 'player_joined':
    case 'player_takeoff':
      if (client.role === 'player') {
        broadcastToTvs({ type: message.type, pilot: message.pilot, at: Date.now() });
      }
      return;
  }
}

wss.on('connection', (socket) => {
  const client: Client = { id: String(nextClientId++), role: null, alive: true };
  clients.set(socket, client);
  socket.on('pong', () => {
    client.alive = true;
  });
  socket.on('message', (data, isBinary) => {
    client.alive = true;
    handleMessage(socket, client, data, isBinary);
  });
  socket.on('close', () => {
    clients.delete(socket);
    messageLimiter.forget(client.id);
    if (client.role === 'tv') {
      console.log(`[ws] TV #${client.id} disconnected`);
    }
  });
  // Protocol errors (e.g. oversized frames) close the socket; the listener keeps them from throwing.
  socket.on('error', () => {});
});
// Server errors are re-emitted here; they're handled on the HTTP server below.
wss.on('error', () => {});

const heartbeat = setInterval(() => {
  for (const [socket, client] of clients) {
    if (!client.alive) {
      socket.terminate();
      continue;
    }
    client.alive = false;
    socket.ping();
  }
}, HEARTBEAT_MS);

const pruneTimer = setInterval(() => {
  scoreLimiter.prune();
  messageLimiter.prune();
}, 60_000);
pruneTimer.unref();

// ---------------------------------------------------------------------------------------------
// Startup & shutdown
// ---------------------------------------------------------------------------------------------

server.on('error', (error: NodeJS.ErrnoException) => {
  if (error.code === 'EADDRINUSE') {
    console.error(`[server] Port ${PORT} is already in use. Set PORT to use another one.`);
  } else {
    console.error('[server] Failed to start:', error);
  }
  process.exit(1);
});

server.listen(PORT, () => {
  const lan = lanUrls(PORT);
  const lines = [
    '',
    '  ✈  Ground to Air — Squadron Command server',
    `     Local:       http://localhost:${PORT}`,
    ...(lan.length > 0
      ? lan.map((url) => `     LAN:         ${url}`)
      : ['     LAN:         (no network)']),
    `     PUBLIC_URL:  ${PUBLIC_URL ?? '(not set — the TV QR code falls back to the LAN address)'}`,
    `     Static:      ${hasStaticBuild ? STATIC_DIR : `not built (${STATIC_DIR} missing — in dev use ng serve)`}`,
    `     Data file:   ${DATA_FILE} (${leaderboard.flights} flights, ${leaderboard.pilots} pilots)`,
    `     TV:          ${hasStaticBuild ? `http://localhost:${PORT}/tv` : 'http://localhost:4200/tv (ng serve)'}`,
    '',
  ];
  console.log(lines.join('\n'));
});

let shuttingDown = false;

function shutdown(signal: NodeJS.Signals): void {
  if (shuttingDown) {
    return;
  }
  shuttingDown = true;
  console.log(`\n[server] ${signal} received — saving the leaderboard and shutting down.`);
  clearInterval(heartbeat);
  clearInterval(pruneTimer);
  leaderboard.flush();
  for (const socket of clients.keys()) {
    socket.terminate();
  }
  wss.close();
  server.close(() => process.exit(0));
  server.closeAllConnections();
  setTimeout(() => process.exit(0), 2000).unref();
}

// `on` rather than `once`: under tsx a Ctrl+C can arrive twice (process group + relay).
process.on('SIGINT', () => shutdown('SIGINT'));
process.on('SIGTERM', () => shutdown('SIGTERM'));
