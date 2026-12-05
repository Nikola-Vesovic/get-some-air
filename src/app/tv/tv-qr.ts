import { create } from 'qrcode/lib/core/qrcode';

export interface QrSvg {
  viewBox: string;
  /** One sub-path per horizontal run of dark modules, in module units. */
  path: string;
}

const EMPTY: QrSvg = { viewBox: '0 0 1 1', path: '' };

export function qrSvg(text: string, margin = 1): QrSvg {
  let modules;
  try {
    modules = create(text, { errorCorrectionLevel: 'M' }).modules;
  } catch {
    return EMPTY;
  }
  const size = modules.size;
  let path = '';
  for (let row = 0; row < size; row++) {
    let col = 0;
    while (col < size) {
      if (!modules.get(row, col)) {
        col++;
        continue;
      }
      const start = col;
      while (col < size && modules.get(row, col)) {
        col++;
      }
      const run = col - start;
      path += `M${start + margin} ${row + margin}h${run}v1h-${run}z`;
    }
  }
  const total = size + margin * 2;
  return { viewBox: `0 0 ${total} ${total}`, path };
}
