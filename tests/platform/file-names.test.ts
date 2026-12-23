import { execFileSync } from 'node:child_process';
import { describe, expect, it } from 'vitest';
import { ROOT } from '../helpers.js';

/**
 * Windows and macOS do not tell `Board.tsx` from `board.ts`: an import of './board.js' then finds
 * either file. Linux does, so a clash only shows up on the other systems.
 */
describe('file names', () => {
  it('has no two source files that differ only by letter case', () => {
    let files: string[];
    try {
      files = execFileSync('git', ['ls-files', '--cached', '--others', '--exclude-standard'], {
        cwd: ROOT,
        encoding: 'utf8',
      }).split('\n');
    } catch {
      return; // not a git checkout (a source archive)
    }
    const seen = new Map<string, string>();
    const clashes: string[] = [];
    for (const file of files.filter((f) => /\.(ts|tsx|js|mjs|css|json)$/.test(f))) {
      // './board.js' in an import stands for .ts, .tsx and .js alike.
      const path = file.replace(/\.(tsx|ts|js|mjs)$/, '');
      const other = seen.get(path.toLowerCase());
      if (other !== undefined && other !== path) clashes.push(`${other} and ${path}`);
      else seen.set(path.toLowerCase(), path);
    }
    expect(clashes).toEqual([]);
  });
});
