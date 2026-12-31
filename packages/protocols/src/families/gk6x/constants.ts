export const SOURCE =
  'pixeltris/GK6X (MIT; facts only): the commands and model list of a tool used on real keyboards';
export const USB = { vendorId: 0x1ea7, productId: 0x0907 };

/** What `01` may ask for: buffer size, firmware number, model number. */
export const QUESTIONS = [9, 1, 8] as const;

export const Cmd = {
  ASK: 0x01,
  /** Goes to a layer. The keyboard only uses newly stored data after this. */
  LAYER: 0x0b,
  /** Clears one kind of data of one layer; always followed by the new data. */
  CLEAR: 0x21,
  KEYS: 0x22,
  MACROS: 0x25,
  LIGHTS: 0x27,
  FN_KEYS: 0x31,
} as const;

/** The kind of data that `21` clears before a command stores it anew. */
export function sectionOf(command: number): number | undefined {
  switch (command) {
    case Cmd.KEYS:
      return 1;
    case Cmd.MACROS:
      return 4;
    case Cmd.LIGHTS:
      return 6;
    case Cmd.FN_KEYS:
      return 7;
    default:
      return undefined;
  }
}

/** The only packets this family sends. `page` is a question, or a layer from 1 (base) to 4. */
export function allowed(command: number, page: number, section = 0): boolean {
  if (command === Cmd.ASK) return QUESTIONS.some((q) => q === page) && section === 0;
  if (!Number.isInteger(page) || page < 1 || page > 4) return false;
  // The Fn keys of the base layer are fixed in the firmware.
  if (command === Cmd.CLEAR) return [1, 4, 6].includes(section) || (section === 7 && page > 1);
  if (section !== 0) return false;
  if (command === Cmd.LAYER) return page === 1;
  return sectionOf(command) !== undefined && !(command === Cmd.FN_KEYS && page === 1);
}
