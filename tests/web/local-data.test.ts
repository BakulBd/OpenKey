import { beforeEach, describe, expect, it } from 'vitest';
import {
  clearAll,
  exportAll,
  IdbStateStore,
  importAll,
  inspectLocalData,
  listRecords,
  saveRecord,
} from '../../apps/web/src/state/db.js';

describe('local data import', () => {
  beforeEach(clearAll);
  const store = new IdbStateStore();
  const note = {
    id: 'a',
    kind: 'research-note' as const,
    name: 'Note',
    data: { text: 'Hello' },
    createdAt: '2025-01-01T00:00:00.000Z',
    updatedAt: '2025-01-02T00:00:00.000Z',
  };
  it('preserves timestamps, merges records and exports an independent snapshot', async () => {
    await store.set('a/key', { x: 42 });
    await saveRecord({ ...note, id: 'keep' });
    const data = { ...(await exportAll()), records: [structuredClone(note)] };
    await store.delete('a/key');
    expect(await importAll(data)).toEqual({ records: 1, mirror: 1 });
    data.records[0]!.data.text = 'changed';
    expect(await store.get('a/key')).toEqual({ x: 42 });
    expect(await listRecords('research-note')).toContainEqual({ ...note, data: { text: 'Hello' } });
    expect((await exportAll()).records).toHaveLength(2);
    await clearAll();
    expect(await exportAll()).toMatchObject({ records: [], mirror: {} });
  });

  it('rejects malformed batches before replacing any existing values', async () => {
    await store.set('existing', 'original');
    const doc = { ...(await exportAll()), mirror: { existing: 'changed' }, records: [note] };
    for (const invalid of [
      { ...doc, version: 2 },
      { ...doc, mirror: [] },
      { ...doc, mirror: { constructor: 1 } },
      { ...doc, records: [note, note] },
      { ...doc, records: [note, { ...note, id: 'b', kind: 'profile' }] },
      { ...doc, records: [note, { ...note, id: 'b', updatedAt: null }] },
      {
        ...doc,
        records: [
          note,
          { ...note, id: 'b', kind: 'macro-project', data: [{ index: 1, events: [{}] }] },
        ],
      },
    ]) {
      expect(() => inspectLocalData(invalid)).toThrow();
      await expect(importAll(invalid)).rejects.toThrow();
    }
    expect(await exportAll()).toMatchObject({ records: [], mirror: { existing: 'original' } });
  });
});
