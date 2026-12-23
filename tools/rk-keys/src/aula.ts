/**
 * Builds packages/protocols/src/families/by-tech/aula-keys.json from the KB.ini files of the official
 * AULA and AJAZZ Windows drivers ("BYCOMBO4", `Fw=24`).
 *
 *   pnpm aula-keys <folder with one unpacked driver per folder>
 *
 * Only facts are kept, as for the RK boards (see main.ts): key rectangles, key codes, matrix indices
 * and the factory functions of the FN1 layer. Nothing from the drivers is executed.
 */
import { existsSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { vkCode } from '../../../packages/protocols/src/families/by-tech/rkkeys.js';
import { parseByTech } from './kbini.js';
import type { ByTechKeys, FnField } from './kbini.js';

const root = process.argv[2];
if (!root || !existsSync(root)) {
  console.error('usage: pnpm aula-keys <folder of unpacked drivers>');
  process.exit(2);
}

/** Models with the same table share one entry (F87 = F87 PRO, and every "Wired" version). */
const FILES: Record<string, string> = {
  f75: 'f75/out/app/Dev/kb/1',
  'f75-iso': 'f75es/out/app/Dev/kb/1',
  'f75-kr': 'f75/out/app/Dev/kb/F75KR',
  f87: 'f87pro/out/app/Dev/kb/F87PRO',
  f99: 'f99/out/app/Dev/kb/1',
  'f99-pro': 'f99pro/out/app/Dev/kb/F99Pro',
  f108: 'f108/out/app/Dev/kb',
  'ak870-v2': 'ak870v2-wired/out/app/Dev/kb',
};

/**
 * Media keys the F99 files give by number (`4,n,0`) instead of by code. The F87 PRO file gives the
 * same keys of the same row (F1, F2, F7–F12) by code, which is how the numbers were read.
 */
const MEDIA: Record<number, number> = {
  0x22: 0xcd, // play / pause
  0x24: 0xb6, // previous
  0x25: 0xb5, // next
  0x26: 0xe9, // volume up
  0x27: 0xea, // volume down
  0x28: 0xe2, // mute
  0x29: 0x6f, // screen brightness up
  0x2a: 0x70, // screen brightness down
};

const swap = (v: number): number =>
  (((v & 0xff) << 24) | ((v & 0xff00) << 8) | ((v >>> 8) & 0xff00) | (v >>> 24)) >>> 0;

/**
 * Every Fn function as the 32-bit code the keyboard stores: `9,1,code` as written, `9,0,code` in the
 * opposite byte order (the F99 file), `2,key,modifiers` and `4,media key,0`.
 */
const fnCode: FnField = (type, a, b) => {
  if (type === 9) return [9, a === 0 ? swap(b) : b];
  if (type === 4 && MEDIA[a]) return [9, (0x02000000 | MEDIA[a]) >>> 0];
  const code = type === 2 ? vkCode(a) : undefined;
  if (code === undefined) throw new Error(`unknown Fn function ${type},${a},${b}`);
  return [9, (code | (b << 16)) >>> 0];
};

const out: Record<string, ByTechKeys> = {};
for (const [id, folder] of Object.entries(FILES)) {
  const t = parseByTech(path.join(root, folder, 'KB.ini'), fnCode);
  if (!t.keys.length) throw new Error(`no keys for ${id}`);
  // Every key of these boards has its own colour; the files leave the flag out.
  out[id] = { ...t, rgb: true };
}

const target = 'packages/protocols/src/families/by-tech/aula-keys.json';
writeFileSync(target, JSON.stringify(out) + '\n');
console.log(`${Object.keys(out).length} boards → ${target}`);
