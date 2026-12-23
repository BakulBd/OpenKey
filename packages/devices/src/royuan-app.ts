import royuanApp from './royuan-app.json' with { type: 'json' };

/**
 * One keyboard model of the ROYUAN app, which Akko, MonsGeek, Epomaker, Attack Shark and many other
 * makers ship, written by `pnpm royuan-app`. The models share a few USB identities; a keyboard says
 * which one it is when asked to identify itself.
 */
export interface RoyuanAppRow {
  /** Empty where the app does not say who sells it. */
  brand: string;
  model: string;
  /** Numbers the keyboard may identify itself with, one for each version. */
  ids: number[];
  /** USB identities in `VID:PID` form. */
  usb: string[];
  magnetic?: true;
  /** What OpenKey changes on at least one version: switch distances, lighting, keys, key colours. */
  travel?: true;
  light?: true;
  edit?: true;
  perKey?: true;
}

export const ROYUAN_APP = royuanApp as unknown as readonly RoyuanAppRow[];
