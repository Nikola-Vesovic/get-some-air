import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  ElementRef,
  afterNextRender,
  computed,
  inject,
  signal,
  viewChild,
} from '@angular/core';
import { AIRLINES, getAirline } from '../../../shared/airlines';
import type { AirlineId } from '../../../shared/airlines';
import { WS_PATH } from '../../../shared/protocol';
import type {
  ClientMessage,
  LeaderboardEntry,
  LeaderboardSnapshot,
  PilotRef,
  ServerInfo,
  ServerMessage,
} from '../../../shared/protocol';
import { shadeColor } from '../graphics/brand';
import { formatScore } from '../graphics/dot-font';
import { TvAirspace } from './tv-airspace';
import { qrSvg } from './tv-qr';

type ConnectionState = 'connecting' | 'live' | 'reconnecting';
type Medal = 'gold' | 'silver' | 'bronze';
type Timer = ReturnType<typeof setTimeout>;

interface Badge {
  code: string;
  color: string;
  shade: string;
}

interface Banner {
  id: number;
  nickname: string;
  badge: Badge;
  duration: number;
}

interface Toast {
  id: number;
  nickname: string;
  badge: Badge;
  emoji: string;
  verdict: string;
  score: string;
  rank: number;
  podium: boolean;
  emergency: boolean;
  duration: number;
}

interface BoardRow {
  key: string;
  rank: number;
  nickname: string;
  score: string;
  badge: Badge;
  medal: Medal | null;
  highlight: 'gold' | 'fresh' | null;
}

const DEMO_STORAGE_KEY = 'g2a.tv.demoMode';
const BANNER_MS = 3600;
const BANNER_BUSY_MS = 2400;
const MAX_QUEUED_BANNERS = 8;
const TOAST_MS = 7000;
const PODIUM_TOAST_MS = 9000;
const MAX_TOASTS = 3;
const HIGHLIGHT_MS = 9000;
const RECONNECT_MIN_MS = 1000;
const RECONNECT_MAX_MS = 10_000;
const MEDALS: readonly Medal[] = ['gold', 'silver', 'bronze'];

const BADGES = new Map<AirlineId, Badge>(
  AIRLINES.map((airline) => [
    airline.id,
    { code: airline.code, color: airline.color, shade: shadeColor(airline.color, -0.35) },
  ]),
);

function badgeFor(id: AirlineId): Badge {
  const airline = getAirline(id);
  return (
    BADGES.get(airline.id) ?? { code: airline.code, color: airline.color, shade: airline.color }
  );
}

function readDemoPreference(): boolean {
  try {
    return localStorage.getItem(DEMO_STORAGE_KEY) !== 'off';
  } catch {
    return true;
  }
}

function writeDemoPreference(enabled: boolean): void {
  try {
    localStorage.setItem(DEMO_STORAGE_KEY, enabled ? 'on' : 'off');
  } catch {
    // Storage can be unavailable (private mode); the toggle still works for this session.
  }
}

function isLocalHostname(hostname: string): boolean {
  return (
    hostname === 'localhost' ||
    hostname.endsWith('.localhost') ||
    hostname.startsWith('127.') ||
    hostname === '0.0.0.0' ||
    hostname === '[::1]' ||
    hostname === '::1'
  );
}

/** Origin of an http(s) URL plus "/", accepting values without a scheme ("192.168.1.5:4200"). */
function gameRoot(value: string | null | undefined): string | null {
  const trimmed = value?.trim();
  if (!trimmed) {
    return null;
  }
  try {
    const url = new URL(/^[a-z][a-z\d+.-]*:\/\//i.test(trimmed) ? trimmed : `http://${trimmed}`);
    return url.protocol === 'http:' || url.protocol === 'https:' ? `${url.origin}/` : null;
  } catch {
    return null;
  }
}

/** Where phones should go: ?url= → PUBLIC_URL → this host (if not localhost) → LAN IP → origin. */
function resolveJoinUrl(info: ServerInfo | null): string {
  const fromQuery = gameRoot(new URLSearchParams(location.search).get('url'));
  if (fromQuery) {
    return fromQuery;
  }
  const fromServer = gameRoot(info?.publicUrl);
  if (fromServer) {
    return fromServer;
  }
  if (!isLocalHostname(location.hostname)) {
    return `${location.origin}/`;
  }
  const lan = info?.lanUrls[0];
  if (lan) {
    try {
      // The API reports its own port; in dev the TV (and the game) are served by ng serve instead.
      const url = new URL(lan);
      url.port = location.port;
      return `${url.origin}/`;
    } catch {
      // Fall through to the current origin.
    }
  }
  return `${location.origin}/`;
}

@Component({
  selector: 'app-tv-page',
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './tv-page.html',
  styleUrl: './tv-page.css',
})
export class TvPage {
  private readonly canvas = viewChild.required<ElementRef<HTMLCanvasElement>>('airspace');

  protected readonly leaderboard = signal<LeaderboardSnapshot | null>(null);
  protected readonly serverInfo = signal<ServerInfo | null>(null);
  protected readonly connection = signal<ConnectionState>('connecting');
  protected readonly demoEnabled = signal(readDemoPreference());
  protected readonly banner = signal<Banner | null>(null);
  protected readonly toasts = signal<readonly Toast[]>([]);
  private readonly highlight = signal<{ nickname: string; podium: boolean } | null>(null);

  /** A one-item list, so each banner gets a fresh element (and a fresh CSS animation). */
  protected readonly banners = computed(() => {
    const banner = this.banner();
    return banner ? [banner] : [];
  });

  protected readonly rows = computed<BoardRow[]>(() => {
    const top = this.leaderboard()?.top ?? [];
    const highlight = this.highlight();
    let rank = 0;
    return top.map((entry, index) => {
      // Equal scores share a rank, matching the server's rank numbers.
      if (index === 0 || entry.score !== top[index - 1].score) {
        rank = index + 1;
      }
      return {
        key: entry.runId,
        rank,
        nickname: entry.nickname,
        score: formatScore(entry.score),
        badge: badgeFor(entry.airline),
        medal: MEDALS[rank - 1] ?? null,
        highlight:
          highlight?.nickname === entry.nickname ? (highlight.podium ? 'gold' : 'fresh') : null,
      };
    });
  });

  protected readonly standings = computed(() => {
    const airlines =
      this.leaderboard()?.airlines ??
      AIRLINES.map((airline) => ({ airline: airline.id, bestScore: 0, bestPilot: '', flights: 0 }));
    return airlines.map((standing, index) => ({
      id: standing.airline,
      badge: badgeFor(standing.airline),
      score: standing.flights > 0 ? formatScore(standing.bestScore) : '—',
      leader: index === 0 && standing.bestScore > 0,
    }));
  });

  protected readonly joinUrl = computed(() => resolveJoinUrl(this.serverInfo()));
  protected readonly joinLabel = computed(() => this.joinUrl().replace(/\/$/, ''));
  protected readonly qr = computed(() => qrSvg(this.joinUrl()));
  protected readonly connectionLabel = computed(() => {
    switch (this.connection()) {
      case 'live':
        return 'LIVE';
      case 'connecting':
        return 'CONNECTING…';
      case 'reconnecting':
        return 'RECONNECTING…';
    }
  });

  private airspace: TvAirspace | null = null;
  private socket: WebSocket | null = null;
  private reconnectTimer: Timer | null = null;
  private reconnectDelay = RECONNECT_MIN_MS;
  private connectedBefore = false;
  private destroyed = false;
  private readonly timers = new Set<Timer>();
  private readonly requests = new AbortController();
  private readonly bannerQueue: Banner[] = [];
  private nextId = 1;

  constructor() {
    afterNextRender(() => {
      this.airspace = new TvAirspace(this.canvas().nativeElement, {
        stats: () => {
          const leaderboard = this.leaderboard();
          return { pilots: leaderboard?.pilots ?? 0, flights: leaderboard?.flights ?? 0 };
        },
        demoEnabled: this.demoEnabled(),
      });
      this.airspace.start();
      void this.loadLeaderboard();
      void this.loadServerInfo();
      this.connect();
    });
    inject(DestroyRef).onDestroy(() => this.teardown());
  }

  protected toggleDemo(): void {
    const enabled = !this.demoEnabled();
    this.demoEnabled.set(enabled);
    writeDemoPreference(enabled);
    this.airspace?.setDemoEnabled(enabled);
  }

  private connect(): void {
    this.reconnectTimer = null;
    if (this.destroyed) {
      return;
    }
    const protocol = location.protocol === 'https:' ? 'wss' : 'ws';
    let socket: WebSocket;
    try {
      socket = new WebSocket(`${protocol}://${location.host}${WS_PATH}`);
    } catch {
      this.scheduleReconnect();
      return;
    }
    this.socket = socket;
    socket.addEventListener('open', () => {
      this.reconnectDelay = RECONNECT_MIN_MS;
      this.connection.set('live');
      const hello: ClientMessage = { type: 'hello', role: 'tv' };
      socket.send(JSON.stringify(hello));
      if (this.connectedBefore) {
        void this.loadLeaderboard();
        if (!this.serverInfo()) {
          void this.loadServerInfo();
        }
      }
      this.connectedBefore = true;
    });
    socket.addEventListener('message', (event: MessageEvent<unknown>) => {
      if (typeof event.data === 'string') {
        this.handleMessage(event.data);
      }
    });
    socket.addEventListener('close', () => {
      if (this.socket !== socket) {
        return;
      }
      this.socket = null;
      if (!this.destroyed) {
        this.connection.set('reconnecting');
        this.scheduleReconnect();
      }
    });
  }

  private scheduleReconnect(): void {
    if (this.destroyed || this.reconnectTimer !== null) {
      return;
    }
    const delay = this.reconnectDelay;
    this.reconnectDelay = Math.min(RECONNECT_MAX_MS, delay * 2);
    this.reconnectTimer = setTimeout(() => this.connect(), delay);
  }

  private handleMessage(raw: string): void {
    let message: ServerMessage | null;
    try {
      message = JSON.parse(raw) as ServerMessage | null;
    } catch {
      return;
    }
    if (typeof message !== 'object' || message === null) {
      return;
    }
    switch (message.type) {
      case 'leaderboard_update':
        this.leaderboard.set(message.leaderboard);
        break;
      case 'player_joined':
        this.airspace?.checkIn(message.pilot);
        break;
      case 'player_takeoff':
        this.airspace?.takeoff(message.pilot);
        this.queueBanner(message.pilot);
        break;
      case 'player_finished':
        this.showFinish(message.entry, message.rank);
        break;
    }
  }

  private queueBanner(pilot: PilotRef): void {
    this.bannerQueue.push({
      id: this.nextId++,
      nickname: pilot.nickname,
      badge: badgeFor(pilot.airline),
      duration: BANNER_MS,
    });
    if (this.bannerQueue.length > MAX_QUEUED_BANNERS) {
      this.bannerQueue.shift();
    }
    if (!this.banner()) {
      this.showNextBanner();
    }
  }

  private showNextBanner(): void {
    const next = this.bannerQueue.shift();
    if (!next) {
      this.banner.set(null);
      return;
    }
    // Speed up when others are waiting.
    const duration = this.bannerQueue.length > 0 ? BANNER_BUSY_MS : BANNER_MS;
    this.banner.set({ ...next, duration });
    this.after(duration, () => this.showNextBanner());
  }

  private showFinish(entry: LeaderboardEntry, rank: number): void {
    const podium = rank >= 1 && rank <= 3;
    const emergency = entry.status === 'emergency';
    const toast: Toast = {
      id: this.nextId++,
      nickname: entry.nickname,
      badge: badgeFor(entry.airline),
      emoji: emergency ? '🛬' : '🏁',
      verdict: emergency ? 'EMERGENCY LANDING' : 'SHIPPED',
      score: formatScore(entry.score),
      rank,
      podium,
      emergency,
      duration: podium ? PODIUM_TOAST_MS : TOAST_MS,
    };
    this.toasts.update((toasts) => [...toasts, toast].slice(-MAX_TOASTS));
    this.after(toast.duration, () =>
      this.toasts.update((toasts) => toasts.filter((item) => item.id !== toast.id)),
    );

    const highlight = { nickname: entry.nickname, podium };
    this.highlight.set(highlight);
    this.after(HIGHLIGHT_MS, () => {
      if (this.highlight() === highlight) {
        this.highlight.set(null);
      }
    });

    this.airspace?.noteLiveEvent();
    if (podium) {
      this.airspace?.celebrate(rank);
    }
  }

  private async loadLeaderboard(): Promise<void> {
    const snapshot = await this.getJson<LeaderboardSnapshot>('/api/leaderboard');
    const current = this.leaderboard();
    // A WebSocket update may already have delivered something newer.
    if (snapshot && (!current || snapshot.flights >= current.flights)) {
      this.leaderboard.set(snapshot);
    }
  }

  private async loadServerInfo(): Promise<void> {
    const info = await this.getJson<ServerInfo>('/api/server-info');
    if (info) {
      this.serverInfo.set(info);
    }
  }

  private async getJson<T>(url: string): Promise<T | null> {
    try {
      const response = await fetch(url, { cache: 'no-store', signal: this.requests.signal });
      return response.ok ? ((await response.json()) as T) : null;
    } catch {
      return null;
    }
  }

  private after(ms: number, callback: () => void): void {
    const timer = setTimeout(() => {
      this.timers.delete(timer);
      callback();
    }, ms);
    this.timers.add(timer);
  }

  private teardown(): void {
    this.destroyed = true;
    this.requests.abort();
    if (this.reconnectTimer !== null) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
    for (const timer of this.timers) {
      clearTimeout(timer);
    }
    this.timers.clear();
    const socket = this.socket;
    this.socket = null;
    socket?.close();
    this.airspace?.destroy();
    this.airspace = null;
  }
}
