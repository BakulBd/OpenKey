import { capUsageName } from '@openkey/core';
import type { KeyboardLayout } from '@openkey/core';
import type { HidDeviceGroupInfo, HidReportInfo } from '@openkey/hid';
import { PAGE, SIZE, SOURCE, USAGE } from './constants.js';

export const US = { pid: 0x16, type: 'PD-ID100B', name: 'HHKB Studio (US)' };
export const JIS = { pid: 0x15, type: 'PD-ID120B', name: 'HHKB Studio (JIS)' };

export function studioChannel(group: HidDeviceGroupInfo) {
  const model = [US, JIS].find((m) => m.pid === group.identity.productId);
  if (!model || group.identity.vendorId !== 0x04fe) return;
  if (group.interfaces.some((i) => i.collections.some((c) => c.usagePage === 0xff00))) return;
  const full = (reports: HidReportInfo[]) =>
    reports.some((r) => r.reportId === 0 && r.size === SIZE);
  const iface = group.interfaces.find((i) =>
    i.collections.some(
      (c) =>
        c.usagePage === PAGE &&
        c.usage === USAGE &&
        (i.sizesKnown === false || (full(c.inputReports) && full(c.outputReports))),
    ),
  );
  if (iface) return { model, iface };
}

// Physical US switches only. Virtual pad positions and gaps remain opaque.
export function studioLayout(model: typeof US): KeyboardLayout {
  const keys: KeyboardLayout['keys'] = [];
  const layout = {
    id: 'hhkb-studio-' + (model === US ? 'us' : 'jis'),
    name: model.name,
    width: 15,
    height: 6,
    keys,
    source: SOURCE,
  };
  if (model !== US) return layout;
  function row(y: number, x: number, ...caps: [number, number, number?, string?][]) {
    for (const [col, usage, w = 1, label = capUsageName(7, usage)] of caps) {
      const slot = col < 0 ? -1 : y * 15 + col;
      keys.push({ id: 'key-' + slot, slot, usage, label, x, y, w, h: 1, light: null });
      x += w;
    }
  }
  const letters = (s: string) =>
    [...s].map((ch, i): [number, number] => [i + 1, ch.charCodeAt(0) - 61]);
  row(
    0,
    0,
    [0, 41],
    ...Array.from({ length: 10 }, (_, i): [number, number] => [i + 1, 30 + i]),
    [11, 45],
    [12, 46],
    [13, 49],
    [14, 53],
  );
  // layout.rs gives two end positions for Delete. Draw it without a writable slot.
  row(1, 0, [0, 43, 1.5], ...letters('QWERTYUIOP'), [11, 47], [12, 48], [-1, 76, 1.5]);
  row(2, 0, [0, 224, 1.75], ...letters('ASDFGHJKL'), [10, 51], [11, 52], [14, 40, 2.25]);
  row(
    3,
    0,
    [0, 225, 2.25],
    ...letters('ZXCVBNM'),
    [8, 54],
    [9, 55],
    [10, 56],
    [13, 229, 1.75],
    [14, 0, 1, 'Fn'],
  );
  row(4, 1.5, [2, 226], [3, 227, 1.5], [5, 44, 6], [8, 231, 1.5], [9, 230]);
  row(5, 5, [4, 0, 1.5, 'Left'], [5, 0, 1, 'Middle'], [6, 0, 1.5, 'Right']);
  return layout;
}
