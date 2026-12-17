import type { SaveBlob } from "../../engine/public";

/**
 * Autosaves in the browser, one per case, in IndexedDB: a long case holds thousands of records, more
 * than localStorage takes. The save itself is an opaque blob from the engine (it holds hidden world
 * state): the UI stores it and hands it back, and never reads it. Next to it the UI keeps its own
 * small summary for the case picker.
 *
 * Saves made before milestone 8 are in localStorage; they are moved over the first time. Where a
 * browser has no IndexedDB, localStorage is used as before.
 */

export interface SaveInfo {
  /** The in-game clock when saved, as the case writes it. */
  clock: string;
  /** How far along it is. Absent while the case is open. */
  stage?: "closed" | "filed";
  /** Real time, ISO. */
  savedAt: string;
}

interface Stored {
  blob: string;
  info: SaveInfo;
}

interface Store {
  get(caseId: string): Promise<Stored | undefined>;
  infos(): Promise<Map<string, SaveInfo>>;
  put(caseId: string, save: Stored): Promise<void>;
  remove(caseId: string): Promise<void>;
}

// ---------- localStorage ----------

const PREFIX = "the-missing:";
const BLOB = `${PREFIX}save:`;
const INFO = `${PREFIX}save-info:`;

function local(): Storage | undefined {
  try {
    return globalThis.localStorage;
  } catch {
    return undefined;
  }
}

function localInfo(s: Storage, caseId: string): SaveInfo {
  try {
    const raw = JSON.parse(s.getItem(INFO + caseId) ?? "{}") as Partial<SaveInfo>;
    const stage = raw.stage === "closed" || raw.stage === "filed" ? { stage: raw.stage } : {};
    return { clock: typeof raw.clock === "string" ? raw.clock : "", savedAt: typeof raw.savedAt === "string" ? raw.savedAt : "", ...stage };
  } catch {
    // A broken summary only loses the label; the save is still there.
    return { clock: "", savedAt: "" };
  }
}

function localGet(s: Storage, caseId: string): Stored | undefined {
  const blob = s.getItem(BLOB + caseId);
  return blob ? { blob, info: localInfo(s, caseId) } : undefined;
}

const localIds = (s: Storage) => Object.keys(s).filter((k) => k.startsWith(BLOB)).map((k) => k.slice(BLOB.length));

function localRemove(s: Storage, caseId: string): void {
  s.removeItem(BLOB + caseId);
  s.removeItem(INFO + caseId);
}

const localStore = (s: Storage): Store => ({
  get: async (id) => localGet(s, id),
  infos: async () => new Map(localIds(s).map((id) => [id, localInfo(s, id)])),
  put: async (id, save) => {
    s.setItem(BLOB + id, save.blob);
    s.setItem(INFO + id, JSON.stringify(save.info));
  },
  remove: async (id) => localRemove(s, id),
});

// ---------- IndexedDB ----------

const BLOBS = "blobs";
const INFOS = "infos";

const done = (tx: IDBTransaction) =>
  new Promise<void>((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = tx.onabort = () => reject(tx.error ?? new Error("The browser refused the save"));
  });
const result = <T>(r: IDBRequest<T>) =>
  new Promise<T>((resolve, reject) => {
    r.onsuccess = () => resolve(r.result);
    r.onerror = () => reject(r.error ?? new Error("The browser can't read its saves"));
  });

function openDb(factory: IDBFactory): Promise<IDBDatabase> {
  const r = factory.open("the-missing", 1);
  r.onupgradeneeded = () => {
    r.result.createObjectStore(BLOBS);
    r.result.createObjectStore(INFOS);
  };
  return result(r);
}

const dbStore = (db: IDBDatabase): Store => ({
  async get(id) {
    const tx = db.transaction([BLOBS, INFOS]);
    const [blob, info] = await Promise.all([result<string | undefined>(tx.objectStore(BLOBS).get(id)), result<SaveInfo | undefined>(tx.objectStore(INFOS).get(id))]);
    return blob === undefined ? undefined : { blob, info: info ?? { clock: "", savedAt: "" } };
  },
  async infos() {
    const store = db.transaction(INFOS).objectStore(INFOS);
    const [ids, infos] = await Promise.all([result(store.getAllKeys()), result<SaveInfo[]>(store.getAll())]);
    return new Map(ids.map((id, i) => [String(id), infos[i]!]));
  },
  put(id, save) {
    const tx = db.transaction([BLOBS, INFOS], "readwrite");
    tx.objectStore(BLOBS).put(save.blob, id);
    tx.objectStore(INFOS).put(save.info, id);
    return done(tx);
  },
  remove(id) {
    const tx = db.transaction([BLOBS, INFOS], "readwrite");
    tx.objectStore(BLOBS).delete(id);
    tx.objectStore(INFOS).delete(id);
    return done(tx);
  },
});

/** Moves saves out of localStorage. One already in IndexedDB is newer, so it stays. */
async function moveOver(from: Storage, to: Store): Promise<void> {
  const there = await to.infos();
  for (const id of localIds(from)) {
    if (!there.has(id)) await to.put(id, localGet(from, id)!);
    localRemove(from, id);
  }
}

async function connect(): Promise<Store | undefined> {
  const s = local();
  if (globalThis.indexedDB) {
    try {
      const store = dbStore(await openDb(globalThis.indexedDB));
      if (s) await moveOver(s, store);
      return store;
    } catch {
      // Blocked (private browsing): fall back.
    }
  }
  return s && localStore(s);
}

let connected: Promise<Store | undefined> | undefined;
const store = () => (connected ??= connect());

// ---------- What the UI uses ----------

/** Autosaves still being written: reading waits for them, so it never gets an older one. */
let writes: Promise<unknown> = Promise.resolve();

export async function listSaves(): Promise<ReadonlyMap<string, SaveInfo>> {
  await writes;
  return (await (await store())?.infos()) ?? new Map();
}

export async function readSave(caseId: string): Promise<SaveBlob | undefined> {
  await writes;
  return (await (await store())?.get(caseId))?.blob as SaveBlob | undefined;
}

export async function discardSave(caseId: string): Promise<void> {
  await (await store())?.remove(caseId);
}

/**
 * An autosaver for one case. Writes never overlap: changes made during one are covered by a single
 * write after it. `onResult(false)` means the browser refused (storage full or blocked).
 */
export function autosaver(caseId: string, take: () => { blob: SaveBlob; info: SaveInfo }, onResult: (ok: boolean) => void): () => void {
  let writing = false;
  let again = false;
  const write = async () => {
    if (writing) {
      again = true;
      return;
    }
    writing = true;
    do {
      again = false;
      try {
        const s = await store();
        await s?.put(caseId, take());
        onResult(s !== undefined);
      } catch {
        onResult(false);
      }
    } while (again);
    writing = false;
  };
  return () => {
    writes = Promise.all([writes, write()]);
  };
}
