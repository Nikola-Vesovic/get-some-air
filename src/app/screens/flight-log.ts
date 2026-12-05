import { DecimalPipe } from '@angular/common';
import {
  ChangeDetectionStrategy,
  Component,
  computed,
  input,
  OnDestroy,
  OnInit,
  output,
  signal,
} from '@angular/core';
import { getAirline } from '../../../shared/airlines';
import { CONFIG } from '../game/config';
import { AGENTS } from '../game/craft';
import { formatClock } from '../game/engine/math';
import { RunSummary } from '../game/session';
import { canvasToFile, coffeeUnit, renderFlightCard } from '../game/share-card';
import { AirWordmark } from './air-wordmark';
import { AirlineBadge } from './airline-badge';
import { challengeUrl, copyText } from './pilot-prefs';

export type RankState =
  | { state: 'pending' }
  | { state: 'ranked'; rank: number; pilots: number }
  | { state: 'offline' };

const CARD_NAME = 'ground-to-air-flight-card.png';

@Component({
  selector: 'app-flight-log',
  imports: [AirWordmark, AirlineBadge, DecimalPipe],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './flight-log.html',
  styleUrl: './flight-log.css',
})
export class FlightLog implements OnInit, OnDestroy {
  readonly summary = input.required<RunSummary>();
  readonly rank = input.required<RankState>();
  readonly shareBase = input.required<string>();
  readonly playAgain = output<void>();
  readonly changePilot = output<void>();

  protected readonly airline = computed(() => getAirline(this.summary().airline));
  protected readonly shipped = computed(() => this.summary().status === 'shipped');
  protected readonly flightTime = computed(
    () => `${formatClock(this.summary().flightSeconds)} / ${formatClock(CONFIG.timeline.maxSeconds)}`,
  );
  protected readonly accuracy = computed(() => {
    const { reviewAccuracy, reviewsCorrect, reviewsTotal } = this.summary();
    return reviewAccuracy === null ? '—' : `${reviewAccuracy}% (${reviewsCorrect}/${reviewsTotal})`;
  });
  protected readonly agentTotal = AGENTS.length;
  protected readonly coffeeUnit = computed(() => coffeeUnit(this.summary().stumbles));
  protected readonly rankLabel = computed(() => {
    const rank = this.rank();
    if (rank.state === 'ranked') {
      return `#${rank.rank} of ${rank.pilots} pilots at the booth`;
    }
    return rank.state === 'pending' ? 'Syncing with the booth…' : 'Offline — score saved, will sync';
  });
  protected readonly challengeResult = computed(() => {
    const { challenge, score } = this.summary();
    if (!challenge) {
      return null;
    }
    const diff = score - challenge.score;
    return diff >= 0
      ? { won: true, text: `You beat ${challenge.name} by ${diff.toLocaleString('en-US')}!` }
      : {
          won: false,
          text: `${challenge.name} still leads by ${(-diff).toLocaleString('en-US')}`,
        };
  });
  protected readonly toast = signal<string | null>(null);
  protected readonly cardReady = signal(false);

  private cardCanvas: HTMLCanvasElement | null = null;
  private cardFile: File | null = null;
  private toastTimer: ReturnType<typeof setTimeout> | null = null;

  ngOnInit(): void {
    void this.prepareCard();
  }

  ngOnDestroy(): void {
    if (this.toastTimer) {
      clearTimeout(this.toastTimer);
    }
  }

  // Rendered up front so the share sheet can open synchronously inside the tap (iOS requirement).
  private async prepareCard(): Promise<void> {
    this.cardCanvas = await renderFlightCard(this.summary());
    this.cardFile = await canvasToFile(this.cardCanvas, CARD_NAME);
    this.cardReady.set(true);
  }

  protected saveCard(): void {
    const canvas = this.cardCanvas;
    if (!canvas) {
      return;
    }
    const file = this.cardFile;
    if (file && typeof navigator.canShare === 'function' && navigator.canShare({ files: [file] })) {
      navigator
        .share({ files: [file], title: 'Ground to Air — Flight Card', text: "We're up in the AIR now! ✈" })
        .catch(() => undefined);
      return;
    }
    const link = document.createElement('a');
    link.href = canvas.toDataURL('image/png');
    link.download = CARD_NAME;
    document.body.appendChild(link);
    link.click();
    link.remove();
    this.showToast('FLIGHT CARD SAVED');
  }

  protected async challengeFriend(): Promise<void> {
    const { nickname, score } = this.summary();
    const url = challengeUrl(this.shareBase(), nickname, score);
    const text = `I scored ${score.toLocaleString('en-US')} in Ground to Air. Beat my score!`;
    if (typeof navigator.share === 'function') {
      try {
        await navigator.share({ title: 'Ground to Air challenge', text, url });
        return;
      } catch (error) {
        if (error instanceof DOMException && error.name === 'AbortError') {
          return;
        }
      }
    }
    this.showToast((await copyText(url)) ? 'CHALLENGE LINK COPIED' : url);
  }

  private showToast(message: string): void {
    this.toast.set(message);
    if (this.toastTimer) {
      clearTimeout(this.toastTimer);
    }
    this.toastTimer = setTimeout(() => this.toast.set(null), 2600);
  }
}
