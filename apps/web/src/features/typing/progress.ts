import { useEffect, useRef, useState } from 'react';
import { deleteRecord, listRecords, saveRecord } from '../../state/db.js';
import type { KeyStats } from './engine.js';

export interface TestResult {
  at: string;
  wpm: number;
  accuracy: number;
  seconds: number;
  source: string;
  /** The connected keyboard, when OpenKey knows it. */
  keyboard?: string;
}
export interface TypingData {
  /** Best result per lesson number. */
  lessons: Record<string, { accuracy: number; wpm: number }>;
  keys: KeyStats;
  results: TestResult[];
}

const ID = 'typing';
const MAX_RESULTS = 500;
export const EMPTY: TypingData = { lessons: {}, keys: {}, results: [] };
export const withResult = (d: TypingData, r: TestResult): TypingData => ({
  ...d,
  results: [...d.results, r].slice(-MAX_RESULTS),
});

/** Results and counts per key, kept on this computer. The texts themselves are never stored. */
export function useTypingData() {
  const [data, setData] = useState<TypingData | null>(null);
  const latest = useRef<TypingData>(EMPTY);
  useEffect(() => {
    let active = true;
    void listRecords<TypingData>('typing')
      .catch(() => [])
      .then(([r]) => {
        if (!active) return;
        latest.current = r ? { ...EMPTY, ...r.data } : EMPTY;
        setData(latest.current);
      });
    return () => {
      active = false;
    };
  }, []);
  const show = (d: TypingData) => {
    latest.current = d;
    setData(d);
  };
  return {
    data,
    change(f: (d: TypingData) => TypingData): Promise<unknown> {
      show(f(latest.current));
      return saveRecord({ id: ID, kind: 'typing', name: 'Typing', data: latest.current });
    },
    clear(): Promise<unknown> {
      show(EMPTY);
      return deleteRecord(ID);
    },
  };
}
