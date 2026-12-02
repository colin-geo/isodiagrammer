/**
 * Icon packs uploaded in the browser (zip or folder), kept in IndexedDB so they survive
 * reloads and are readable from the compile worker. Diagrams refer to them as
 * `local:<name>` under icons.packs, which only resolves in this browser.
 *
 * Two stores: small metadata (listed often, and checked by the worker before every compile)
 * and the file bytes (read only when a pack is opened).
 */
import type { IconPackInfo } from "@tinyscape/core";

export interface LocalPackMeta {
  name: string;
  info: IconPackInfo;
  count: number;
  /** changes whenever the pack is replaced, so cached copies can be dropped */
  updated: number;
}

// The pre-rename name, kept so packs uploaded before the rename to Tinyscape stay available.
const DB = "isodiagrammer";
const META = "packMeta";
const FILES = "packFiles";

function open(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB, 1);
    req.onupgradeneeded = () => {
      req.result.createObjectStore(META, { keyPath: "name" });
      req.result.createObjectStore(FILES);
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function tx<T>(
  stores: string[],
  mode: IDBTransactionMode,
  fn: (t: IDBTransaction) => IDBRequest<T> | undefined,
): Promise<T | undefined> {
  const db = await open();
  try {
    return await new Promise<T | undefined>((resolve, reject) => {
      const t = db.transaction(stores, mode);
      const req = fn(t);
      t.oncomplete = () => resolve(req?.result);
      t.onerror = () => reject(t.error);
      t.onabort = () => reject(t.error ?? new Error("storage transaction aborted"));
    });
  } finally {
    db.close();
  }
}

export async function listLocalPacks(): Promise<LocalPackMeta[]> {
  const all = (await tx([META], "readonly", (t) => t.objectStore(META).getAll())) ?? [];
  return (all as LocalPackMeta[]).sort((a, b) => a.name.localeCompare(b.name));
}

export async function getLocalPackMeta(name: string): Promise<LocalPackMeta | undefined> {
  return (await tx([META], "readonly", (t) => t.objectStore(META).get(name))) as
    | LocalPackMeta
    | undefined;
}

export async function getLocalPackFiles(
  name: string,
): Promise<Map<string, Uint8Array> | undefined> {
  return (await tx([FILES], "readonly", (t) => t.objectStore(FILES).get(name))) as
    | Map<string, Uint8Array>
    | undefined;
}

export async function saveLocalPack(
  name: string,
  info: IconPackInfo,
  files: Map<string, Uint8Array>,
  count: number,
): Promise<void> {
  const meta: LocalPackMeta = { name, info, count, updated: Date.now() };
  await tx([META, FILES], "readwrite", (t) => {
    t.objectStore(FILES).put(files, name);
    return t.objectStore(META).put(meta);
  });
}

export async function deleteLocalPack(name: string): Promise<void> {
  await tx([META, FILES], "readwrite", (t) => {
    t.objectStore(FILES).delete(name);
    return t.objectStore(META).delete(name);
  });
}
