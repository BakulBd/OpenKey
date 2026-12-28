export const ID = 'sinowealth-pages';
export const SOURCE =
  'Syozik/Redragon-keyboard-linux-app (used on a K617), AkumaRyujin/K500LEDCONTROLLER and EvanSunde/Sinodragon-cpp (facts only)';
export type Variant = 'pages' | 'stream';
export type Page = 'settings' | 'palette' | 'keys';

// Complete payloads without the HID ID. The second key page has no documented length.
const reads = {
  settings: [0x83, 0xb6, 0, 0, 0],
  palette: [0x88, 0xb8, 0, 0, 0],
  keys: [0x89, 0xbc, 0, 0x40, 0],
};
const writes = {
  settings: [3, 0xb6, 0, 0, 0, 0, 0],
  palette: [8, 0xb8, 0, 0x40, 0, 0, 0],
  keys: [9, 0xbc, 0, 0x40, 0, 0, 0],
};
export const pages: readonly Page[] = ['settings', 'palette', 'keys'];
export const request = (page: Page) => Uint8Array.from(reads[page]);
export const header = (page: Page) => Uint8Array.from(writes[page]);

export function allowed(variant: Variant, id: number, data: Uint8Array): boolean {
  const starts = (prefix: number[]) => prefix.every((v, i) => data[i] === v);
  if (variant === 'stream') return id === 8 && data.length === 381 && starts([10, 0x7a, 1]);
  if (id === 5) return data.length === 5 && Object.values(reads).some(starts);
  return id === 6 && data.length === 1031 && Object.values(writes).some(starts);
}
