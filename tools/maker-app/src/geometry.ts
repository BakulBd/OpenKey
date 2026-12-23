import { chromium } from 'playwright-core';

export interface AppKey {
  value?: number;
  key?: number | string;
  name?: string;
  className?: string;
  disabled?: boolean;
}

/** [left, width, height] of each key of each row, in key units. */
export type Boxes = [number, number, number][][];

const esc = (s: string) => s.replace(/[&<>"]/g, (c) => `&#${c.charCodeAt(0)};`);

/**
 * Measures the key rows as the app lays them out. The app keeps no sizes: a key only has class names,
 * and its style sheet does the rest. The rows are put into an empty page of ours with that style
 * sheet, used as data: no script runs, nothing is loaded and the page is offline.
 */
export async function measure(
  css: string,
  scope: string,
  layouts: Record<string, AppKey[][]>,
): Promise<Record<string, Boxes>> {
  const style = css
    .replace(/url\([^)]*\)/g, 'none')
    .replace(/@import[^;]+;/g, '')
    .replace(/@media[^{]+\{(?:[^{}]*\{[^}]*\})*[^}]*\}/g, '')
    .replace(/<\/style/gi, '');
  const html = Object.entries(layouts)
    .map(
      ([name, rows]) =>
        `<div data-l="${esc(name)}" style="display:flex;justify-content:center"><div class="keyboard" ${scope}>${rows
          .map(
            (row) =>
              `<div class="flex keyboard-list" ${scope}>${row
                .map(
                  (k) =>
                    `<div class="keyboard-item no-select flex fvertical ${esc(k.className ?? '')}" ${scope}></div>`,
                )
                .join('')}</div>`,
          )
          .join('')}</div></div>`,
    )
    .join('\n');
  const browser = await chromium.launch({ channel: 'chrome', headless: true });
  try {
    const context = await browser.newContext({
      offline: true,
      javaScriptEnabled: false,
      viewport: { width: 1920, height: 800 },
    });
    const page = await context.newPage();
    // The app's own scale: the root font size is the window's width divided by 8.6.
    await page.setContent(
      `<!doctype html><html style="font-size:223px"><head><style>${style}</style></head><body>${html}</body></html>`,
    );
    const px = await page.evaluate(() =>
      Object.fromEntries(
        [...document.querySelectorAll<HTMLElement>('[data-l]')].map((board) => [
          board.dataset.l!,
          [...board.querySelectorAll('.keyboard-list')].map((row) =>
            [...row.children].map((key): [number, number, number] => {
              const r = key.getBoundingClientRect();
              return [r.x, r.width, r.height];
            }),
          ),
        ]),
      ),
    );
    return Object.fromEntries(Object.entries(px).map(([name, rows]) => [name, inUnits(rows)]));
  } finally {
    await browser.close();
  }
}

const median = (v: number[]) => [...v].sort((a, b) => a - b)[v.length >> 1]!;

/** Pixels to key units: one unit is the distance between neighbouring letter keys. */
function inUnits(rows: Boxes): Boxes {
  const all = rows.flat();
  const left = Math.min(...all.map(([x]) => x));
  const size = median(all.map(([, w]) => w));
  const steps = rows.flatMap((r) => r.slice(1).map((k, i) => k[0] - r[i]![0]));
  const unit = median(steps);
  const units = (v: number) => Math.round((v / unit) * 20) / 20;
  const boxes = rows.map((row) =>
    row.map(([x, w, h], i): [number, number, number] => {
      const from = units(x - left);
      const end = x + w + (unit - size);
      // Neighbours share an edge, so it is rounded once; any other key ends where it ends.
      const next = row[i + 1]?.[0];
      const to = units((next !== undefined && Math.abs(next - end) < unit / 5 ? next : end) - left);
      return [from, Math.round(Math.max(0.5, to - from) * 20) / 20, h > size * 1.5 ? 2 : 1];
    }),
  );
  // Rounding can push a key one step into a two-row key that starts in the row above.
  boxes.slice(1).forEach((row, y) => {
    for (const [x, , h] of boxes[y]!)
      for (const key of row)
        if (h === 2 && key[0] < x && Math.abs(key[0] + key[1] - x - 0.05) < 0.01)
          key[1] = Math.round((x - key[0]) * 20) / 20;
  });
  return boxes;
}
