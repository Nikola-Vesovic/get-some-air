import {
  ClientMessage,
  FlightResult,
  PilotRef,
  ServerInfo,
  SubmitScoreResponse,
  WS_PATH,
} from '../../../shared/protocol';

const PENDING_KEY = 'g2a.pendingScores';
const REQUEST_TIMEOUT_MS = 5000;

/**
 * Live booth connection. Gameplay never waits on it: WebSocket events are fire-and-forget,
 * and scores that fail to upload are kept in localStorage and retried later.
 */
export class GameNetwork {
  private ws: WebSocket | null = null;
  private queue: ClientMessage[] = [];
  private retryDelay = 1000;
  private reconnectTimer: ReturnType<typeof setTimeout> | null = null;
  private flushTimer: ReturnType<typeof setInterval> | null = null;
  private closed = false;
  private info: Promise<ServerInfo | null> | null = null;

  connect(): void {
    this.closed = false;
    this.openSocket();
    if (!this.flushTimer) {
      this.flushTimer = setInterval(() => void this.flushPending(), 20_000);
    }
    window.addEventListener('online', this.onOnline);
    void this.flushPending();
  }

  close(): void {
    this.closed = true;
    if (this.reconnectTimer) {
      clearTimeout(this.reconnectTimer);
    }
    if (this.flushTimer) {
      clearInterval(this.flushTimer);
      this.flushTimer = null;
    }
    window.removeEventListener('online', this.onOnline);
    this.ws?.close();
    this.ws = null;
  }

  joined(pilot: PilotRef): void {
    this.send({ type: 'player_joined', pilot });
  }

  takeoff(pilot: PilotRef): void {
    this.send({ type: 'player_takeoff', pilot });
  }

  /** Returns the booth rank, or null if the score could not be delivered right now. */
  async submit(result: FlightResult): Promise<SubmitScoreResponse | null> {
    try {
      const response = await postScore(result);
      if (response.ok) {
        return (await response.json()) as SubmitScoreResponse;
      }
      if (response.status >= 400 && response.status < 500 && response.status !== 429) {
        return null;
      }
    } catch {
      // Network failure: fall through and keep the score for later.
    }
    this.storePending(result);
    return null;
  }

  serverInfo(): Promise<ServerInfo | null> {
    this.info ??= fetchJson<ServerInfo>('/api/server-info');
    return this.info;
  }

  private send(message: ClientMessage): void {
    if (this.ws?.readyState === WebSocket.OPEN) {
      this.ws.send(JSON.stringify(message));
      return;
    }
    this.queue.push(message);
    this.queue = this.queue.slice(-4);
    if (!this.ws || this.ws.readyState === WebSocket.CLOSED) {
      this.openSocket();
    }
  }

  private openSocket(): void {
    if (this.closed || (this.ws && this.ws.readyState <= WebSocket.OPEN)) {
      return;
    }
    let socket: WebSocket;
    try {
      const protocol = location.protocol === 'https:' ? 'wss' : 'ws';
      socket = new WebSocket(`${protocol}://${location.host}${WS_PATH}`);
    } catch {
      this.scheduleReconnect();
      return;
    }
    this.ws = socket;
    socket.onopen = () => {
      this.retryDelay = 1000;
      socket.send(JSON.stringify({ type: 'hello', role: 'player' } satisfies ClientMessage));
      for (const message of this.queue.splice(0)) {
        socket.send(JSON.stringify(message));
      }
    };
    socket.onclose = () => {
      if (this.ws === socket) {
        this.ws = null;
        this.scheduleReconnect();
      }
    };
    socket.onerror = () => socket.close();
  }

  private scheduleReconnect(): void {
    if (this.closed || this.reconnectTimer) {
      return;
    }
    this.reconnectTimer = setTimeout(() => {
      this.reconnectTimer = null;
      this.openSocket();
    }, this.retryDelay);
    this.retryDelay = Math.min(this.retryDelay * 2, 10_000);
  }

  private readonly onOnline = (): void => {
    void this.flushPending();
    this.openSocket();
  };

  private storePending(result: FlightResult): void {
    const pending = readPending().filter((r) => r.runId !== result.runId);
    pending.push(result);
    writePending(pending.slice(-20));
  }

  private async flushPending(): Promise<void> {
    const pending = readPending();
    if (pending.length === 0) {
      return;
    }
    const remaining: FlightResult[] = [];
    for (const result of pending) {
      try {
        const response = await postScore(result);
        if (!response.ok && (response.status >= 500 || response.status === 429)) {
          remaining.push(result);
        }
      } catch {
        remaining.push(result);
      }
    }
    writePending(remaining);
  }
}

function postScore(result: FlightResult): Promise<Response> {
  return fetchWithTimeout('/api/scores', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(result),
  });
}

async function fetchWithTimeout(url: string, init: RequestInit = {}): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
  try {
    return await fetch(url, { ...init, signal: controller.signal });
  } finally {
    clearTimeout(timer);
  }
}

async function fetchJson<T>(url: string): Promise<T | null> {
  try {
    const response = await fetchWithTimeout(url);
    return response.ok ? ((await response.json()) as T) : null;
  } catch {
    return null;
  }
}

function readPending(): FlightResult[] {
  try {
    const raw = localStorage.getItem(PENDING_KEY);
    const parsed: unknown = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? (parsed as FlightResult[]) : [];
  } catch {
    return [];
  }
}

function writePending(results: FlightResult[]): void {
  try {
    if (results.length === 0) {
      localStorage.removeItem(PENDING_KEY);
    } else {
      localStorage.setItem(PENDING_KEY, JSON.stringify(results));
    }
  } catch {
    // Storage full or unavailable: the score is simply not retried.
  }
}
