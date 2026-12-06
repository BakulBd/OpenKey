export interface CherryModel {
  productId: number;
  model: string;
  size: 'full' | 'tkl';
  perKey: boolean;
}

/**
 * Verified Cherry RGB / Backlit keyboards (VID 0x046A, usagePage 0xFF1C, report ID 0x04),
 * from OpenRGB CherryKeyboardController & skraus-dev/cherryrgb-rs (facts only).
 */
export const CHERRY_MODELS: readonly CherryModel[] = [
  { productId: 0x0077, model: 'MX Board 3.0S FL NBL', size: 'full', perKey: false },
  { productId: 0x0079, model: 'MX Board 3.0S FL RGB', size: 'full', perKey: true },
  { productId: 0x0083, model: 'MX Board 3.0S FL RGB (Korean)', size: 'full', perKey: true },
  { productId: 0x00ab, model: 'MX 1.0 FL Backlit', size: 'full', perKey: false },
  { productId: 0x00ac, model: 'MX Board 1.0 TKL RGB', size: 'tkl', perKey: true },
  { productId: 0x00b7, model: 'MX Board 8.0 TKL RGB', size: 'tkl', perKey: true },
  { productId: 0x00bb, model: 'MX Board 10.0 FL RGB', size: 'full', perKey: true },
  { productId: 0x00c3, model: 'G80-3000 TKL NBL', size: 'tkl', perKey: false },
  { productId: 0x01a6, model: 'MX Board 2.0S FL RGB (EU ISO)', size: 'full', perKey: true },
  { productId: 0x00c4, model: 'MX Board 2.0S FL RGB (US)', size: 'full', perKey: true },
  { productId: 0x00ce, model: 'MX Board 2.0S FL NBL', size: 'full', perKey: false },
  { productId: 0x00c5, model: 'G80-3000 TKL RGB', size: 'tkl', perKey: true },
  { productId: 0x00c7, model: 'MV Board 3.0 FL RGB', size: 'full', perKey: true },
  { productId: 0x00c9, model: 'CCF MX 8.0 TKL Backlit', size: 'tkl', perKey: false },
  { productId: 0x00ca, model: 'CCF MX 1.0 TKL Backlit', size: 'tkl', perKey: false },
  { productId: 0x00cb, model: 'CCF MX 1.0 TKL NBL', size: 'tkl', perKey: false },
  { productId: 0x00cd, model: 'G80-3000 TKL NBL (Korean)', size: 'tkl', perKey: false },
  { productId: 0x00d2, model: 'MX 1.0 FL NBL', size: 'full', perKey: false },
  { productId: 0x00d3, model: 'MX 1.0 FL RGB', size: 'full', perKey: true },
  { productId: 0x00dd, model: 'G80-3000N TKL RGB (EU ISO)', size: 'tkl', perKey: true },
  { productId: 0x00e0, model: 'G80-3000N TKL RGB (US)', size: 'tkl', perKey: true },
  { productId: 0x00de, model: 'G80-3000N FL RGB (EU ISO)', size: 'full', perKey: true },
  { productId: 0x00e1, model: 'G80-3000N FL RGB (US)', size: 'full', perKey: true },
  { productId: 0x00df, model: 'MX Board 10.0N FL RGB (EU ISO)', size: 'full', perKey: true },
  { productId: 0x00e2, model: 'MX Board 10.0N FL RGB (US)', size: 'full', perKey: true },
];

export function cherryModel(productId: number): CherryModel | undefined {
  return CHERRY_MODELS.find((m) => m.productId === productId);
}
