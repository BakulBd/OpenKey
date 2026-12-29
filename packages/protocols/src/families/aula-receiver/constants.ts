export const K686_CODE = '03 00 00 00 01 20';
export const K686_SAVE = 0x0a;

/** The K686 has a narrower command set than the other receiver models. */
export const K686_ALLOWED: ReadonlySet<number> = new Set([0x05, 0x44, 0x04, K686_SAVE]);
