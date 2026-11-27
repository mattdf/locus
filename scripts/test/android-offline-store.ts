import assert from "node:assert/strict";
import "fake-indexeddb/auto";
import {
  deviceAccounts, offlineStudies, publishOfflinePack, readOfflineAsset, readOfflinePack,
  recoverOfflineStorage, removeDeviceAccount, removeOfflineStudy, stageOfflineAsset,
  type OfflinePack,
} from "../../src/android/offlineStore";
import { downloadStudy, pdfAssetPaths } from "../../src/android/downloadStudy";
import type { ChatTree } from "../../src/types";

const time = new Date(0).toISOString();
const scopes = ["reader-a", "reader-b", "reader-aa"];
const profile = (id: string) => ({ id, email: `${id}@example.invalid`, name: id });
const figure = "/api/pdf-documents/pdf-id/assets/assets/figure.png";
const chat: ChatTree = {
  id: "same-id", title: "Study", rootId: "root", createdAt: time, updatedAt: time,
  source: { kind: "pdf", jobId: "job", workerChatId: "job", documentId: "pdf-id", filename: "book.pdf", pageCount: 2, status: "ready" },
  nodes: { root: {
    id: "root", parentId: null, title: "Study", createdAt: time, updatedAt: time,
    messages: [{ id: "msg", role: "source", createdAt: time, content: `![Figure](${figure}) ![Twice](${figure}) ![Other](/api/pdf-documents/other/assets/assets/figure.png) ![Escape](/api/pdf-documents/pdf-id/assets/assets/../figure.png)` }],
  } },
};

const pack = (accountId: string, packId: string): OfflinePack => ({
  summary: { accountId, chatId: chat.id, packId, title: "Study", updatedAt: time, downloadedAt: time, kind: "pdf", hasOriginal: false },
  chat, toc: [], assets: [figure], pageFurniture: [],
});

assert.deepEqual(pdfAssetPaths(chat), [figure]);
assert.equal((await deviceAccounts()).length, 0);
for (const owner of scopes) {
  const item = pack(owner, "ready");
  await stageOfflineAsset(item.summary, figure, new Blob([owner]));
  assert.equal(await readOfflinePack(owner, chat.id), undefined, "unpublished data must not appear in the library");
  await publishOfflinePack(item, profile(owner));
  assert.equal(await (await readOfflineAsset(item.summary, figure))?.text(), owner);
}

const partial = pack("reader-a", "interrupted");
await stageOfflineAsset(partial.summary, figure, new Blob(["partial"]));
assert.equal((await readOfflinePack("reader-a", chat.id))?.summary.packId, "ready");
await recoverOfflineStorage();
assert.equal(await readOfflineAsset(partial.summary, figure), undefined);
assert.equal(await (await readOfflineAsset(pack("reader-a", "ready").summary, figure))?.text(), "reader-a");

const realFetch = globalThis.fetch;
let signedInAs = "reader-a";
let failFigure = true;
globalThis.fetch = async (input) => {
  if (input === "/api/runtime") return Response.json({ mode: "hosted", authenticated: true, user: profile(signedInAs) });
  if (input === `/api/workspace/chats/${chat.id}`) return Response.json({ chat: { ...chat, updatedAt: new Date(1000).toISOString() } });
  if (input === "/api/pdf-documents/pdf-id/toc") return Response.json({ items: [{ level: 1, page: 2, title: "End" }] });
  if (input === "/api/pdf-documents/pdf-id/layout") return Response.json({ pages: [] });
  if (input === figure) return new Response("image", { status: failFigure ? 503 : 200, headers: { "Content-Type": "image/png" } });
  throw new Error(`Unexpected fetch ${input}`);
};
const acquire = () => downloadStudy({ accountId: "reader-a", chatId: chat.id, includeOriginal: false, signal: new AbortController().signal, onProgress: () => {} });
try {
  // A brand-new document ID must use the network rather than reuse old assets.
  const previous = pack("reader-a", "ready");
  await publishOfflinePack({ ...previous, chat: { ...chat, source: { ...chat.source!, documentId: "old-pdf" } } }, profile("reader-a"));
  await assert.rejects(acquire, /HTTP 503/);
  assert.equal((await readOfflinePack("reader-a", chat.id))?.summary.packId, "ready");
  signedInAs = "reader-b";
  await assert.rejects(acquire, /session changed/);
  signedInAs = "reader-a";
  failFigure = false;
  const downloaded = await acquire();
  assert.notEqual(downloaded.packId, "ready");
  assert.equal((await readOfflinePack("reader-a", chat.id))?.toc[0].title, "End");
  assert.equal(await (await readOfflineAsset(downloaded, figure))?.text(), "image");
} finally { globalThis.fetch = realFetch; }

await removeDeviceAccount("reader-a");
assert.equal((await offlineStudies("reader-a")).length, 0);
assert.equal((await offlineStudies("reader-aa")).length, 1, "account deletion must not match a prefix");
assert.equal((await offlineStudies("reader-b")).length, 1);
await removeOfflineStudy("reader-b", chat.id);
assert.equal(await readOfflinePack("reader-b", chat.id), undefined);
assert.equal(await readOfflineAsset(pack("reader-b", "ready").summary, figure), undefined);
assert.deepEqual((await deviceAccounts()).map(({ id }) => id), ["reader-aa", "reader-b"]);
console.log("Android offline store: scoped, atomic downloads, interrupted refresh, and cleanup passed.");
