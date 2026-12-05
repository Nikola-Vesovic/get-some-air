import { DecimalPipe } from '@angular/common';
import {
  ChangeDetectionStrategy,
  Component,
  computed,
  input,
  linkedSignal,
  output,
} from '@angular/core';
import { AirlineId, AIRLINES, getAirline } from '../../../shared/airlines';
import { MAX_NICKNAME_LENGTH, sanitizeNickname } from '../../../shared/protocol';
import { Challenge, Pilot } from '../game/session';
import { AirWordmark } from './air-wordmark';
import { AirlineBadge } from './airline-badge';
import { randomCallsign } from './pilot-prefs';

@Component({
  selector: 'app-start-screen',
  imports: [AirWordmark, AirlineBadge, DecimalPipe],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './start-screen.html',
  styleUrl: './start-screen.css',
})
export class StartScreen {
  readonly initialPilot = input.required<Pilot>();
  readonly challenge = input<Challenge | null>(null);
  readonly start = output<Pilot>();

  protected readonly airlines = AIRLINES;
  protected readonly maxLength = MAX_NICKNAME_LENGTH;
  protected readonly nickname = linkedSignal(() => this.initialPilot().nickname);
  protected readonly airline = linkedSignal<AirlineId>(() => this.initialPilot().airline);
  protected readonly selectedAirline = computed(() => getAirline(this.airline()));

  protected onNicknameInput(event: Event): void {
    this.nickname.set((event.target as HTMLInputElement).value.toUpperCase());
  }

  protected selectAirline(id: AirlineId): void {
    this.airline.set(id);
  }

  protected launch(): void {
    const nickname = sanitizeNickname(this.nickname()) ?? randomCallsign();
    this.start.emit({ nickname, airline: this.airline() });
  }
}
