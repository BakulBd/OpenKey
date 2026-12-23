/**
 * Builds packages/protocols/src/families/rk-classic/keys.json from the KB.ini files of RK's own
 * Windows software, for the models in the classic RK model list.
 *
 *   pnpm rk-keys <path to …/rk/Dev>
 *
 * The KB.ini files are RK's configuration as published in vinc3m1/kludgeknight (public/rk/Dev).
 * Only facts are kept: per key its rectangle on RK's keyboard picture, its Windows virtual-key code
 * and its index in the key-map and colour tables (`Kn=x1,y1,x2,y2, type,VK,0x00,index`), plus the
 * board's `RGBKb` flag. Every field is parsed as a number; nothing from the files is executed.
 */
import { readdirSync, writeFileSync, existsSync } from 'node:fs';
import path from 'node:path';
import { RK_CLASSIC_MODELS } from '../../../packages/protocols/src/families/rk-classic/models.js';
import { num, parseByTech, text } from './kbini.js';
import type { Key } from './kbini.js';

const dev = process.argv[2];
if (!dev || !existsSync(dev)) {
  console.error('usage: pnpm rk-keys <path to rk/Dev>');
  process.exit(2);
}

const out: Record<string, { rgb: boolean; keys: Key[] }> = {};
const folders = readdirSync(dev).filter((n) => /^[0-9a-fA-F]{4}$/.test(n));

for (const [pid] of RK_CLASSIC_MODELS) {
  const folder = folders.find((n) => parseInt(n, 16) === pid);
  const file = folder && path.join(dev, folder, 'KB.ini');
  if (!file || !existsSync(file)) throw new Error(`no KB.ini for ${pid.toString(16)}`);
  let section = '';
  let rgb = false;
  const keys: Key[] = [];
  for (const raw of text(file).split(/\r?\n/)) {
    const line = raw.trim();
    if (line.startsWith('[')) {
      section = line;
      continue;
    }
    if (section === '[OPT]' && /^RGBKb=/.test(line)) rgb = line.slice(6).trim() === '1';
    const m = section === '[KEY]' && /^K\d+=(.*)$/.exec(line);
    if (!m) continue;
    const f = m[1]!.split(',');
    if (f.length < 8) continue;
    const [x1, y1, x2, y2, type, vk, , index] = f.map(num);
    keys.push(
      type === 2 ? [x1!, y1!, x2!, y2!, vk!, index!] : [x1!, y1!, x2!, y2!, vk!, index!, type!],
    );
  }
  if (!keys.length) throw new Error(`no keys for ${pid.toString(16)}`);
  out[pid.toString(16).padStart(4, '0')] = { rgb, keys };
}

const target = 'packages/protocols/src/families/rk-classic/keys.json';
writeFileSync(target, JSON.stringify(out) + '\n');
console.log(`${Object.keys(out).length} models → ${target}`);

/**
 * BY Tech boards configured by RK's software (`Fw=1`): the same key table, plus the factory
 * functions of the FN1 and FN2 layers (`[FN1]`, `[FN2]`: `Kn=0x09,0x01,code` gives the BY Tech code,
 * `Kn=0x02,VK,0x00` a Windows key code), keyed by the matrix index of key `Kn`.
 */
const BY_TECH_FOLDERS = ['015e', '01af'];
const byTech: Record<string, unknown> = {};
for (const id of BY_TECH_FOLDERS) {
  const folder = folders.find((n) => n.toLowerCase() === id);
  const file = folder && path.join(dev, folder, 'KB.ini');
  if (!file || !existsSync(file)) throw new Error(`no KB.ini for ${id}`);
  byTech[id] = parseByTech(file);
}
const byTechTarget = 'packages/protocols/src/families/by-tech/rk-keys.json';
writeFileSync(byTechTarget, JSON.stringify(byTech) + '\n');
console.log(`${Object.keys(byTech).length} BY Tech models → ${byTechTarget}`);
