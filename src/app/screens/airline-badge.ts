import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';
import { Airline } from '../../../shared/airlines';
import { shadeColor } from '../graphics/brand';

/** JetBrains-icon-style airline tile. Size it with `font-size` (1em = tile size). */
@Component({
  selector: 'app-airline-badge',
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { role: 'img', '[attr.aria-label]': 'airline().name' },
  template: `
    <span class="tile" [style.--c]="airline().color" [style.--d]="shade()">
      <span class="inner">{{ airline().code }}<i></i></span>
    </span>
  `,
  styles: `
    :host {
      display: inline-block;
      width: 1em;
      height: 1em;
      vertical-align: middle;
      flex: none;
    }
    .tile {
      position: relative;
      display: block;
      width: 100%;
      height: 100%;
      border-radius: 20%;
      background: linear-gradient(135deg, var(--c), var(--d));
    }
    .inner {
      position: absolute;
      inset: 16%;
      background: #000;
      color: #fff;
      font-weight: 800;
      font-size: 0.29em;
      line-height: 1;
      padding: 9% 0 0 9%;
      letter-spacing: -0.02em;
    }
    i {
      position: absolute;
      left: 10%;
      bottom: 14%;
      width: 38%;
      height: 7%;
      background: #fff;
    }
  `,
})
export class AirlineBadge {
  readonly airline = input.required<Airline>();
  protected readonly shade = computed(() => shadeColor(this.airline().color, -0.35));
}
