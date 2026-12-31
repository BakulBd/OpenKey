import { ProtocolError } from '@openkey/core';
import type { PerKeyRgb } from '@openkey/core';
import { BATCH, Op, REPORT_BYTES } from './constants.js';

const END = REPORT_BYTES - 2;

function checksum(bytes: Uint8Array): number {
  let crc = 0xffff;
  for (const octet of bytes.subarray(0, END)) {
    crc ^= octet;
    for (let bit = 8; bit; bit--) crc = (crc >>> 1) ^ (-(crc & 1) & 0xa001);
  }
  return crc;
}

export function intact(bytes: Uint8Array): boolean {
  return (
    bytes.length === REPORT_BYTES &&
    bytes[0]! >= 3 &&
    bytes[0]! < END &&
    checksum(bytes) === (bytes[END]! | (bytes[END + 1]! << 8))
  );
}

export function reports(op: number, token: number, data: number[] = []): Uint8Array[] {
  const stream = Uint8Array.of(0, token, op >>> 8, op, ...data);
  const result: Uint8Array[] = [];
  for (let offset = 0; offset < stream.length; offset += END - 3) {
    const part = stream.subarray(offset, offset + END - 3);
    const more = offset + part.length < stream.length;
    const out = new Uint8Array(REPORT_BYTES);
    out.set([part.length + 2, result.length | (more ? 128 : 0), op === Op.identify ? 0 : 1]);
    out.set(part, 3);
    new DataView(out.buffer).setUint16(END, checksum(out), true);
    result.push(out);
  }
  return result;
}

export function batches(colors: PerKeyRgb, valid: ReadonlySet<number>): number[][] {
  const entries = Object.entries(colors).map(([key, { r, g, b }]) => {
    const id = Number(key);
    if (String(id) !== key || !valid.has(id)) throw new ProtocolError('Unknown light.');
    if (![r, g, b].every((n) => Number.isInteger(n) && n >= 0 && n <= 255))
      throw new ProtocolError('Use whole colour values from 0 to 255.');
    return [3, id, 0, r, g, b];
  });
  const chunks: number[][] = [];
  for (let i = 0; i < entries.length; i += BATCH) {
    const group = entries.slice(i, i + BATCH);
    const end = i + group.length === entries.length;
    chunks.push([group.length + Number(end), ...group.flat(), ...(end ? [0] : [])]);
  }
  return chunks;
}
