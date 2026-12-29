import { createRequire } from 'node:module';
import { afterEach, expect, it, vi } from 'vitest';
import { searcher } from '../../apps/web/src/features/compat/search.js';
import { useTypist } from '../../apps/web/src/features/typing/useTypist.js';
import type { Typist } from '../../apps/web/src/features/typing/useTypist.js';

const web = createRequire(new URL('../../apps/web/package.json', import.meta.url));
const { createElement } = web('react');
const { renderToStaticMarkup } = web('react-dom/server');

vi.mock('../../apps/web/src/state/keyboard.js', () => ({
  useKeyboard: () => ({
    conn: { status: 'DISCONNECTED' },
    support: { available: true },
    authorized: ['First', 'Second'].map((productName) => ({ key: productName, productName })),
  }),
}));
vi.mock('../../apps/web/src/i18n/i18n.js', () => ({
  useT: () => (key: string, vars?: { name?: string }) => vars?.name ?? key,
}));
afterEach(() => vi.unstubAllGlobals());

it('offers the plain Linux rule only to keyboards it lists', async () => {
  vi.stubGlobal('document', { baseURI: 'https://example.org/' });
  const file = '../../apps/web/src/features/connect/PlatformSetup.tsx';
  const { AccessHelp } = await import(file);
  const show = (vendorId: number, productId: number) =>
    renderToStaticMarkup(
      createElement(AccessHelp, { problem: { os: 'linux', device: { vendorId, productId } } }),
    );
  expect(show(0x0c45, 0x8009)).toContain('70-openkey.rules');
  const unlisted = show(0x1234, 0x5678);
  expect(unlisted).toContain('install-openkey-udev.sh --device 1234:5678');
  expect(unlisted).not.toContain('70-openkey.rules');
});

it('says which keyboard each Open button is for', async () => {
  const file = '../../apps/web/src/features/connect/CableGuide.tsx';
  const { CableSteps } = await import(file);
  const html = renderToStaticMarkup(createElement(CableSteps, { action: 'cable.connect' }));
  for (const name of ['First', 'Second']) expect(html).toContain(`aria-label="${name}"`);
});

it('finds models with 0X in their name, and USB IDs written with 0x', () => {
  expect(searcher('K10X')('Example K1')).toBe(false);
  expect(searcher('K10X')('Example K10X')).toBe(true);
  expect(searcher('0x0416:0xC345')('0416:C345')).toBe(true);
});

/** The handlers of the real typing field. The run lives in a ref, so one render is enough. */
function fieldFor(text: string, strict = false) {
  const onEnd = vi.fn();
  const onRestart = vi.fn();
  let field!: Typist['field'];
  renderToStaticMarkup(
    createElement(() => {
      field = useTypist({ text, strict, layout: 'de', onEnd, onRestart, onNext: vi.fn() }).field;
      return null;
    }),
  );
  let at = 0;
  const type = (value: string, isComposing = false) =>
    field.onInput!({
      currentTarget: { value },
      nativeEvent: { isComposing },
      timeStamp: ++at,
    } as never);
  const accuracy = () => {
    expect(onEnd).toHaveBeenCalledOnce();
    return (onEnd.mock.calls[0]![0] as { accuracy: number }).accuracy;
  };
  return { field, type, onEnd, onRestart, accuracy };
}

it('leaves Escape to the input method while it composes', () => {
  const { field, onRestart } = fieldFor('a');
  const escape = (isComposing: boolean) =>
    field.onKeyDown!({
      key: 'Escape',
      nativeEvent: { isComposing },
      preventDefault: vi.fn(),
    } as never);
  escape(true);
  expect(onRestart).not.toHaveBeenCalled();
  escape(false);
  expect(onRestart).toHaveBeenCalledOnce();
});

it('counts a character once, however its accent was typed', () => {
  const { type, accuracy } = fieldFor('o\u0308 কো𠮷a');
  type('ö');
  type('ö ক\u09c7\u09be');
  type('ö কো𠮶');
  type('ö কো');
  type('ö কো𠮷a');
  expect(accuracy()).toBeCloseTo(6 / 7);
});

it.each(['', 'ল'])('waits for the second half of a Bangla vowel sign before “%s”', (rest) => {
  const { type, onEnd, accuracy } = fieldFor('কো' + rest);
  type('ক');
  type('ক\u09c7');
  expect(onEnd).not.toHaveBeenCalled();
  type('ক\u09c7\u09be');
  if (rest) type('ক\u09c7\u09be' + rest);
  expect(accuracy()).toBe(1);
});

it.each([true, false])('a finished wrong letter stays a mistake (lesson: %s)', (strict) => {
  const { type, accuracy } = fieldFor('ö', strict);
  type('o');
  if (!strict) return expect(accuracy()).toBe(0);
  type('');
  type('ö');
  expect(accuracy()).toBe(0.5);
});

it('shows plain letters at once while a phone composes, and waits for dead keys', () => {
  const word = fieldFor('cat');
  word.type('c', true);
  word.type('cx', true);
  word.type('c', true);
  word.type('cat', true);
  expect(word.accuracy()).toBeCloseTo(3 / 4);

  const accent = fieldFor('é');
  accent.type('´', true);
  accent.type('é', true);
  expect(accent.accuracy()).toBe(1);
});
