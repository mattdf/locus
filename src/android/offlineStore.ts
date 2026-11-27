import type { RuntimeUser } from "../runtime";
import type { ChatTree, PdfPageFurniture, PdfTocEntry } from "../types";

export type DeviceAccount = Pick<RuntimeUser, "id" | "email" | "name">;

export interface OfflineStudy {
  accountId: string;
  chatId: string;
  packId: string;
  title: string;
  updatedAt: string;
  downloadedAt: string;
  kind: "chat" | "pdf";
  hasOriginal: boolean;
}

export interface OfflinePack {
  summary: OfflineStudy;
  chat: ChatTree;
  toc: PdfTocEntry[];
  pageFurniture: PdfPageFurniture[];
  assets: string[];
}

type PackKey = [accountId: string, chatId: string, packId: string];
type StudyKey = [accountId: string, chatId: string];

let database: Promise<IDBDatabase> | undefined;

function openDatabase(): Promise<IDBDatabase> {
  database ??= new Promise<IDBDatabase>((resolve, reject) => {
    const request = indexedDB.open("locus-android-library", 1);
    request.onupgradeneeded = () => {
      const db = request.result;
      db.createObjectStore("accounts", { keyPath: "id" });
      db.createObjectStore("library", { keyPath: ["accountId", "chatId"] }).createIndex("account", "accountId");
      db.createObjectStore("packs");
      db.createObjectStore("assets").createIndex("pack", "pack");
    };
    request.onsuccess = () => {
      request.result.onversionchange = () => { request.result.close(); database = undefined; };
      resolve(request.result);
    };
    request.onerror = () => reject(request.error);
    request.onblocked = () => reject(new Error("Another Locus window is using the download library."));
  }).catch((error) => { database = undefined; throw error; });
  return database;
}

function result<T>(request: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

function done(transaction: IDBTransaction): Promise<void> {
  return new Promise((resolve, reject) => {
    transaction.oncomplete = () => resolve();
    transaction.onabort = () => reject(transaction.error ?? new Error("Device storage transaction was cancelled."));
  });
}

async function write(stores: string[], apply: (transaction: IDBTransaction) => void): Promise<void> {
  const transaction = (await openDatabase()).transaction(stores, "readwrite");
  const completed = done(transaction);
  try { apply(transaction); }
  catch (error) { transaction.abort(); await completed.catch(() => {}); throw error; }
  await completed;
}

const studyKey = (summary: OfflineStudy): StudyKey => [summary.accountId, summary.chatId];
const packKey = (summary: OfflineStudy): PackKey => [...studyKey(summary), summary.packId];

export async function deviceAccounts(): Promise<DeviceAccount[]> {
  const db = await openDatabase();
  return result(db.transaction("accounts").objectStore("accounts").getAll());
}

export async function offlineStudies(accountId: string): Promise<OfflineStudy[]> {
  const db = await openDatabase();
  const rows = await result(db.transaction("library").objectStore("library").index("account").getAll(accountId));
  return rows.sort((a, b) => b.downloadedAt.localeCompare(a.downloadedAt));
}

export async function readOfflinePack(accountId: string, chatId: string): Promise<OfflinePack | undefined> {
  const db = await openDatabase();
  const tx = db.transaction(["library", "packs"]);
  const summary = await result<OfflineStudy | undefined>(tx.objectStore("library").get([accountId, chatId]));
  return summary ? result(tx.objectStore("packs").get(packKey(summary))) : undefined;
}

export async function readOfflineAsset(summary: OfflineStudy, path: string): Promise<Blob | undefined> {
  const db = await openDatabase();
  const row = await result<{ blob: Blob } | undefined>(
    db.transaction("assets").objectStore("assets").get([...packKey(summary), path]),
  );
  return row?.blob;
}

export function stageOfflineAsset(summary: OfflineStudy, path: string, blob: Blob): Promise<void> {
  const pack = packKey(summary);
  return write(["assets"], (tx) => { tx.objectStore("assets").put({ pack, blob }, [...pack, path]); });
}

export function publishOfflinePack(pack: OfflinePack, { id, email, name }: DeviceAccount): Promise<void> {
  if (id !== pack.summary.accountId) throw new Error("Offline study belongs to another account.");
  // The catalog only points at complete packs. An interrupted refresh leaves
  // the old snapshot readable, even if downloading the new figures failed.
  return write(["accounts", "library", "packs"], (tx) => {
    tx.objectStore("accounts").put({ id, email, name });
    tx.objectStore("packs").put(pack, packKey(pack.summary));
    tx.objectStore("library").put(pack.summary);
  });
}

function deleteAssets(tx: IDBTransaction, range: IDBKeyRange): void {
  const store = tx.objectStore("assets");
  const cursor = store.index("pack").openKeyCursor(range);
  cursor.onsuccess = () => {
    const item = cursor.result;
    if (item) { store.delete(item.primaryKey); item.continue(); }
  };
}

export function discardOfflinePack(summary: OfflineStudy): Promise<void> {
  return write(["packs", "assets"], (tx) => {
    tx.objectStore("packs").delete(packKey(summary));
    deleteAssets(tx, IDBKeyRange.only(packKey(summary)));
  });
}

export function removeOfflineStudy(accountId: string, chatId: string): Promise<void> {
  const range = IDBKeyRange.bound([accountId, chatId], [accountId, chatId, []]);
  return write(["library", "packs", "assets"], (tx) => {
    tx.objectStore("library").delete([accountId, chatId]);
    tx.objectStore("packs").delete(range);
    deleteAssets(tx, range);
  });
}

export function removeDeviceAccount(accountId: string): Promise<void> {
  const range = IDBKeyRange.bound([accountId], [accountId, []]);
  return write(["accounts", "library", "packs", "assets"], (tx) => {
    tx.objectStore("accounts").delete(accountId);
    tx.objectStore("library").delete(range);
    tx.objectStore("packs").delete(range);
    deleteAssets(tx, range);
  });
}

/** Run once before starting downloads; reap staging data left by process death. */
export function recoverOfflineStorage(): Promise<void> {
  return write(["library", "packs", "assets"], (tx) => {
    const all = tx.objectStore("library").getAll();
    all.onsuccess = () => {
      const live = new Set(all.result.map((row) => JSON.stringify(packKey(row))));
      for (const storeName of ["packs", "assets"]) {
        const store = tx.objectStore(storeName);
        const scan = storeName === "assets" ? store.index("pack").openKeyCursor() : store.openKeyCursor();
        scan.onsuccess = () => {
          const item = scan.result;
          if (!item) return;
          if (!live.has(JSON.stringify(item.key))) store.delete(item.primaryKey);
          item.continue();
        };
      }
    };
  });
}
