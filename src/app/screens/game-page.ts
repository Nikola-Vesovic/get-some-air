import {
  afterNextRender,
  ChangeDetectionStrategy,
  Component,
  ElementRef,
  OnDestroy,
  signal,
  viewChild,
} from '@angular/core';
import { FlightResult } from '../../../shared/protocol';
import { GameEngine } from '../game/engine';
import { clamp } from '../game/engine/math';
import { GameNetwork } from '../game/network';
import { Pilot, RunSummary } from '../game/session';
import { FlightLog, RankState } from './flight-log';
import { loadPilot, parseChallenge, savePilot } from './pilot-prefs';
import { StartScreen } from './start-screen';

type Phase = 'start' | 'playing' | 'log';

@Component({
  selector: 'app-game-page',
  imports: [StartScreen, FlightLog],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './game-page.html',
  styleUrl: './game-page.css',
  host: { '(document:keydown.escape)': 'togglePause()' },
})
export class GamePage implements OnDestroy {
  private readonly canvas = viewChild.required<ElementRef<HTMLCanvasElement>>('canvas');
  protected readonly phase = signal<Phase>('start');
  protected readonly pilot = signal<Pilot>(loadPilot());
  protected readonly summary = signal<RunSummary | null>(null);
  protected readonly rank = signal<RankState>({ state: 'pending' });
  protected readonly muted = signal(false);
  protected readonly paused = signal(false);
  protected readonly rotate = signal(false);
  protected readonly shareBase = signal(`${location.origin}/`);
  protected readonly challenge = parseChallenge(location.search);
  private readonly network = new GameNetwork();
  private engine: GameEngine | null = null;

  constructor() {
    afterNextRender(() => this.init());
  }

  private init(): void {
    const params = new URLSearchParams(location.search);
    this.engine = new GameEngine(
      this.canvas().nativeElement,
      {
        onTakeoff: (pilot) => this.network.takeoff(pilot),
        onRunFinished: (summary) => this.finish(summary),
      },
      {
        debug: params.has('debug'),
        god: params.has('god'),
        timeScale: clamp(Number(params.get('speed')) || 1, 0.25, 8),
      },
    );
    this.engine.start();
    this.muted.set(this.engine.audio.isMuted);
    this.network.connect();
    void this.network.serverInfo().then((info) => {
      if (info?.publicUrl) {
        this.shareBase.set(`${info.publicUrl}/`);
      }
    });
    window.addEventListener('resize', this.updateOrientation);
    window.addEventListener('orientationchange', this.updateOrientation);
    document.addEventListener('visibilitychange', this.onVisibilityChange);
    this.updateOrientation();
  }

  ngOnDestroy(): void {
    window.removeEventListener('resize', this.updateOrientation);
    window.removeEventListener('orientationchange', this.updateOrientation);
    document.removeEventListener('visibilitychange', this.onVisibilityChange);
    this.engine?.destroy();
    this.network.close();
  }

  protected startRun(pilot: Pilot): void {
    this.pilot.set(pilot);
    savePilot(pilot);
    this.summary.set(null);
    this.phase.set('playing');
    this.paused.set(false);
    this.applyPause();
    this.engine?.startRun(pilot, this.challenge);
    this.network.joined(pilot);
  }

  protected playAgain(): void {
    this.startRun(this.pilot());
  }

  protected changePilot(): void {
    this.phase.set('start');
  }

  protected toggleMute(): void {
    const muted = !this.muted();
    this.engine?.audio.setMuted(muted);
    this.muted.set(muted);
  }

  protected togglePause(): void {
    this.setUserPaused(!this.paused());
  }

  /** While paused, a tap anywhere continues; the game itself is never dimmed or blurred. */
  protected continueFromTap(event: Event): void {
    event.preventDefault();
    this.setUserPaused(false);
  }

  private setUserPaused(paused: boolean): void {
    this.paused.set(paused && this.phase() === 'playing');
    this.applyPause();
  }

  private applyPause(): void {
    this.engine?.setPaused(this.paused() || this.rotate());
  }

  private finish(summary: RunSummary): void {
    this.paused.set(false);
    this.applyPause();
    this.summary.set(summary);
    this.rank.set({ state: 'pending' });
    this.phase.set('log');
    const result: FlightResult = {
      runId: summary.runId,
      nickname: summary.nickname,
      airline: summary.airline,
      score: summary.score,
      flightSeconds: summary.flightSeconds,
      status: summary.status,
      delegations: summary.delegations,
      reviewAccuracy: summary.reviewAccuracy,
      featuresShipped: summary.featuresShipped,
      agentPeak: summary.agentPeak,
      archetype: summary.archetype,
    };
    void this.network.submit(result).then((response) => {
      if (this.summary()?.runId !== summary.runId) {
        return;
      }
      this.rank.set(
        response
          ? { state: 'ranked', rank: response.rank, pilots: response.pilots }
          : { state: 'offline' },
      );
    });
  }

  // Phones held sideways get a rotate prompt and the game pauses; tablets and desktops don't.
  private readonly updateOrientation = (): void => {
    const coarse = window.matchMedia('(pointer: coarse)').matches;
    const landscape = window.innerWidth > window.innerHeight;
    const phone = Math.min(window.innerWidth, window.innerHeight) < 600;
    const rotate = coarse && landscape && phone;
    this.rotate.set(rotate);
    this.applyPause();
  };

  /** Leaving the tab mid-run pauses it, so the player comes back to a frozen game, not a crash. */
  private readonly onVisibilityChange = (): void => {
    if (document.hidden && this.phase() === 'playing') {
      this.setUserPaused(true);
    }
  };
}
