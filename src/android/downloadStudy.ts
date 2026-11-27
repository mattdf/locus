import type { RuntimeInfo } from "../runtime";
import type { ChatTree, PdfPageFurniture, PdfTocEntry, WorkspaceState } from "../types";
import {
  discardOfflinePack,
  publishOfflinePack,
  readOfflineAsset,
  readOfflinePack,
  stageOfflineAsset,
  type DeviceAccount,
  type OfflinePack,
  type OfflineStudy,
} from "./offlineStore";

export const ORIGINAL_PDF = "original.pdf";
export type DownloadProgress = (label: string) => void;

const readCounts = new Map<string, number>();
const retired = new Map<string, OfflineStudy>();

export function holdStudy(summary: OfflineStudy): () => void {
  const id = summary.packId;
  readCounts.set(id, (readCounts.get(id) ?? 0) + 1);
  return () => {
    const remaining = (readCounts.get(id) ?? 1) - 1;
    if (remaining > 0) { readCounts.set(id, remaining); return; }
    readCounts.delete(id);
    const row = retired.get(id);
    if (row) { retired.delete(id); void discardOfflinePack(row).catch(() => {}); }
  };
}

function retireStudy(summary: OfflineStudy): void {
  if (readCounts.has(summary.packId)) retired.set(summary.packId, summary);
  else void discardOfflinePack(summary).catch(() => {});
}

class DownloadHttpError extends Error {
  constructor(readonly status: number, message: string) { super(message); }
}

async function read(path: string, signal: AbortSignal, label: string, timeoutMs = 60_000): Promise<Response> {
  // The deadline also covers the body, not just receipt of headers.
  const response = await fetch(path, {
    credentials: "same-origin",
    cache: "no-store",
    redirect: "error",
    signal: AbortSignal.any([signal, AbortSignal.timeout(timeoutMs)]),
  });
  if (!response.ok) throw new DownloadHttpError(response.status,
    response.status === 401 || response.status === 403
      ? "Your session changed. Sign in again to download studies."
      : `${label} (HTTP ${response.status}).`);
  return response;
}

export async function downloadCatalog(signal: AbortSignal): Promise<ChatTree[]> {
  const response = await read("/api/workspace/index", signal, "Could not load workspace");
  return ((await response.json()) as { state: WorkspaceState }).state.chats;
}

async function verifyOwner(accountId: string, signal: AbortSignal): Promise<DeviceAccount> {
  const response = await read("/api/runtime", signal, "Could not verify account", 10_000);
  const runtime = (await response.json()) as RuntimeInfo;
  if (runtime.mode !== "hosted" || !runtime.authenticated || runtime.suspended || runtime.user?.id !== accountId) {
    throw new Error("Your session changed. Sign in again to download studies.");
  }
  return runtime.user;
}

/** PDF importer owns these immutable, document-scoped URLs. Never download external images. */
export function pdfAssetPaths(chat: ChatTree): string[] {
  if (chat.source?.kind !== "pdf") return [];
  const prefix = `/api/pdf-documents/${encodeURIComponent(chat.source.documentId)}/assets/`;
  const paths = new Set<string>();
  // Scan all stored variants too, not just the currently displayed one. The
  // worker emits a narrow URL alphabet; no matches can leave this document.
  const pending: unknown[] = [chat.nodes];
  while (pending.length) {
    const value = pending.pop();
    if (value && typeof value === "object") {
      for (const child of Object.values(value)) pending.push(child);
    }
    else if (typeof value === "string" && value.includes(prefix)) {
      for (const match of value.matchAll(/\/api\/pdf-documents\/[^/\s)"']+\/assets\/(?:assets|assets-hq)\/[\w.%/-]+/g)) {
        const path = match[0];
        if (path.startsWith(prefix) && !path.split("/").some((part) => part === "." || part === ".." || /%(?:2f|5c|2e)/i.test(part))) paths.add(path);
      }
    }
  }
  return [...paths];
}

export async function downloadStudy({ accountId, chatId, includeOriginal, signal, onProgress }: {
  accountId: string;
  chatId: string;
  includeOriginal: boolean;
  signal: AbortSignal;
  onProgress: DownloadProgress;
}): Promise<OfflineStudy> {
  onProgress("Downloading study…");
  await verifyOwner(accountId, signal);
  const previous = await readOfflinePack(accountId, chatId);
  const response = await read(`/api/workspace/chats/${encodeURIComponent(chatId)}`, signal, "Could not download study");
  const { chat } = (await response.json()) as { chat?: ChatTree };
  if (!chat || chat.id !== chatId || !chat.nodes?.[chat.rootId]) throw new Error("Invalid study from server.");
  if (chat.source?.status === "importing") throw new Error("Wait for the book import to finish before downloading it.");
  const pdf = chat.source?.status === "ready" ? chat.source : undefined;
  const summary: OfflineStudy = {
    accountId, chatId, packId: crypto.randomUUID(), title: chat.title,
    kind: pdf ? "pdf" : "chat", updatedAt: chat.updatedAt, downloadedAt: new Date().toISOString(),
    hasOriginal: Boolean(pdf && (includeOriginal || previous?.summary.hasOriginal)),
  };
  const pack: OfflinePack = { summary, chat, toc: [], pageFurniture: [], assets: [] };
  try {
    if (pdf) {
      const path = `/api/pdf-documents/${encodeURIComponent(pdf.documentId)}`;
      onProgress("Downloading book contents…");
      const layout = pdf.pageFurniture !== undefined ? Promise.resolve(pdf.pageFurniture) :
        read(`${path}/layout`, signal, "Could not download page layout")
          .then(async (res) => ((await res.json()) as { pages: PdfPageFurniture[] }).pages ?? [])
          .catch((error) => { if (error instanceof DownloadHttpError && error.status === 404) return []; throw error; });
      const contents = read(`${path}/toc`, signal, "Could not download the table of contents")
        .then(async (res) => ((await res.json()) as { items: PdfTocEntry[] }).items ?? [])
        .catch((error) => { if (error instanceof DownloadHttpError && error.status === 404) return []; throw error; });
      [pack.toc, pack.pageFurniture] = await Promise.all([contents, layout]);
      const figures = pdfAssetPaths(chat);
      const reusable = previous?.chat.source?.documentId === pdf.documentId ? previous : undefined;
      const cachedPaths = new Set(reusable?.assets);
      const saveAsset = async (key: string, url: string, original = false) => {
        const existing = reusable && cachedPaths.has(key) ? await readOfflineAsset(reusable.summary, key) : undefined;
        const blob = existing ?? await (await read(url, signal, "Could not download a book asset", original ? 20 * 60_000 : 90_000)).blob();
        if (!blob.size || (original && blob.type !== "application/pdf")) throw new Error("The server returned an invalid book asset.");
        signal.throwIfAborted();
        await stageOfflineAsset(summary, key, blob);
        pack.assets.push(key);
      };
      let failed = false;
      let nextFigure = 0;
      let completed = 0;
      const workers = Array.from({ length: Math.min(4, figures.length) }, async () => {
        while (!failed && nextFigure < figures.length) {
          const figure = figures[nextFigure++];
          try { await saveAsset(figure, figure); }
          catch (error) { failed = true; throw error; }
          onProgress(`Downloading figures · ${++completed}/${figures.length}`);
        }
      });
      const failures = (await Promise.allSettled(workers)).find((worker) => worker.status === "rejected");
      if (failures) throw failures.reason;
      if (summary.hasOriginal) {
        onProgress("Downloading original PDF…");
        await saveAsset(ORIGINAL_PDF, `${path}/source`, true);
      }
    }
    const verified = await verifyOwner(accountId, signal);
    signal.throwIfAborted();
    await publishOfflinePack(pack, verified);
  } catch (error) {
    await discardOfflinePack(summary).catch(() => {});
    throw error;
  }
  if (previous) retireStudy(previous.summary);
  return summary;
}
