import { MemoryStateStore, PacketLog, isMouseDriver } from '@openkey/core';
import type { KeyboardLayout, PhysicalKey } from '@openkey/core';
import { ansiLayout, getLayout } from '@openkey/devices';
import { VIA_PROFILES } from '@openkey/devices/catalog';
import {
  createDefaultRegistry,
  kaleidoscope,
  openDriver,
  sinowealthPages,
  zmk,
} from '@openkey/protocols';
import { demoDevice } from '../../../apps/web/src/state/demo-devices.js';
import { DEMO_KINDS } from '../../../apps/web/src/state/demo-kinds.js';
import type { DemoKind } from '../../../apps/web/src/state/demo-kinds.js';

/** Drawing units per key unit; keys are one unit narrower than their cell, which leaves the gap. */
const U = 10;

export interface Outlines {
  /** Each distinct board once: width, height, keys as an SVG path, knobs and screens as another. */
  shapes: [w: number, h: number, keys: string, extras: string][];
  demos: Record<string, number>;
}

const n = (v: number) => String(Math.round(v * 10) / 10);

function key(k: PhysicalKey): string {
  const [w, h] = [k.w * U - 1, k.h * U - 1];
  const [x, y] = [k.x * U + 0.5, k.y * U + 0.5];
  if (!k.angle) return `M${n(x)} ${n(y)}h${n(w)}v${n(h)}h${n(-w)}z`;
  const a = (k.angle * Math.PI) / 180;
  const [cx, cy] = [x + w / 2, y + h / 2];
  const at = (dx: number, dy: number) =>
    `${n(cx + dx * Math.cos(a) - dy * Math.sin(a))} ${n(cy + dx * Math.sin(a) + dy * Math.cos(a))}`;
  return `M${at(-w / 2, -h / 2)}L${at(w / 2, -h / 2)}L${at(w / 2, h / 2)}L${at(-w / 2, h / 2)}z`;
}

function outline(l: KeyboardLayout): Outlines['shapes'][number] {
  const extras = (l.extras ?? []).map((e) => {
    const [x, y, w, h] = [e.x * U + 0.5, e.y * U + 0.5, e.w * U - 1, e.h * U - 1];
    if (e.kind === 'screen') return `M${n(x)} ${n(y)}h${n(w)}v${n(h)}h${n(-w)}z`;
    const r = Math.min(w, h) / 2;
    return `M${n(x + w / 2 - r)} ${n(y + h / 2)}a${n(r)} ${n(r)} 0 1 0 ${n(2 * r)} 0a${n(r)} ${n(r)} 0 1 0 ${n(-2 * r)} 0z`;
  });
  return [
    Math.ceil(l.width * U),
    Math.ceil(l.height * U),
    l.keys.map(key).join(''),
    extras.join(''),
  ];
}

/** Demos whose board is only known after a choice in the app; they are drawn as what they simulate. */
const STAND_INS: Partial<Record<DemoKind, () => KeyboardLayout>> = {
  'ak820-crs': () => getLayout('ak820-max-crs'),
  via: () => sixty,
  vial: () => sixty,
  // Its driver lists the key slots it read; the board itself is a 60 %.
  'monsgeek-fun60': () => sixty,
  // Its receiver names no keys; the K686 Eisa Pro is a compact full-size board.
  'redragon-k686-receiver': () =>
    ansiLayout({
      id: 'k686',
      name: 'K686',
      size: 'compact99',
      light: () => null,
      source: 'Standard ANSI geometry',
    }),
  'redragon-k617': () => sinowealthPages.picture('pages', 'k617'),
  'machenike-k500': () => sinowealthPages.picture('stream', 'k500'),
};
const sixty = ansiLayout({
  id: '60',
  name: '60%',
  size: '60',
  light: () => null,
  source: 'Standard ANSI geometry',
});

/** The layout a demo's driver reports, or null for a mouse. */
export async function layoutOf(kind: DemoKind): Promise<KeyboardLayout | null> {
  const known = STAND_INS[kind]?.();
  if (known) return known;
  const demo = await demoDevice(kind);
  if (!demo) return null;
  if ('channel' in demo) {
    if (kaleidoscope.isFocusPort(demo.usb)) {
      const d = new kaleidoscope.KaleidoscopeDriver(demo.channel, demo.usb);
      await d.connect();
      return d.getLayout();
    }
    const d = new zmk.ZmkStudioDriver(demo.channel);
    await d.connect();
    demo.onLocked?.();
    if (d.locked) await d.waitForUnlock(10_000);
    return d.getLayout();
  }
  const registry = createDefaultRegistry();
  const log = new PacketLog();
  const detection = await registry.detect(demo.group, {
    level: 'handshake',
    log,
    consent: demo.consent ?? [],
  });
  const { driver } = await openDriver(demo.group, detection, {
    registry,
    log,
    store: new MemoryStateStore(),
  });
  const layout = isMouseDriver(driver) ? null : driver.getLayout();
  await driver.disconnect();
  return layout;
}

export const demoIds = (): DemoKind[] => [
  ...DEMO_KINDS,
  ...VIA_PROFILES.map((p) => `via:${p.id}` as const),
];

/** Draws every demo keyboard from the layout its own driver reports. Mice have no keys to draw. */
export async function demoOutlines(kinds: readonly DemoKind[] = demoIds()): Promise<Outlines> {
  const shapes = new Map<string, number>();
  const demos: Record<string, number> = {};
  const layouts = await Promise.all(kinds.map(layoutOf));
  for (const [i, layout] of layouts.entries()) {
    if (!layout?.keys.length) continue;
    const id = JSON.stringify(outline(layout));
    if (!shapes.has(id)) shapes.set(id, shapes.size);
    demos[kinds[i]!] = shapes.get(id)!;
  }
  return {
    shapes: [...shapes.keys()].map((s) => JSON.parse(s) as Outlines['shapes'][number]),
    demos,
  };
}
