import { readFileSync } from 'node:fs';
import path from 'node:path';
import { expect, it } from 'vitest';
import people from '../../apps/web/src/app/contributors.json' with { type: 'json' };
import { ROOT } from '../helpers.js';

it.each(people.contributors)('serves $login’s avatar with the correct extension', ({ avatar }) => {
  const bytes = readFileSync(path.join(ROOT, 'apps/web/public', avatar));
  const header = bytes.subarray(0, 12).toString('hex');
  const signatures: Record<string, RegExp> = {
    '.png': /^89504e470d0a1a0a/,
    '.jpg': /^ffd8ff/,
    '.gif': /^47494638/,
    '.webp': /^52494646.{8}57454250/,
  };
  expect(header).toMatch(signatures[path.extname(avatar)]!);
});
