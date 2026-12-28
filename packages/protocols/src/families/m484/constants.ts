import { ProtocolError } from '@openkey/core';

export const M484_PROTOCOL_ID = 'm484';
export const rates = [1000, 2000, 4000, 8000] as const;

export function check(ok: unknown, message = 'Invalid M484 value.'): asserts ok {
  if (!ok) throw new ProtocolError(message);
}

export function integer(n: number, min: number, max: number) {
  check(Number.isInteger(n) && n >= min && n <= max);
  return n;
}

// Match complete, unpadded requests. Magnetic reads and writes share an opcode.
export function packet(q: number[]) {
  const [op, bank, hi, page, size, sub, a, b] = q;
  const n = q.length;
  const pageSize = (last: number, full: number, tail: number) =>
    hi === 0 && page! <= last && size === (page === last ? tail : full) && n === size + 5;
  const simple = !bank && !hi && !page;
  const allowed =
    (n === 1 && [1, 10, 13, 14].includes(op!)) ||
    (op === 7 && ((n === 2 && bank === 1) || (simple && size === 14 && n === 19))) ||
    (op === 0x18 && (bank === 0 || bank === 2) && pageSize(9, 56, 24)) ||
    (op === 0x19 && bank! < 10 && pageSize(4, 58, 24)) ||
    (op === 0x22 && bank! < 40 && pageSize(0, 50, 50) && sub! <= 3) ||
    (op === 0x21 &&
      simple &&
      ((sub === 9 &&
        ((size === 1 && n === 6) ||
          (size === 0 && n === 8 && a === 1 && rates.some((hz) => hz === b! * 1000)))) ||
        (size === 24 &&
          ((sub === 4 && n === 6) ||
            (sub === 5 && n === 8 && a! < 6 && b! < 22) ||
            (sub === 10 && ((a === 0 && n === 7) || (a === 1 && n === 8 && b! <= 7))) ||
            (n === 36 &&
              [0, 12, 13].includes(sub!) &&
              q.slice(6, 28).filter(Boolean).length === 1 &&
              q.slice(6, 28).every((v) => [0, 1, 2, 4, 8, 16, 32].includes(v)))))));
  check(allowed, 'Blocked M484 command.');
  const out = new Uint8Array(63);
  out.set(Array.from(q, (v) => integer(v, 0, 255)));
  return out;
}
