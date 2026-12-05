import { compileSprite, PixelBuffer, RETRO } from './pixel';

const BUG_ROWS = [
  [
    'j...........j',
    '.j..hhhhh..j.',
    '..jhHHhHHhj..',
    'jjhHHHhHHHhjj',
    '..hhHHhHHhh..',
    'jjhhhhhhhhhjj',
    '..hhhhhhhhh..',
    '..jkkkkkkkj..',
    '..kWWkkkWWk..',
    '..kWkkkkkWk..',
    '...kkkkkkk...',
    '..j.......j..',
    '.j.........j.',
  ],
  [
    '.j.........j.',
    '..j.hhhhh.j..',
    '...hHHhHHh...',
    'jjhHHHhHHHhjj',
    '..hhHHhHHhh..',
    '..hhhhhhhhh..',
    'jjhhhhhhhhhjj',
    '..jkkkkkkkj..',
    '..kWWkkkWWk..',
    '..kWkkkkkWk..',
    '...kkkkkkk...',
    '...j.....j...',
    '..j.......j..',
  ],
] as const;

const LEGACY_ROWS = [
  '..kkkkkkkkkkkkkk..',
  '..kBBBBBBBBBBBBk..',
  '..kBbbbbbbbbbbBk..',
  '..kBBBBBBBBBBBBk..',
  '..kBbbbbbbbbbbBk..',
  '..kBBBnnnnnnBBBk..',
  '..kBBBnBnBnnBBBk..',
  '..kBBBnnnnnnBBBk..',
  '..kBbbbbbbbbbbBk..',
  '..kkkkkkkkkkkkkk..',
  'kkkkkkkkkkkkkkkkkk',
  'kBBBBBBBBBBBBBBBBk',
  'kBbbbbbbbbbbbbbbBk',
  'kBBBBBBBBBBBBBBBBk',
  'kBbbbbbbbbbbbbbbBk',
  'kBBBnnnnnnnnnnBBBk',
  'kBBBnBnnBnBnnnBBBk',
  'kBBBnnnnnnnnnnBBBk',
  'kBbbbbbbbbbbbbbbBk',
  'kBBBBBBBBBBBBBBBBk',
  'kBbbbbbbbbbbbbbbBk',
  'kkkkkkkkkkkkkkkkkk',
];

const TESTS_ROWS = [
  '.kkkkkkkkkkkkkkkk.',
  'kspppppppppppppppk',
  'kqqqqqqqqqqqqqqqqk',
  'kspppppppppppppppk',
  'kqqqqqqqqqqqqqqqqk',
  'kspppppppppppppppk',
  'kssssssssssssssssk',
  'kpkpkpkpkpkpkpkpkk',
  'kkpkpkpkpkpkpkpkpk',
  'kkkkkkkkkkkkkkkkkk',
];

const BOILERPLATE_ROWS = [
  '......kkkkkkkk......',
  '......kcccttck......',
  '......kcccttck......',
  '......kCCCttCk......',
  '..kkkkkkkkkkkkkkkk..',
  '..kcccttckkcccttck..',
  '..kcccttckkcccttck..',
  '..kcccttckkcccttck..',
  '..kCCCttCkkCCCttCk..',
  '..kkkkkkkkkkkkkkkk..',
];

const MEETING_ROWS = [
  '......kkkk......',
  '..kkkkkkkkkkkk..',
  '..kppppppppppk..',
  '..kpkkkkkkpppk..',
  '..kppppppppppk..',
  '..kppppppppeek..',
  '..kpppppuupeek..',
  '..kpppppuupeek..',
  '..kpprrpuupeek..',
  '..kpprrpuupeek..',
  '..kpprrpuupeek..',
  '..kpkkkkkkkkpk..',
  '..kppppppppppk..',
  '..kkkkkkkkkkkk..',
  '....k......k....',
  '....k......k....',
  '...k........k...',
  '...k........k...',
  '..k..........k..',
  '..k..........k..',
  '.k............k.',
  '.k............k.',
];

let compiled: {
  bug: HTMLCanvasElement[];
  legacy: HTMLCanvasElement;
  tests: HTMLCanvasElement;
  boilerplate: HTMLCanvasElement;
  meeting: HTMLCanvasElement;
} | null = null;

/** Pixel-art sprites, compiled once on first use. */
export function sprites(): NonNullable<typeof compiled> {
  if (!compiled) {
    compiled = {
      bug: BUG_ROWS.map((rows) => compileSprite(rows)),
      legacy: compileSprite(LEGACY_ROWS),
      tests: compileSprite(TESTS_ROWS),
      boilerplate: compileSprite(BOILERPLATE_ROWS),
      meeting: compileSprite(MEETING_ROWS),
    };
  }
  return compiled;
}

/** Two filing cabinets jammed into each other, drawers open, papers flying. Coordinates in pixels. */
export function drawMergeConflict(
  buf: PixelBuffer,
  cx: number,
  bottom: number,
  width: number,
  height: number,
  time: number,
): void {
  const cabW = width * 0.34;
  const drawers = 4;
  for (const side of [-1, 1]) {
    const x0 = side < 0 ? cx - width / 2 : cx + width / 2 - cabW;
    const tilt = Math.round(height * 0.05);
    const top = bottom - height + (side < 0 ? 0 : tilt);
    buf.rect(x0, top, cabW, bottom - top, RETRO.ink);
    buf.rect(x0 + 1, top + 1, cabW - 2, bottom - top - 2, '#8C949A');
    buf.rect(side < 0 ? x0 + cabW - 2 : x0 + 1, top + 1, 1, bottom - top - 2, '#5F676D');
    const dh = (bottom - top - 2) / drawers;
    for (let i = 1; i < drawers; i++) {
      buf.rect(x0 + 1, top + 1 + dh * i, cabW - 2, 1, '#5F676D');
    }
    for (let i = 0; i < drawers; i++) {
      buf.rect(x0 + cabW / 2 - 1.5, top + 1 + dh * i + dh * 0.35, 3, Math.max(1, dh * 0.18), '#3B4146');
    }
    const open = side < 0 ? 1 : 2;
    const dy = top + 1 + dh * open;
    const reach = width * 0.24;
    const dx0 = side < 0 ? x0 + cabW : x0 - reach;
    buf.rect(dx0, dy, reach, dh, RETRO.ink);
    buf.rect(dx0 + 1, dy + 1, reach - 2, dh - 2, side < 0 ? '#B5BCC1' : '#A3AAAF');
    buf.rect(dx0 + 2, dy - Math.max(1, dh * 0.3), reach - 4, Math.max(1, dh * 0.3), '#F3F0E4');
  }
  for (let i = 0; i < 6; i++) {
    const px = cx + Math.sin(i * 2.4 + time * 2.1) * width * 0.16;
    const py = bottom - height * (0.75 + 0.22 * Math.sin(i * 1.7 + time * 3.3)) - i;
    const size = Math.max(1, width * 0.05);
    buf.rect(px - size / 2, py, size, Math.max(1, size * 0.7), i % 2 ? '#F3F0E4' : '#FFF4B8');
  }
  const zig = Math.max(1, Math.round(width * 0.02));
  for (let i = 0; i < 4; i++) {
    buf.rect(cx - zig * 2 + (i % 2) * zig * 2, bottom - height * 0.5 - i * zig * 2, zig * 2, zig * 2, RETRO.red);
  }
}

/** A hole in the floor where something should be: `null`. Corners are in pixels, near edge first. */
export function drawNullHole(
  buf: PixelBuffer,
  nearL: { x: number; y: number },
  nearR: { x: number; y: number },
  farL: { x: number; y: number },
  farR: { x: number; y: number },
): void {
  const top = Math.round(farL.y);
  const bottom = Math.round(nearL.y);
  for (let y = top; y <= bottom; y++) {
    const t = bottom === top ? 1 : (y - top) / (bottom - top);
    const x0 = farL.x + (nearL.x - farL.x) * t;
    const x1 = farR.x + (nearR.x - farR.x) * t;
    const jag = (y % 2) * 0.6;
    buf.span(x0 - jag, x1 + jag, y, y >= bottom - 1 ? '#6B5A45' : y <= top ? '#4A3D2E' : '#0E0B09');
  }
}

/** A tangle of cables across one or two lanes. */
export function drawSpaghetti(
  buf: PixelBuffer,
  x0: number,
  x1: number,
  baseY: number,
  scale: number,
  time: number,
): void {
  const colors = ['#C0392B', '#2E86C1', '#F1C40F', '#27AE60', RETRO.ink];
  const size = Math.max(1, Math.round(scale * 1.6));
  const amp = Math.max(1, scale * 5);
  const steps = Math.max(6, Math.round((x1 - x0) / 2));
  colors.forEach((color, c) => {
    let px = x0;
    let py = baseY - amp * (0.5 + 0.5 * Math.sin(c * 1.9));
    for (let i = 1; i <= steps; i++) {
      const t = i / steps;
      const x = x0 + (x1 - x0) * t;
      const y = baseY - amp * (0.5 + 0.5 * Math.sin(t * (7 + c * 2.3) + c * 1.9 + time * 0.8));
      buf.line(px, py, x, y, size, color);
      px = x;
      py = y;
    }
  });
}

export interface DeveloperPose {
  /** Running cycle phase in radians. */
  phase: number;
  /** 0 grounded … 1 top of the jump. */
  jump: number;
  /** 0…1 while the printout is swung at an obstacle. */
  swing: number;
  /** 0…1 while tripping. */
  stumble: number;
  lookBack: boolean;
  hasCoffee: boolean;
  time: number;
}

/** The developer's colours, shared with the HD pilot portrait in Stage 2. */
export const DEV = {
  skin: '#E9B48A',
  skinShade: '#C98E64',
  hair: '#5B3A21',
  hairLight: '#7D5533',
  glasses: '#24211E',
  lens: '#CFE3EA',
  shirt: '#F1ECDF',
  shirtShade: '#CFC6B2',
  vest: '#D4A23A',
  vestShade: '#A97E22',
  vestPattern: '#8E6A1A',
  tie: '#B83A2E',
  pants: '#6A4C33',
  pantsShade: '#523925',
  shoe: '#EEEAE0',
  sole: '#8D8A84',
  mug: '#F7F4EC',
  mugShade: '#CFC9BD',
  mustache: '#4A2F1B',
  mouth: '#5A1E16',
  paper: '#F4F0E4',
  paperLine: '#7EA6C4',
} as const;

/** The 80s developer seen from behind, feet at (x, y). One unit = one retro pixel. */
export function drawDeveloper(buf: PixelBuffer, x: number, y: number, pose: DeveloperPose): void {
  const c = Math.round(x);
  const lean = Math.round(pose.stumble * 2);
  const bob = pose.jump > 0 ? 0 : Math.abs(Math.sin(pose.phase)) > 0.7 ? -1 : 0;
  const f = Math.round(y) + bob;
  const r = (dx: number, dy: number, w: number, h: number, color: string) =>
    buf.rect(c + dx, f + dy, w, h, color);

  // Legs.
  const sinP = Math.sin(pose.phase);
  const lifts = pose.jump > 0 ? [0.9, 0.7] : [Math.max(0, sinP), Math.max(0, -sinP)];
  [-4, 1].forEach((lx, i) => {
    const q = lifts[i];
    const footY = -Math.round(q * 5);
    const kneeY = -6 - Math.round(q * 2);
    r(lx, -12, 3, 12 + kneeY, DEV.pants);
    r(lx, kneeY, 3, footY - kneeY - 1, DEV.pantsShade);
    r(lx - (i === 0 ? 1 : 0), footY - 2, 4, 2, DEV.shoe);
    if (q > 0.3) {
      r(lx - (i === 0 ? 1 : 0), footY - 1, 4, 1, DEV.sole);
    }
  });

  // Torso: sweater vest over a white shirt, collar and belt.
  const t = lean;
  r(-6 + t, -23, 12, 11, DEV.vest);
  r(5 + t, -23, 1, 11, DEV.vestShade);
  r(-6 + t, -13, 12, 1, DEV.pantsShade);
  r(-2 + t, -24, 4, 2, DEV.shirt);
  r(-3 + t, -19, 1, 1, DEV.vestPattern);
  r(2 + t, -19, 1, 1, DEV.vestPattern);
  r(-1 + t, -16, 1, 1, DEV.vestPattern);
  r(-4 + t, -16, 1, 1, DEV.vestPattern);
  r(3 + t, -16, 1, 1, DEV.vestPattern);
  r(-8 + t, -23, 2, 4, DEV.shirt);
  r(6 + t, -23, 2, 4, DEV.shirt);
  // The tie flaps over his shoulder while he runs.
  const flap = Math.sin(pose.phase * 2) > 0 ? 0 : 1;
  r(-5 + t, -25 + flap, 2, 2, DEV.tie);
  r(-6 + t, -26 + flap * 2, 1, 2, DEV.tie);

  // Arms: coffee mug on the left, rolled-up printout on the right.
  const swingArm = Math.sin(pose.phase) * 2;
  let mug = { x: c - 9 + t, y: f - 14 + Math.round(swingArm) };
  let hand = { x: c + 8 + t, y: f - 14 - Math.round(swingArm) };
  if (pose.jump > 0) {
    mug = { x: c - 10, y: f - 27 };
    hand = { x: c + 9, y: f - 28 };
  }
  if (pose.stumble > 0) {
    mug = { x: c - 13, y: f - 25 };
    hand = { x: c + 10 + t, y: f - 31 };
  }
  if (pose.swing > 0) {
    hand = { x: c + 6 + t, y: f - 33 - Math.round(pose.swing * 2) };
  }
  buf.line(c - 7 + t, f - 21, mug.x + 1, mug.y - 2, 2, DEV.skin);
  buf.line(c + 7 + t, f - 21, hand.x, hand.y, 2, DEV.skin);
  // Mug (tilted and empty while the coffee is flying).
  const mx = mug.x - 2;
  const my = mug.y - 3;
  if (pose.stumble > 0) {
    buf.rect(mx, my, 3, 4, DEV.mug);
    buf.rect(mx + 3, my + 1, 1, 2, DEV.mugShade);
  } else {
    buf.rect(mx, my, 4, 3, DEV.mug);
    buf.rect(mx + 3, my, 1, 3, DEV.mugShade);
    buf.rect(mx - 1, my + 1, 1, 1, DEV.mug);
    if (pose.hasCoffee) {
      buf.rect(mx, my, 3, 1, RETRO.coffee);
      if (Math.sin(pose.time * 9) > 0) {
        buf.rect(mx + 1, my - 2 - Math.round((pose.time * 3) % 2), 1, 1, '#E8E2D6');
      }
    }
  }
  // Rolled-up printout.
  if (pose.swing > 0) {
    buf.line(hand.x, hand.y, hand.x - 3, hand.y - 5, 2, DEV.paper);
    buf.rect(hand.x - 2, hand.y - 3, 1, 1, DEV.paperLine);
    if (pose.swing > 0.35 && pose.swing < 0.9) {
      buf.line(c - 4, f - 40, c + 5, f - 41, 1, RETRO.cream);
      buf.rect(c + 6, f - 40, 1, 2, RETRO.cream);
    }
  } else {
    buf.line(hand.x, hand.y, hand.x + 1, hand.y - 5, 2, DEV.paper);
    buf.rect(hand.x + 1, hand.y - 3, 1, 1, DEV.paperLine);
  }

  // Head.
  const h = lean * 2;
  r(-1 + h, -26, 3, 2, DEV.skin);
  if (pose.lookBack) {
    // Turned to look back at the bug: glasses, raised eyebrow, mustache, open mouth.
    r(-5 + h, -32, 7, 7, DEV.skin);
    r(-2 + h, -35, 7, 4, DEV.hair);
    r(1 + h, -32, 4, 6, DEV.hair);
    r(0 + h, -36, 2, 1, DEV.hair);
    r(3 + h, -36, 2, 1, DEV.hairLight);
    r(-6 + h, -29, 1, 2, DEV.skin);
    r(-6 + h, -32, 4, 4, DEV.glasses);
    r(-5 + h, -31, 2, 2, DEV.lens);
    r(-6 + h, -34, 4, 1, DEV.mustache);
    r(-7 + h, -27, 4, 1, DEV.mustache);
    r(-6 + h, -26, 2, 1, DEV.mouth);
    r(0 + h, -29, 1, 2, DEV.skinShade);
    r(5 + h, -35, 1, 1, '#9FD4F0');
    r(6 + h, -34, 1, 2, '#9FD4F0');
  } else {
    r(-4 + h, -32, 8, 7, DEV.skin);
    r(-5 + h, -34, 10, 7, DEV.hair);
    for (let i = 0; i < 5; i++) {
      r(-5 + h + i * 2, -35, 1, 1, DEV.hair);
      r(-4 + h + i * 2, -33 + (i % 2), 1, 1, DEV.hairLight);
    }
    r(-6 + h, -32, 1, 3, DEV.hair);
    r(5 + h, -32, 1, 3, DEV.hair);
    r(-6 + h, -29, 1, 2, DEV.skin);
    r(5 + h, -29, 1, 2, DEV.skin);
    r(-6 + h, -30, 1, 1, DEV.glasses);
    r(5 + h, -30, 1, 1, DEV.glasses);
    r(-3 + h, -27, 6, 1, DEV.skinShade);
  }
}

/** The giant bug chasing the developer, rising from the bottom edge. Coordinates in pixels. */
export function drawGiantBug(buf: PixelBuffer, cx: number, top: number, width: number, time: number): void {
  const w = width;
  const shell = '#2E1C12';
  const dark = '#1A100A';
  const leg = '#24160E';
  // Legs (behind the body), scuttling.
  for (const side of [-1, 1]) {
    for (let i = 0; i < 3; i++) {
      const phase = time * 11 + i * 2.1 + (side > 0 ? Math.PI : 0);
      const lift = Math.sin(phase) * w * 0.035;
      const hipX = cx + side * w * 0.4;
      const hipY = top + w * (0.34 + i * 0.16);
      const kneeX = cx + side * w * (0.58 + i * 0.02);
      const kneeY = top + w * (0.18 + i * 0.17) - lift;
      const tipX = cx + side * w * (0.5 - i * 0.04);
      const tipY = top + w * (0.02 + i * 0.2) - lift * 1.6;
      buf.line(hipX, hipY, kneeX, kneeY, Math.max(2, w * 0.028), leg);
      buf.line(kneeX, kneeY, tipX, tipY, Math.max(1, w * 0.02), leg);
      buf.rect(tipX - 1, tipY - 1, 2, 2, dark);
    }
  }
  // Body and shell.
  buf.ellipse(cx, top + w * 0.68, w * 0.46, w * 0.5, dark);
  buf.ellipse(cx, top + w * 0.7, w * 0.44, w * 0.48, shell);
  buf.ellipse(cx - w * 0.14, top + w * 0.52, w * 0.12, w * 0.16, '#5C3A22');
  buf.ellipse(cx + w * 0.14, top + w * 0.52, w * 0.12, w * 0.16, '#4A2E1B');
  buf.rect(cx - 0.5, top + w * 0.3, 1, w * 0.7, dark);
  for (let i = 0; i < 3; i++) {
    buf.rect(cx - w * 0.36, top + w * (0.56 + i * 0.12), w * 0.72, 1, '#43291A');
  }
  // Head with angry eyes looking up at the developer.
  buf.ellipse(cx, top + w * 0.18, w * 0.24, w * 0.12, leg);
  for (const side of [-1, 1]) {
    const ex = cx + side * w * 0.1;
    const ey = top + w * 0.16;
    buf.ellipse(ex, ey, w * 0.06, w * 0.045, '#F4EFE0');
    buf.rect(ex - 1, ey - 2, 2, 2, RETRO.ink);
    buf.line(ex - side * w * 0.07, ey - w * 0.07, ex + side * w * 0.05, ey - w * 0.04, 2, dark);
  }
  // Clacking mandibles.
  const open = (Math.sin(time * 14) + 1) * w * 0.025;
  for (const side of [-1, 1]) {
    const bx = cx + side * w * 0.07;
    const by = top + w * 0.08;
    const mx = cx + side * (w * 0.1 + open);
    const my = top - w * 0.03;
    buf.line(bx, by, mx, my, Math.max(2, w * 0.025), leg);
    buf.line(mx, my, mx - side * w * 0.05, my - w * 0.02, Math.max(1, w * 0.018), leg);
  }
  // Long waving antennae.
  for (const side of [-1, 1]) {
    let px = cx + side * w * 0.04;
    let py = top + w * 0.06;
    for (let k = 1; k <= 6; k++) {
      const nx = cx + side * (w * 0.04 + k * w * 0.045);
      const ny = top + w * 0.06 - k * w * 0.055 + Math.sin(time * 5 + k * 0.8 + side) * k * 0.8;
      buf.line(px, py, nx, ny, 1, leg);
      px = nx;
      py = ny;
    }
  }
}
