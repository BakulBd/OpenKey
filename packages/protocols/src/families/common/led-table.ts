/**
 * Parses a compact `<key name>=<LED index>` table (separated by whitespace) into a slot array of
 * length `count`, with `''` for unused slots. Splits at the last `=` so the `=` key (`==54`) works.
 */
export function ledSlots(table: string, count: number): string[] {
  if (!Number.isInteger(count) || count < 0) {
    throw new RangeError(`Invalid LED slot count: ${count}`);
  }
  const slots = new Array<string>(count).fill('');
  const trimmed = table.trim();
  if (!trimmed) return slots;
  for (const entry of trimmed.split(/\s+/)) {
    const eq = entry.lastIndexOf('=');
    if (eq <= 0) throw new Error(`Invalid LED table entry: "${entry}"`);
    const name = entry.slice(0, eq);
    const raw = entry.slice(eq + 1);
    const index = Number(raw);
    if (!/^-?\d+$/.test(raw) || index < 0 || index >= count) {
      throw new RangeError(`LED index "${raw}" for "${name}" is out of range (0..${count - 1})`);
    }
    if (slots[index]) {
      throw new Error(`Duplicate LED index ${index} ("${slots[index]}" and "${name}")`);
    }
    slots[index] = name;
  }
  return slots;
}
