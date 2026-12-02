// IndexedDB 持久化：工程（Level）、试玩运行态（GameState）与编组台档案（YardDocRecord）。
// 纯浏览器 API 封装；Node 测试中通过 fake-indexeddb/auto 提供全局 indexedDB。
import { GameState, Level } from '../engine/types';
import { YardDocRecord } from '../yard/types';

const DB_NAME = 'rail-yard-shunting-studio';
const DB_VERSION = 2;
const STORE_PROJECTS = 'projects'; // keyPath: id  -> ProjectRecord
const STORE_SESSIONS = 'sessions'; // keyPath: levelId -> SessionRecord
const STORE_META = 'meta'; // keyPath: key
const STORE_YARD = 'yardDocs'; // keyPath: id -> YardDocRecord（编组输入 / 计划分别另存）

export interface ProjectRecord {
  id: string;
  name: string;
  updatedAt: number;
  doc: Level;
}

export interface SessionRecord {
  levelId: string;
  updatedAt: number;
  state: GameState;
}

export interface MetaRecord {
  key: string;
  value: unknown;
}

let dbPromise: Promise<IDBDatabase> | null = null;

export function openDB(): Promise<IDBDatabase> {
  if (dbPromise) return dbPromise;
  dbPromise = new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('当前环境没有 indexedDB（浏览器或 fake-indexeddb 才可使用）'));
      return;
    }
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_PROJECTS)) {
        db.createObjectStore(STORE_PROJECTS, { keyPath: 'id' });
      }
      if (!db.objectStoreNames.contains(STORE_SESSIONS)) {
        db.createObjectStore(STORE_SESSIONS, { keyPath: 'levelId' });
      }
      if (!db.objectStoreNames.contains(STORE_META)) {
        db.createObjectStore(STORE_META, { keyPath: 'key' });
      }
      // v2：独立编组台档案（输入与计划可分别保存）
      if (!db.objectStoreNames.contains(STORE_YARD)) {
        db.createObjectStore(STORE_YARD, { keyPath: 'id' });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error ?? new Error('IndexedDB 打开失败'));
  });
  return dbPromise;
}

function tx<T>(store: string, mode: IDBTransactionMode, run: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  return openDB().then(
    (db) =>
      new Promise<T>((resolve, reject) => {
        const t = db.transaction(store, mode);
        const s = t.objectStore(store);
        const req = run(s);
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => reject(req.error ?? new Error('IndexedDB 请求失败'));
        t.onabort = () => reject(t.error ?? new Error('IndexedDB 事务中止'));
      }),
  );
}

export async function saveProject(doc: Level): Promise<void> {
  const rec: ProjectRecord = { id: doc.id, name: doc.name, updatedAt: doc.updatedAt, doc };
  await tx(STORE_PROJECTS, 'readwrite', (s) => s.put(rec));
}

export async function loadProject(id: string): Promise<Level | undefined> {
  const rec = await tx<ProjectRecord | undefined>(STORE_PROJECTS, 'readonly', (s) => s.get(id));
  return rec?.doc;
}

export async function listProjects(): Promise<Level[]> {
  const recs = await tx<ProjectRecord[]>(STORE_PROJECTS, 'readonly', (s) => s.getAll() as IDBRequest<ProjectRecord[]>);
  return (recs ?? [])
    .filter((r) => !r.id.startsWith('scn-'))
    .sort((a, b) => b.updatedAt - a.updatedAt)
    .map((r) => r.doc);
}

export async function deleteProject(id: string): Promise<void> {
  await tx(STORE_PROJECTS, 'readwrite', (s) => s.delete(id));
}

export async function saveSession(state: GameState): Promise<void> {
  const rec: SessionRecord = { levelId: state.levelId, updatedAt: Date.now(), state };
  await tx(STORE_SESSIONS, 'readwrite', (s) => s.put(rec));
}

export async function loadSession(levelId: string): Promise<GameState | undefined> {
  const rec = await tx<SessionRecord | undefined>(STORE_SESSIONS, 'readonly', (s) => s.get(levelId));
  return rec?.state;
}

export async function deleteSession(levelId: string): Promise<void> {
  await tx(STORE_SESSIONS, 'readwrite', (s) => s.delete(levelId));
}

export async function setMeta(key: string, value: unknown): Promise<void> {
  await tx(STORE_META, 'readwrite', (s) => s.put({ key, value } as MetaRecord));
}

export async function getMeta<T>(key: string): Promise<T | undefined> {
  const rec = await tx<MetaRecord | undefined>(STORE_META, 'readonly', (s) => s.get(key));
  return rec?.value as T | undefined;
}

/** 仅供自检场景清理专用记录 */
export async function purgeScenarioRecords(): Promise<void> {
  await Promise.all([
    deleteProject('scn-cross-switch-level').catch(() => undefined),
    deleteSession('scn-cross-switch-level').catch(() => undefined),
  ]);
}

// ---------------- 编组台档案（输入 / 计划） ----------------

export async function saveYardDoc(rec: YardDocRecord): Promise<void> {
  await tx(STORE_YARD, 'readwrite', (s) => s.put(rec));
}

export async function listYardDocs(): Promise<YardDocRecord[]> {
  const recs = await tx<YardDocRecord[]>(STORE_YARD, 'readonly', (s) =>
    s.getAll() as IDBRequest<YardDocRecord[]>,
  );
  return (recs ?? []).sort((a, b) => b.updatedAt - a.updatedAt);
}

export async function loadYardDoc(id: string): Promise<YardDocRecord | undefined> {
  return tx<YardDocRecord | undefined>(STORE_YARD, 'readonly', (s) => s.get(id));
}

export async function deleteYardDoc(id: string): Promise<void> {
  await tx(STORE_YARD, 'readwrite', (s) => s.delete(id));
}

/** 编组自检清理专用档案 */
export async function purgeYardCheckDocs(): Promise<void> {
  const docs = await listYardDocs().catch(() => []);
  await Promise.all(docs.filter((d) => d.id.startsWith('yard-check-')).map((d) => deleteYardDoc(d.id).catch(() => undefined)));
}
