import { validateBackup, validMacros } from '@openkey/core';
import type { StateStore } from '@openkey/core';

/**
 * Local-first storage in IndexedDB. Two stores:
 * - `mirror`: values written to write-only firmware (StateStore for drivers).
 * - `records`: user data — profiles, backups, macro/RGB/TFT projects, research traces, typing results.
 * Nothing is uploaded anywhere. When IndexedDB is unavailable (private mode, blocked site data) an
 * in-memory map keeps the app working for the session.
 */
const DB_NAME = 'openkey';
const DB_VERSION = 1;
const MIRROR = 'mirror';
const RECORDS = 'records';

const RECORD_KINDS = [
  'profile',
  'backup',
  'macro-project',
  'rgb-project',
  'tft-project',
  'trace',
  'definition',
  'research-note',
  'typing',
] as const;
export type RecordKind = (typeof RECORD_KINDS)[number];

export interface StoredRecord<T = unknown> {
  id: string;
  kind: RecordKind;
  name: string;
  createdAt: string;
  updatedAt: string;
  data: T;
}

let dbPromise: Promise<IDBDatabase | null> | null = null;
const memory = { [MIRROR]: new Map<string, unknown>(), [RECORDS]: new Map<string, unknown>() };

function openDb(): Promise<IDBDatabase | null> {
  dbPromise ??= new Promise((resolve) => {
    try {
      if (typeof indexedDB === 'undefined') return resolve(null);
      const req = indexedDB.open(DB_NAME, DB_VERSION);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(MIRROR)) db.createObjectStore(MIRROR);
        if (!db.objectStoreNames.contains(RECORDS)) {
          const s = db.createObjectStore(RECORDS, { keyPath: 'id' });
          s.createIndex('kind', 'kind');
        }
      };
      let blocked = false;
      req.onsuccess = () => {
        const db = req.result;
        if (blocked) return db.close();
        db.onversionchange = () => {
          db.close();
          dbPromise = null;
        };
        resolve(db);
      };
      req.onerror = () => resolve(null);
      req.onblocked = () => {
        blocked = true;
        resolve(null);
      };
    } catch {
      resolve(null);
    }
  });
  return dbPromise;
}

export async function persistentStorageAvailable() {
  return (await openDb()) !== null;
}

function committed(tx: IDBTransaction): Promise<void> {
  return new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onabort = () => reject(tx.error ?? new Error('Storage transaction aborted'));
  });
}

function wrap<T>(req: IDBRequest<T>): Promise<T> {
  const tx = req.transaction;
  if (tx?.mode === 'readwrite') return committed(tx).then(() => req.result);
  return new Promise((resolve, reject) => {
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function store(
  name: typeof MIRROR | typeof RECORDS,
  mode: IDBTransactionMode,
): Promise<IDBObjectStore | null> {
  const db = await openDb();
  return db ? db.transaction(name, mode).objectStore(name) : null;
}

/** Driver StateStore backed by IndexedDB; migrates OpenAK820 localStorage mirrors on first use. */
export class IdbStateStore implements StateStore {
  private migrated: Promise<void> | null = null;

  private migrate(): Promise<void> {
    this.migrated ??= (async () => {
      try {
        const ls = globalThis.localStorage;
        if (!ls) return;
        for (let i = ls.length - 1; i >= 0; i--) {
          const k = ls.key(i);
          if (!k?.startsWith('openak820/')) continue;
          const key = k.slice('openak820/'.length);
          if ((await this.rawGet(key)) === undefined)
            await this.set(key, JSON.parse(ls.getItem(k) ?? 'null'));
        }
      } catch {
        /* nothing to migrate */
      }
    })();
    return this.migrated;
  }

  private async rawGet<T>(key: string): Promise<T | undefined> {
    const s = await store(MIRROR, 'readonly');
    if (!s) return structuredClone(memory[MIRROR].get(key)) as T | undefined;
    return (await wrap(s.get(key))) as T | undefined;
  }

  async get<T>(key: string): Promise<T | undefined> {
    await this.migrate();
    return this.rawGet<T>(key);
  }
  async set<T>(key: string, value: T): Promise<void> {
    const s = await store(MIRROR, 'readwrite');
    if (!s) return void memory[MIRROR].set(key, structuredClone(value));
    await wrap(s.put(value, key));
  }
  async delete(key: string): Promise<void> {
    const s = await store(MIRROR, 'readwrite');
    if (!s) return void memory[MIRROR].delete(key);
    await wrap(s.delete(key));
  }
  async keys(prefix = ''): Promise<string[]> {
    await this.migrate();
    const s = await store(MIRROR, 'readonly');
    const all = s ? ((await wrap(s.getAllKeys())) as string[]) : [...memory[MIRROR].keys()];
    return all.filter((k) => k.startsWith(prefix));
  }
}

export async function listRecords<T>(kind: RecordKind): Promise<StoredRecord<T>[]> {
  const s = await store(RECORDS, 'readonly');
  const all = s
    ? ((await wrap(s.index('kind').getAll(kind))) as StoredRecord<T>[])
    : ([...memory[RECORDS].values()] as StoredRecord<T>[])
        .filter((r) => r.kind === kind)
        .map((r) => structuredClone(r));
  return all.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
}

export async function saveRecord<T>(
  r: Omit<StoredRecord<T>, 'createdAt' | 'updatedAt'> & { createdAt?: string },
): Promise<StoredRecord<T>> {
  const now = new Date().toISOString();
  const full: StoredRecord<T> = { ...r, createdAt: r.createdAt ?? now, updatedAt: now };
  const s = await store(RECORDS, 'readwrite');
  if (!s) memory[RECORDS].set(full.id, structuredClone(full));
  else await wrap(s.put(full));
  return full;
}

export async function deleteRecord(id: string): Promise<void> {
  const s = await store(RECORDS, 'readwrite');
  if (!s) return void memory[RECORDS].delete(id);
  await wrap(s.delete(id));
}

export function newId(): string {
  return typeof crypto !== 'undefined' && 'randomUUID' in crypto
    ? crypto.randomUUID()
    : `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`;
}

export const LOCAL_EXPORT_FORMAT = 'openkey-local-data';

function object(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

function validData(kind: RecordKind, data: unknown): boolean {
  switch (kind) {
    case 'backup':
      return validateBackup(data).ok;
    case 'profile':
      return (
        object(data) &&
        typeof data.model === 'string' &&
        typeof data.profileId === 'string' &&
        typeof data.template === 'string' &&
        validateBackup(data.backup).ok
      );
    case 'macro-project':
      return validMacros(data);
    case 'trace':
      return Array.isArray(data) && data.every(object);
    case 'research-note':
      return object(data) && typeof data.text === 'string';
    case 'tft-project':
      return (
        object(data) &&
        Array.isArray(data.frames) &&
        data.frames.every(
          (f) =>
            object(f) &&
            Number.isFinite(f.delayMs) &&
            Array.isArray(f.pixels) &&
            f.pixels.every(Number.isFinite),
        )
      );
    case 'typing':
      return (
        object(data) &&
        object(data.lessons) &&
        object(data.keys) &&
        [...Object.values(data.lessons), ...Object.values(data.keys)].every(
          (v) => object(v) && Object.values(v).every(Number.isFinite),
        ) &&
        Array.isArray(data.results) &&
        data.results.every(
          (r) =>
            object(r) &&
            timestamp(r.at) &&
            [r.wpm, r.accuracy, r.seconds].every(Number.isFinite) &&
            typeof r.source === 'string',
        )
      );
    default:
      return object(data);
  }
}

function validKey(k: unknown): k is string {
  return (
    typeof k === 'string' &&
    k.trim().length > 0 &&
    !['__proto__', 'constructor', 'prototype'].includes(k)
  );
}

function timestamp(v: unknown) {
  return typeof v === 'string' && Number.isFinite(Date.parse(v));
}

/** Validate the entire document before showing the confirmation or opening a write transaction. */
export function inspectLocalData(doc: unknown) {
  if (
    !object(doc) ||
    doc.format !== LOCAL_EXPORT_FORMAT ||
    doc.version !== 1 ||
    !object(doc.mirror) ||
    !Array.isArray(doc.records)
  )
    throw new Error('Expected an OpenKey local-data export (version 1).');
  const mirror = Object.entries(doc.mirror);
  if (mirror.some(([k]) => !validKey(k))) throw new Error('Invalid settings key.');
  const ids = new Set<string>();
  const records = doc.records.map((r: unknown, i): StoredRecord => {
    if (
      !object(r) ||
      !validKey(r.id) ||
      ids.has(r.id) ||
      !RECORD_KINDS.includes(r.kind as RecordKind) ||
      typeof r.name !== 'string' ||
      !timestamp(r.createdAt) ||
      !timestamp(r.updatedAt) ||
      !validData(r.kind as RecordKind, r.data)
    )
      throw new Error(`Invalid or duplicate record at position ${i + 1}.`);
    ids.add(r.id);
    return r as unknown as StoredRecord;
  });
  return { mirror, records };
}

/** Read both stores at one point in time, even if another tab is making changes. */
export async function exportAll() {
  const db = await openDb();
  const tx = db?.transaction([MIRROR, RECORDS], 'readonly');
  const m = tx?.objectStore(MIRROR);
  const [keys, values, records] =
    tx && m
      ? await Promise.all([
          wrap(m.getAllKeys()),
          wrap(m.getAll()),
          wrap(tx.objectStore(RECORDS).getAll()),
        ])
      : structuredClone([
          [...memory[MIRROR].keys()],
          [...memory[MIRROR].values()],
          [...memory[RECORDS].values()],
        ] as const);
  return {
    format: LOCAL_EXPORT_FORMAT,
    version: 1,
    exportedAt: new Date().toISOString(),
    mirror: Object.fromEntries(keys.map((k, i) => [String(k), values[i]])),
    records: records as StoredRecord[],
  };
}

async function changeAll(batch: ReturnType<typeof inspectLocalData> | null) {
  const db = await openDb();
  if (!db) {
    if (!batch) {
      memory[MIRROR].clear();
      memory[RECORDS].clear();
      return;
    }
    const { mirror, records } = structuredClone(batch);
    for (const [k, v] of mirror) memory[MIRROR].set(k, v);
    for (const r of records) memory[RECORDS].set(r.id, r);
    return;
  }
  const tx = db.transaction([MIRROR, RECORDS], 'readwrite');
  const m = tx.objectStore(MIRROR);
  const r = tx.objectStore(RECORDS);
  try {
    if (batch) {
      for (const [key, value] of batch.mirror) m.put(value, key);
      for (const record of batch.records) r.put(record);
    } else {
      m.clear();
      r.clear();
    }
  } catch (err) {
    // Synchronous errors (e.g. an uncloneable value) must also roll back earlier requests.
    tx.abort();
    throw err;
  }
  await committed(tx);
}

export async function importAll(doc: unknown) {
  const batch = inspectLocalData(doc);
  await changeAll(batch);
  return { mirror: batch.mirror.length, records: batch.records.length };
}

export async function clearAll(): Promise<void> {
  await changeAll(null);
  try {
    const ls = globalThis.localStorage;
    for (let i = (ls?.length ?? 0) - 1; i >= 0; i--) {
      const k = ls!.key(i);
      if (k?.startsWith('openak820/')) ls!.removeItem(k);
    }
  } catch {
    /* ignore */
  }
}
