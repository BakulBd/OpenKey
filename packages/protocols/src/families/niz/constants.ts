import { ProtocolError } from '@openkey/core';

export const NIZ_PROTOCOL_ID = 'niz';
export const NIZ_SOURCE = 'cbingb666/niz-web: protocol notes and device research (facts only)';
export const NIZ_VENDOR = 0x0483;
export const NIZ_PAGE = 0x8c;
export const LIMIT = 8192;

export const Op = Object.freeze({
  identify: 0xf9,
  fetch: 0xf2,
  start: 0xf1,
  entry: 0xf0,
  finish: 0xf6,
  counts: 0xe3,
  colors: 0xe2,
  paint: 0xe1,
  block: 0xe0,
  end: 0xe6,
});

const allowed = new Set<number>(Object.values(Op));

export function check(ok: unknown): asserts ok {
  if (!ok) throw new ProtocolError('Invalid or unsupported NiZ data.');
}

export function checkOutput(p: Uint8Array) {
  check(p.length === 64 && allowed.has(p[1]!));
  if (p[1] === Op.end) check(p.every((b) => b === Op.end));
  else check(p[0] === 0);
}

export function packet(op: number) {
  check(allowed.has(op));
  const p = new Uint8Array(64);
  p[1] = op;
  return p;
}
