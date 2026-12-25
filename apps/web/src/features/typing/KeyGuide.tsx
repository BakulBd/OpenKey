import { useMemo } from 'react';
import type { PhysicalKey } from '@openkey/core';
import { KeyboardView } from '../../components/KeyboardView.js';
import { useT } from '../../i18n/i18n.js';
import { useKeyboard } from '../../state/keyboard.js';
import { codeOf, printed, typingBoard } from './board.js';
import { Hands } from './Hands.js';
import { fingerOf, shiftFor, typingLayout } from './keys.js';
import type { LayoutId } from './keys.js';
import { fingerTint } from './tint.js';

export function useTypingBoard(layout: LayoutId) {
  const { device } = useKeyboard();
  const own = device?.driver.getLayout();
  return useMemo(() => typingBoard(own, typingLayout(layout)), [own, layout]);
}

/** The next key on the board, the finger for it on the hands above it, and both in words. */
export function Guide({
  next,
  layout,
  colour,
  learned,
  idle,
}: {
  next: string | undefined;
  layout: LayoutId;
  colour: boolean;
  /** Keys that carry their finger's colour: what the course has covered so far. */
  learned: ReadonlySet<string>;
  /** Nobody is typing: key and finger tap together to show the movement. */
  idle: boolean;
}) {
  const t = useT();
  const board = useTypingBoard(layout);
  const key = next === undefined ? undefined : typingLayout(layout).keyFor.get(next);
  const shift = key?.shift ? shiftFor(key.code) : undefined;
  const codes = [key?.code, shift].filter((c) => c !== undefined);
  const fingers = new Map(codes.flatMap((c) => (fingerOf(c) ? [[fingerOf(c)!, c] as const] : [])));
  const name = (code: string, char: string) =>
    code === 'Space' ? t('typing.space') : printed(char);
  const tint = (k: PhysicalKey) => {
    const code = codeOf(k);
    const finger = code && learned.has(code) ? fingerOf(code) : undefined;
    return colour && finger ? fingerTint(finger) : undefined;
  };
  return (
    <div className="type-guide" data-idle={idle || undefined}>
      <p className="type-finger">
        {key && next !== undefined && (
          <>
            {shift && (
              <>
                <kbd>Shift</kbd> {t(`typing.finger.${fingerOf(shift)!}`)} <span>+</span>{' '}
              </>
            )}
            <kbd>{name(key.code, typingLayout(layout).plain.get(key.code) ?? next)}</kbd>{' '}
            {key.code === 'Space'
              ? t('typing.finger.thumb')
              : t(`typing.finger.${fingerOf(key.code)!}`)}
          </>
        )}
      </p>
      <div className="type-stage">
        <KeyboardView
          layout={board}
          label={t('typing.board')}
          fill={tint}
          pressed={(k) => codes.includes(codeOf(k) ?? '')}
        />
        <Hands board={board} active={fingers} colour={colour} idle={idle} />
      </div>
    </div>
  );
}
