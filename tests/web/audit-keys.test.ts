import { createRequire } from 'node:module';
import { afterEach, expect, it, vi } from 'vitest';
import { createHistory, pushHistory, redo, runTransaction, undo } from '@openkey/core';
import type { Macro, Transaction } from '@openkey/core';
import { afterUpload } from '../../apps/web/src/features/macros/upload.js';
import { afterWrite, layerRevision } from '../../apps/web/src/features/keymap/layer.js';
import {
  deadzonesChanged,
  deadzoneTransaction,
  profileTarget,
  checkProfile,
  readLatest,
} from '../../apps/web/src/features/actuation/profile.js';

it('keeps undo and redo made during a layer write against the sent baseline', () => {
  const sent = pushHistory(createHistory('original'), 'remap');
  const saved = afterWrite(undo(sent), sent);
  expect(saved.present).toBe('original');
  expect(saved.applied).toBe('remap');
  expect(redo(saved).present).toBe('remap');
  expect(afterWrite(pushHistory(sent, 'later'), sent).present).toBe('later');
});

it('requests another read after changing shape on the same layer', () => {
  expect(layerRevision('fn', 'iso')).not.toBe(layerRevision('fn', 'ansi'));
  expect(layerRevision('fn', 'iso')).not.toBe(layerRevision('base', 'iso'));
});

it('keeps a later macro clear while adopting stored gaps in untouched slots', () => {
  const sent: Macro[] = [0, 2].map((index) => ({
    index,
    events: [{ type: 'delay', ms: 10 }],
  }));
  const stored: Macro[] = sent.map(({ index }) => ({ index, events: [{ type: 'delay', ms: 20 }] }));
  const cleared = { index: 0, events: [] };
  expect(afterUpload([cleared, sent[1]!], sent, stored)).toEqual([cleared, stored[1]]);
  expect(afterUpload([], sent, stored)).toEqual([]);
});

const target = profileTarget({ profileId: 'shared', model: 'A' }, undefined);
const range = { min: 0.05, max: 1 };
const db = { globalTouchTravelMm: 1, pressDeadMm: 0.1, releaseDeadMm: 0.2 };

it('rejects other boards and broken travel profiles even with the same key count', () => {
  expect(() => checkProfile(target, target, range)).not.toThrow();
  for (const bad of [
    { ...target, model: 'different' },
    { ...target, keyboard: 'B' },
    { ...target, schema: 'unknown' },
    { ...target, analogProfile: 2 },
    { ...target, globalDeadzone: { ...db, pressDeadMm: -1 } },
    { ...target, globalDeadzone: { ...db, releaseDeadMm: 2 } },
  ]) {
    expect(() => checkProfile(bad, target, range)).toThrow();
  }
  // Files from before the keyboard was written into them.
  expect(() => checkProfile({ schema: target.schema }, target, range)).not.toThrow();
  const profile = { ...target, analogProfile: 1 };
  expect(() => checkProfile({ schema: target.schema, analogProfile: 1 }, profile, range)).toThrow();
});

it('tracks unsaved deadzones independently of key edits', () => {
  expect(deadzonesChanged(db, db)).toBe(false);
  expect(deadzonesChanged(db, { ...db, pressDeadMm: 0.3 })).toBe(true);
  expect(deadzonesChanged(db, { ...db, releaseDeadMm: 0.4 })).toBe(true);
});

it('preserves live global travel after a bulk edit and checks the result', async () => {
  let live = { ...db, globalTouchTravelMm: 2 };
  const draft = { ...db, pressDeadMm: 0.4 };
  const tx = deadzoneTransaction(
    'apply',
    async () => live,
    async (next) => {
      live = { ...next };
    },
  );
  expect((await runTransaction(tx, undefined, { ...draft })).outcome).toBe('VERIFIED');
  expect(live).toEqual({ ...draft, globalTouchTravelMm: 2 });
  const ignored = deadzoneTransaction(
    'apply',
    async () => live,
    async () => {},
  );
  expect((await runTransaction(ignored, undefined, { ...db })).outcome).toBe('MISMATCH');
});

it('ignores an older file and reports an unreadable selection', async () => {
  const sequence = { current: 0 };
  const seen: string[] = [];
  const load = (text: () => Promise<string>) =>
    readLatest(
      { text },
      sequence,
      (s) => seen.push(s),
      () => seen.push('error'),
    );
  await Promise.all([load(async () => 'old'), load(async () => 'new')]);
  await load(() => Promise.reject(new Error('unreadable')));
  expect(seen).toEqual(['new', 'error']);
});

// The Node suite has no DOM renderer. Run the studios and their real read/tracking
// hooks, keeping state and effect dependencies across explicit renders.
const web = createRequire(new URL('../../apps/web/package.json', import.meta.url));
const slots: unknown[] = [];
let cursor = 0;
function state(initial: unknown) {
  const i = cursor++;
  if (!(i in slots)) slots[i] = typeof initial === 'function' ? initial() : initial;
  return [slots[i], (v: unknown) => (slots[i] = typeof v === 'function' ? v(slots[i]) : v)];
}
function effect(run: () => void | (() => void), deps: unknown[]) {
  const i = cursor++;
  const old = slots[i] as { deps: unknown[]; cleanup?: () => void } | undefined;
  if (old && deps.every((d, j) => Object.is(d, old.deps[j]))) return;
  old?.cleanup?.();
  slots[i] = { deps, cleanup: run() };
}
vi.doMock(web.resolve('react'), () => ({
  ...web('react'),
  useState: state,
  useRef: (current: unknown) => state({ current })[0],
  useEffect: effect,
  useLayoutEffect: effect,
  useMemo: (compute: () => unknown) => compute(),
  useCallback: (fn: unknown) => fn,
  useEffectEvent: (fn: unknown) => fn,
}));

const layout = { name: 'Test', keys: [{ slot: 0, label: 'A' }] };
const unsaved = new Map<string, number>();
const notify = vi.fn();
let driver: object;
const keyboard = {
  read: (_label: string, load: (host: object) => unknown) => Promise.resolve(load(driver)),
  setUnsaved: (owner: string, n: number) => unsaved.set(owner, n),
  gate: () => ({ decision: { kind: 'allowed' } }),
  apply: <T>(_feature: string, tx: Transaction<T>, before: T, next: T) =>
    runTransaction(tx, before, next),
  notify,
};
const caps = {
  macros: {},
  actuation: { read: 'device' },
  rapidTrigger: { read: 'device' },
  fnLayer: { read: 'device' },
  factoryDefaults: {},
  encoder: { status: 'UNKNOWN' },
  tft: { status: 'UNKNOWN' },
};
vi.doMock('../../apps/web/src/state/keyboard.tsx', () => ({
  useKeyboard: () => ({
    ...keyboard,
    device: { driver, caps, info: { profileId: 'sparklink', model: 'RK' } },
  }),
}));
vi.doMock('../../apps/web/src/state/useNamedLayout.ts', () => ({ useNamedLayout: () => layout }));
vi.doMock('../../apps/web/src/i18n/i18n.tsx', () => ({ useT: () => (key: string) => key }));
vi.doMock('../../apps/web/src/app/CommandPalette.tsx', () => ({ KEYCODE_EVENT: 'pick' }));

interface ElementProps {
  role?: string;
  children?: unknown;
  actions?: unknown;
  extra?: unknown;
  value?: number | string;
  status?: string;
  count?: number;
  applyLabel?: string;
  verifies?: boolean;
  onClick(): void;
  onChange(e: { target: { value: string } }): void;
  onFile(file: { text(): Promise<string> }): void;
  onDiscard(): void;
  onApply(): void;
  shortLegend(key: { slot: number }): string;
  highlight(key: { slot: number }): boolean;
}
function* elements(node: unknown): Generator<ElementProps> {
  if (Array.isArray(node)) {
    for (const child of node) yield* elements(child);
  } else if (node && typeof node === 'object' && 'props' in node) {
    const props = node.props as ElementProps;
    yield props;
    yield* elements(props.children);
    yield* elements(props.actions);
    yield* elements(props.extra);
  }
}
const settle = () => new Promise<void>((resolve) => setImmediate(resolve));
async function mount(path: string, host: object) {
  driver = host;
  slots.length = 0;
  unsaved.clear();
  notify.mockClear();
  vi.stubGlobal('React', web('react'));
  vi.stubGlobal('addEventListener', vi.fn());
  vi.stubGlobal('removeEventListener', vi.fn());
  const { default: studio } = await import(path);
  const render = () => {
    cursor = 0;
    const props = [...elements(studio())];
    return {
      board: props.find((p) => p.shortLegend)!,
      bar: props.find((p) => p.onDiscard)!,
      control: (value: number | string) => props.find((p) => p.value === value)!,
      button: (label: string) => props.find((p) => p.children === label && p.onClick)!,
      file: props.find((p) => p.onFile)!,
      alerts: props.filter((p) => p.role === 'alert').length,
    };
  };
  render();
  await settle();
  return render;
}
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

it('reads and shows the replacement shape on the same Fn layer', async () => {
  let shape = 'ansi';
  const getKeymap = vi.fn(async (_layer: string) => ({
    provenance: 'device',
    slots: { 0: { kind: 'keyboard', usage: shape === 'ansi' ? 4 : 5, modifiers: 0 } },
  }));
  const render = await mount('../../apps/web/src/features/keymap/KeymapStudio.tsx', {
    initialLayer: 'fn',
    get keyShape() {
      return shape;
    },
    getKeyShapes: () => [{ id: 'ansi' }, { id: 'iso' }],
    setKeyShape: async (id: string) => {
      shape = id;
    },
    getKeymap,
    getLayout: () => layout,
    getKeyActionKinds: () => ['keyboard'],
    getLayerIds: () => ['fn'],
  });
  expect(render().board.shortLegend({ slot: 0 })).toBe('A');
  render()
    .control('ansi')
    .onChange({ target: { value: 'iso' } });
  await settle();
  render();
  await settle();
  expect(getKeymap.mock.calls).toEqual([['fn'], ['fn']]);
  expect(render().board.shortLegend({ slot: 0 })).toBe('B');
});

function travel(initial = db) {
  let live = initial;
  const keys = [{ actuationPoint: 80, rtDown: 0, rtUp: 0, continuous: false }];
  return mount('../../apps/web/src/features/actuation/ActuationStudio.tsx', {
    protocolId: 'sparklink',
    getActuations: async () => keys.slice(),
    setActuations: async (changes: object) => void Object.assign(keys, changes),
    getGlobalDb: async () => live,
    setGlobalDb: async (next: typeof db) => {
      live = next;
    },
  });
}

it('round-trips SparkLink deadzones below the slider minimum and rejects invalid files', async () => {
  const render = await travel({ ...db, pressDeadMm: 0, releaseDeadMm: 0.025 });
  let blob!: Blob;
  vi.spyOn(URL, 'createObjectURL').mockImplementation((data) => {
    blob = data as Blob;
    return 'blob:test';
  });
  vi.stubGlobal('document', { createElement: () => ({ click: vi.fn() }) });
  render().button('act.export').onClick();
  const file = JSON.parse(await blob.text());
  expect(file.globalDeadzone).toMatchObject({ pressDeadMm: 0, releaseDeadMm: 0.025 });
  render()
    .control(0)
    .onChange({ target: { value: '30' } });
  render().file.onFile(blob);
  await settle();
  expect(notify).toHaveBeenLastCalledWith(expect.objectContaining({ kind: 'ok' }));
  expect(render().bar.count).toBe(0);
  for (const invalid of [{ pressDeadMm: -0.001 }, { releaseDeadMm: 1.001 }]) {
    const globalDeadzone = { ...file.globalDeadzone, ...invalid };
    render().file.onFile({ text: async () => JSON.stringify({ ...file, globalDeadzone }) });
    await settle();
    expect(notify).toHaveBeenLastCalledWith(expect.objectContaining({ kind: 'error' }));
    expect(render().bar.count).toBe(0);
  }
});

it('keeps navigation and the change bar in sync through verification and discard', async () => {
  const render = await travel();
  const check = (status: string, count: number) => {
    expect(render().bar).toMatchObject({ status, count });
    expect([...unsaved.values()].reduce((sum, n) => sum + n, 0)).toBe(count);
  };
  check('clean', 0);
  render()
    .control(10)
    .onChange({ target: { value: '30' } });
  check('modified', 1);
  render().bar.onApply();
  await settle();
  check('verified', 0);
  render()
    .control(30)
    .onChange({ target: { value: '40' } });
  render().bar.onDiscard();
  check('reverted', 0);
  render().button('act.all').onClick();
  render().button('act.preset.typing').onClick();
  render()
    .control(30)
    .onChange({ target: { value: '50' } });
  check('modified', 2);
  expect(render().board.highlight({ slot: 0 })).toBe(true);
  render().bar.onApply();
  await settle();
  await settle();
  check('verified', 0);
  expect(render().board.highlight({ slot: 0 })).toBe(false);
  render().button('act.preset.fps').onClick();
  render()
    .control(20)
    .onChange({ target: { value: '60' } });
  check('modified', 2);
  render().bar.onDiscard();
  check('reverted', 0);
  expect(render().board.highlight({ slot: 0 })).toBe(false);
  expect(render().control(20)).toBeDefined();
  expect(render().control(50)).toBeDefined();
});

const actuationPath = '../../apps/web/src/features/actuation/ActuationStudio.tsx';
const point = { actuationPoint: 102, rtDown: 0, rtUp: 0, continuous: false };
function settings(actuations: (typeof point)[], globalDeadzone = db) {
  const identity = profileTarget({ profileId: 'sparklink', model: 'RK' });
  return { text: async () => JSON.stringify({ ...identity, actuations, globalDeadzone }) };
}

it('round-trips Wuque deadzones in thousandths of a millimetre', async () => {
  const render = await mount(actuationPath, {
    protocolId: 'wuque',
    travelMm: { full: 4, min: 0.02, max: 4, step: 0.02, rtMax: 4 },
    getActuations: async () => [point],
    getGlobalDb: async () => ({ ...db, pressDeadMm: 0, releaseDeadMm: 0.025 }),
    setGlobalDb: vi.fn(),
  });
  let blob!: Blob;
  vi.spyOn(URL, 'createObjectURL').mockImplementation((data) => {
    blob = data as Blob;
    return 'blob:test';
  });
  vi.stubGlobal('document', { createElement: () => ({ click: vi.fn() }) });
  render().button('act.export').onClick();
  expect(JSON.parse(await blob.text()).globalDeadzone).toMatchObject({
    pressDeadMm: 0,
    releaseDeadMm: 0.025,
  });
  render()
    .control(0)
    .onChange({ target: { value: '30' } });
  render().file.onFile(blob);
  await settle();
  expect(notify).toHaveBeenLastCalledWith(expect.objectContaining({ kind: 'ok' }));
  expect(render().bar.count).toBe(0);
});

it('sends only unlocked physical SparkLink slots after importing different travel', async () => {
  const original = layout.keys;
  layout.keys = [4, 7, 201].map((slot) => ({ slot, label: String(slot) }));
  try {
    const live = Array.from({ length: 256 }, (_, i) =>
      i === 7 ? { ...point, locked: true } : point,
    );
    const setActuations = vi.fn(async (changes: Record<number, typeof point>) => {
      Object.assign(live, changes);
    });
    const render = await mount(actuationPath, {
      protocolId: 'sparklink',
      getActuations: async () => live.slice(),
      setActuations,
      getGlobalDb: async () => db,
      setGlobalDb: vi.fn(),
    });
    const imported = { ...point, actuationPoint: 140 };
    render().file.onFile(
      settings(
        live.map(() => imported),
        { ...db, globalTouchTravelMm: 2 },
      ),
    );
    await settle();
    expect(render().bar.count).toBe(2);
    render().bar.onApply();
    await settle();
    expect(setActuations.mock.calls).toEqual([[{ 4: imported, 201: imported }]]);
    expect(render().bar.count).toBe(0);
  } finally {
    layout.keys = original;
  }
});

it('does not call a Rapid Trigger setting checked when the keyboard cannot report it', async () => {
  caps.rapidTrigger.read = 'mirror';
  try {
    const live = [{ ...point }];
    const getActuations = vi.fn(async () => live.slice());
    const render = await mount(actuationPath, {
      protocolId: 'razer-chroma',
      travelMm: { full: 4, min: 0.1, max: 4, step: 0.1, rtMax: 1 },
      getActuations,
      setActuations: async (changes: Record<number, typeof point>) => {
        Object.assign(live, changes);
      },
    });
    const edit = (own: number | string, value: string) =>
      render().control(own).onChange({ target: { value } });
    render().button('act.all').onClick();
    // The depth can be read back, so that change is checked.
    edit(16, '20');
    expect(render().bar).toMatchObject({ status: 'modified', verifies: true });
    render().bar.onApply();
    await settle();
    expect(render().bar.status).toBe('verified');
    expect(getActuations).toHaveBeenCalledTimes(2);
    render().button('act.preset.balanced').onClick();
    expect(render().bar).toMatchObject({ status: 'modified', verifies: false });
    render().bar.onApply();
    await settle();
    expect(render().bar).toMatchObject({ status: 'saved-unverified', count: 0 });
    expect(live[0]!.rtDown).toBeGreaterThan(0);
    expect(getActuations).toHaveBeenCalledTimes(2);
  } finally {
    caps.rapidTrigger.read = 'device';
  }
});

it.each(['pending', 'failed'])(
  'rejects the whole import when the deadzone read is %s',
  async (status) => {
    let finish!: (value: typeof db) => void;
    const render = await mount(actuationPath, {
      protocolId: 'sparklink',
      getActuations: async () => [point],
      getGlobalDb: () =>
        new Promise<typeof db>((resolve, reject) => {
          finish = resolve;
          if (status === 'failed') reject(new Error('Read failed'));
        }),
      setGlobalDb: vi.fn(),
    });
    const file = settings([{ ...point, actuationPoint: 140 }], { ...db, pressDeadMm: 0.4 });
    render().file.onFile(file);
    await settle();
    expect(notify).toHaveBeenLastCalledWith({
      kind: 'error',
      title: status === 'failed' ? 'act.dead.failed' : 'act.dead.pending',
    });
    expect(notify).not.toHaveBeenCalledWith(expect.objectContaining({ kind: 'ok' }));
    expect(render().bar.count).toBe(0);
    if (status === 'pending') {
      finish(db);
      await settle();
      expect(render().bar.count).toBe(0);
      render().file.onFile(file);
      await settle();
      expect(render().bar.count).toBe(2);
      expect(render().control(40)).toBeDefined();
    }
  },
);

it.each([
  ['a failed read', {}, 1],
  ['no deadzone setting', { deadZoneRangeMm: undefined }, 0],
])('says so only for %s', async (_name, own, alerts) => {
  const getGlobalDb = vi.fn(() => Promise.reject(new Error('No answer')));
  const render = await mount(actuationPath, {
    protocolId: 'sonix-aa55',
    getActuations: async () => [point],
    getGlobalDb,
    ...own,
  });
  expect(render().alerts).toBe(alerts);
  expect(getGlobalDb).toHaveBeenCalledTimes(alerts);
});
