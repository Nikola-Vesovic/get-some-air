// Types for the qrcode encoder entry point. The TV imports it directly because the package's own
// typings reference @types/node, which would leak Node globals (e.g. setTimeout(): Timeout) into
// the whole browser compilation.
declare module 'qrcode/lib/core/qrcode' {
  export interface QrBitMatrix {
    readonly size: number;
    readonly data: Uint8Array;
    get(row: number, col: number): number;
  }

  export interface QrCode {
    readonly modules: QrBitMatrix;
    readonly version: number;
  }

  export function create(
    text: string,
    options?: { errorCorrectionLevel?: 'L' | 'M' | 'Q' | 'H' },
  ): QrCode;
}
