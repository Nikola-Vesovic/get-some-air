import { ChangeDetectionStrategy, Component } from '@angular/core';
import { AIR_WORDMARK_DOTS, AIR_WORDMARK_DOT_RADIUS } from '../../../shared/air-wordmark';

const PAD = AIR_WORDMARK_DOT_RADIUS;
const MIN_X = Math.min(...AIR_WORDMARK_DOTS.map((d) => d.x)) - PAD;
const MIN_Y = Math.min(...AIR_WORDMARK_DOTS.map((d) => d.y)) - PAD;
const MAX_X = Math.max(...AIR_WORDMARK_DOTS.map((d) => d.x)) + PAD;
const MAX_Y = Math.max(...AIR_WORDMARK_DOTS.map((d) => d.y)) + PAD;

/** The 37-dot JetBrains Air wordmark as crisp SVG; colour follows `currentColor`. */
@Component({
  selector: 'app-air-wordmark',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <svg [attr.viewBox]="viewBox" role="img" aria-label="JetBrains Air">
      @for (dot of dots; track $index) {
        <circle [attr.cx]="dot.x" [attr.cy]="dot.y" [attr.r]="radius" />
      }
    </svg>
  `,
  styles: `
    :host {
      display: inline-block;
      line-height: 0;
    }
    svg {
      height: 100%;
      width: auto;
      fill: currentColor;
    }
  `,
})
export class AirWordmark {
  protected readonly dots = AIR_WORDMARK_DOTS;
  protected readonly radius = AIR_WORDMARK_DOT_RADIUS;
  protected readonly viewBox = `${MIN_X} ${MIN_Y} ${MAX_X - MIN_X} ${MAX_Y - MIN_Y}`;
}
