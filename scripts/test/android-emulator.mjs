// Run only on a disposable emulator: toggles that emulator's network and clears Locus app data.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { setTimeout as delay } from "node:timers/promises";
import { emptyState } from "../../server/storage.ts";

const adb = process.env.ADB ?? "adb";
const serial = process.argv[2];
const apk = process.argv[3];
assert.match(serial ?? "", /^emulator-\d+$/, "Pass a disposable emulator serial and a debug APK path");
assert.ok(apk, "Pass an APK path");
const app = "io.locuschat.android";
const command = (...args) => execFileSync(adb, ["-s", serial, ...args], { encoding: "utf8", timeout: 45_000 }).trim();
const base = 9331;

async function waitFor(test, description) {
  const until = Date.now() + 25_000;
  let error;
  while (Date.now() < until) {
    try { const value = await test(); if (value) return value; }
    catch (reason) { error = reason; }
    await delay(180);
  }
  throw new Error(`Timed out: ${description}${error ? ` (${error.message})` : ""}`);
}

async function connect() {
  const pid = await waitFor(() => command("shell", "pidof", app), "WebView process");
  command("forward", `tcp:${base}`, `localabstract:webview_devtools_remote_${pid}`);
  const target = await waitFor(async () => (await (await fetch(`http://127.0.0.1:${base}/json/list`)).json())
    .find((candidate) => candidate.url.startsWith("https://locuschat.io/_android/")), "bundled WebView target");
  const socket = new WebSocket(target.webSocketDebuggerUrl);
  await new Promise((resolve, reject) => {
    socket.addEventListener("open", resolve, { once: true });
    socket.addEventListener("error", reject, { once: true });
  });
  let nextId = 0;
  const pending = new Map();
  const handlers = new Map();
  socket.addEventListener("message", ({ data }) => {
    const event = JSON.parse(data);
    const waiter = pending.get(event.id);
    if (waiter) {
      pending.delete(event.id);
      if (event.error) waiter.reject(new Error(JSON.stringify(event.error)));
      else waiter.resolve(event.result);
    }
    if (event.method) handlers.get(event.method)?.(event.params);
  });
  socket.addEventListener("close", () => {
    for (const waiter of pending.values()) waiter.reject(new Error("WebView debugger disconnected"));
    pending.clear();
  });
  function call(method, params = {}) {
    return new Promise((resolve, reject) => {
      if (socket.readyState !== WebSocket.OPEN) { reject(new Error("WebView debugger is closed")); return; }
      const id = ++nextId;
      const timeout = setTimeout(() => { pending.delete(id); reject(new Error(`${method} timed out`)); }, 6000);
      pending.set(id, {
        resolve: (value) => { clearTimeout(timeout); resolve(value); },
        reject: (error) => { clearTimeout(timeout); reject(error); },
      });
      socket.send(JSON.stringify({ id, method, params }));
    });
  }
  const evaluate = async (expression) => {
    const { result, exceptionDetails } = await call("Runtime.evaluate", { expression, returnByValue: true, awaitPromise: true, userGesture: true });
    if (exceptionDetails) throw new Error(result.description ?? exceptionDetails.text);
    return result.value;
  };
  return { socket, call, evaluate, handlers };
}

const setNetwork = (online) => {
  command("shell", "cmd", "connectivity", "airplane-mode", online ? "disable" : "enable");
  command("shell", "svc", "wifi", online ? "enable" : "disable");
  command("shell", "svc", "data", online ? "enable" : "disable");
};
const launch = () => command("shell", "am", "start", "-n", `${app}/.MainActivity`);
const time = "2025-01-01T00:00:00.000Z";
const figure = "/api/pdf-documents/android-test/assets/assets/figure.png";
const png = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/afsAAAAASUVORK5CYII=", "base64");

function onePagePdf() {
  const text = "BT /F1 24 Tf 35 95 Td (Offline original) Tj ET\n";
  const objects = [
    "<< /Type /Catalog /Pages 2 0 R >>",
    "<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
    "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 280 180] /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >>",
    "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>",
    `<< /Length ${text.length} >>\nstream\n${text}endstream`,
  ];
  let pdf = "%PDF-1.4\n";
  const offsets = objects.map((object, index) => {
    const offset = pdf.length;
    pdf += `${index + 1} 0 obj\n${object}\nendobj\n`;
    return offset;
  });
  const start = pdf.length;
  return Buffer.from(pdf + `xref\n0 6\n0000000000 65535 f \n${offsets.map((offset) => `${String(offset).padStart(10, "0")} 00000 n \n`).join("")}trailer\n<< /Size 6 /Root 1 0 R >>\nstartxref\n${start}\n%%EOF\n`);
}

const userA = { id: "reader-a", email: "a@example.invalid", name: "Alice" };
const userB = { id: "reader-b", email: "b@example.invalid", name: "Bob" };
const bookText = Array.from({ length: 40 }, (_, index) => {
  const page = index + 1;
  if (page === 1) return `**Page 1**\n\nOffline book opening $x^2$.\n\n![Offline figure](${figure})`;
  return `**Page ${page}**\n\n${page === 38 ? "azimuth offline search marker." : `A short page with $y_${page}$.`}`;
}).join("\n\n---\n\n");
const makeStudy = (id, title, role, content, source) => ({
  id, title, rootId: `${id}-root`, createdAt: time, updatedAt: time, source,
  nodes: { [`${id}-root`]: {
    id: `${id}-root`, title, parentId: null, createdAt: time, updatedAt: time,
    messages: [{ id: `${id}-message`, role, content, createdAt: time }],
  } },
});
const book = makeStudy("book", "Offline Algebra Book", "source", bookText,
  { kind: "pdf", jobId: "test", workerChatId: "test", documentId: "android-test", filename: "fixture.pdf", pageCount: 40, status: "ready" });
const study = makeStudy("chat", "Offline Chat", "assistant", "Euler identity $e^{i\\pi}=-1$.");
study.nodes.branch = { id: "branch", title: "Algebra leaf", parentId: study.rootId, createdAt: time, updatedAt: time,
  anchor: { sourceNodeId: study.rootId, sourceMessageId: "chat-message", quote: "Euler identity", blockIndex: 0 },
  messages: [{ id: "answer", role: "assistant", content: "Saved branch content", createdAt: time }],
};
const other = makeStudy("other", "Bob Private Study", "assistant", "Only Bob has this study.");
let session = userA;
let connection;
const themes = new Map();

function mockApi(cdp) {
  cdp.handlers.set("Fetch.requestPaused", ({ requestId, request }) => {
    const path = new URL(request.url).pathname;
    let status = 200;
    let type = "application/json";
    let body;
    const catalog = session === userA ? [book, study] : session === userB ? [other] : [];
    if (path === "/api/runtime") body = { mode: "hosted", authenticated: Boolean(session), user: session, localProviderEnabled: false };
    else if (path === "/api/workspace/index") {
      const state = emptyState();
      state.settings.theme = themes.get(session?.id) ?? "light";
      state.chats = catalog.map((item) => ({ ...item, nodes: {}, branchCount: Object.keys(item.nodes).length - 1 }));
      body = { state, revision: 1 };
    }
    else if (path === "/api/workspace/sync") {
      const theme = JSON.parse(request.postData ?? "{}").settings?.theme;
      if (session && theme) themes.set(session.id, theme);
      body = { revision: 2 };
    }
    else if (path.startsWith("/api/workspace/chats/") && catalog.some((item) => path.endsWith(`/${item.id}`))) body = { chat: catalog.find((item) => path.endsWith(`/${item.id}`)) };
    else if (path === "/api/auth/sign-out") { session = null; body = { success: true }; }
    else if (path === "/api/auth/sign-in/email") { session = userB; body = { user: session }; }
    else if (path === "/api/pdf-documents/android-test/toc") body = { items: [{ level: 1, page: 38, title: "Far chapter" }] };
    else if (path === "/api/pdf-documents/android-test/layout") body = { pages: [] };
    else if (path === "/api/pdf-documents/android-test/source") { type = "application/pdf"; body = onePagePdf(); }
    else if (path === figure) { type = "image/png"; body = png; }
    else { status = 404; body = {}; }
    void cdp.call("Fetch.fulfillRequest", { requestId, responseCode: status,
      responseHeaders: [{ name: "Content-Type", value: type }],
      body: (Buffer.isBuffer(body) ? body : Buffer.from(JSON.stringify(body))).toString("base64"),
    }).catch(() => {});
  });
  return cdp.call("Fetch.enable", { patterns: [{ urlPattern: "https://locuschat.io/api/*" }] });
}

async function has(expression, description) { return waitFor(() => connection.evaluate(expression), description); }
async function click(text, selector = "button") {
  await has(`(() => { const b = [...document.querySelectorAll(${JSON.stringify(selector)})].find(e => !e.disabled && e.textContent.trim() === ${JSON.stringify(text)}); if (!b) return false; b.click(); return true; })()`, `click ${text}`);
}
async function label(text) {
  const selector = `[aria-label=${JSON.stringify(text)}]`;
  await has(`(() => { const b = document.querySelector(${JSON.stringify(selector)}); if (!b || b.disabled) return false; b.click(); return true; })()`, text);
}
async function type(selector, value) {
  await has(`(() => { const input = document.querySelector(${JSON.stringify(selector)}); if (!input) return false; const proto = input instanceof HTMLSelectElement ? HTMLSelectElement : HTMLInputElement; Object.getOwnPropertyDescriptor(proto.prototype, 'value').set.call(input, ${JSON.stringify(value)}); input.dispatchEvent(new Event(${JSON.stringify(selector.includes("select") ? "change" : "input")}, {bubbles:true})); return true; })()`, `enter ${selector}`);
}
async function save(title, original = false) {
  await has(`(() => { const row = [...document.querySelectorAll('.android-library__rows li')].find(e => e.textContent.includes(${JSON.stringify(title)}) && e.querySelector('button:last-child')?.textContent.trim() === 'Save'); if (!row) return false; row.querySelector('button:last-child').click(); return true; })()`, `choose ${title}`);
  if (original) await has("(() => { const el = document.querySelector('.android-library__dialog input[type=checkbox]'); if (!el) return false; el.click(); return true; })()", "include PDF");
  await click("Download", ".android-library__dialog button");
  await has(`!![...document.querySelectorAll('button.android-library__title')].find(e => e.textContent.includes(${JSON.stringify(title)}))`, `download ${title}`);
}
async function open(title) {
  await has(`(() => { const el = [...document.querySelectorAll('button.android-library__title')].find(e => e.textContent.includes(${JSON.stringify(title)})); if (!el) return false; el.click(); return true; })()`, `open ${title}`);
}

try {
  command("install", "-r", apk);
  command("shell", "pm", "clear", app);
  setNetwork(false);
  launch();
  connection = await connect();
  await has("!navigator.onLine && document.body.innerText.includes('Sign in online and save a study')", "fresh offline startup without a remote shell");
  console.log("Cold startup without a network passed.");
  assert.equal(await connection.evaluate("navigator.serviceWorker.controller"), null);

  await mockApi(connection);
  setNetwork(true);
  await click("Workspace", ".android-library__bar button");
  await label("Use dark mode");
  await has("(() => { const e = [...document.querySelectorAll('.sidebar__footer button')].find(x => x.textContent.includes('Device library')); if (!e) return false; e.click(); return true; })()", "open online library");
  await has("document.querySelector('.android-library[data-theme=dark]') && getComputedStyle(document.querySelector('.android-library')).colorScheme === 'dark'", "device library uses the workspace theme online");
  await click("Add studies");
  await save("Offline Algebra Book", true);
  await save("Offline Chat");
  console.log("First account downloaded a chat and a book.");

  await connection.call("Page.enable");
  connection.handlers.set("Page.javascriptDialogOpening", () => { void connection.call("Page.handleJavaScriptDialog", { accept: true }); });
  await click("Switch online account");
  await type("input[type=email]", "b@example.invalid");
  await type("input[type=password]", "a fixture password");
  await click("Sign in", "form button[type=submit]");
  await has("(() => { const e = [...document.querySelectorAll('.sidebar__footer button')].find(x => x.textContent.includes('Device library')); if (!e) return false; e.click(); return true; })()", "open second account library");
  await click("Add studies");
  await save("Bob Private Study");
  console.log("Second account downloaded a separate study.");

  setNetwork(false);
  command("shell", "am", "force-stop", app);
  connection.socket.close();
  launch();
  connection = await connect();
  await has("!navigator.onLine && document.body.innerText.includes('Choose an account')", "cold offline reload with two accounts");
  await type(".android-library select", userA.id);
  await has("document.querySelector('.android-library[data-theme=dark]') && getComputedStyle(document.querySelector('.android-library')).backgroundColor === 'rgb(16, 20, 18)'", "dark mode survives cold offline launch");
  await open("Offline Chat");
  await has("document.querySelector('.android-reader[data-theme=dark]') && getComputedStyle(document.querySelector('.android-reader')).colorScheme === 'dark'", "offline reader inherits the saved dark palette");
  await has("document.querySelector('.android-reader .katex') && !document.querySelector('.android-reader textarea')", "offline KaTeX and no composer");
  await label("Browse branches");
  await click("Algebra leaf", ".android-reader__contents button");
  await has("document.querySelector('.android-reader .thread-view')?.innerText.includes('Saved branch content')", "offline branch content");
  command("shell", "input", "keyevent", "4");
  await has("document.querySelector('.android-reader .thread-view')?.innerText.includes('Euler identity')", "native Back returns to parent branch");
  await click("Library", ".android-library__bar button");
  assert.equal(await connection.evaluate("document.body.innerText.includes('Bob Private Study')"), false);
  await open("Offline Algebra Book");
  await has("[...document.querySelectorAll('.android-reader img')].some(e => e.naturalWidth > 0 && e.src.startsWith('blob:'))", "downloaded figure renders offline");
  await click("Original PDF");
  await has("(() => { const error = document.querySelector('.android-original [role=alert]'); if (error) throw new Error(error.innerText); const e=document.querySelector('.android-original canvas'); return e && !e.hidden && e.width > 0; })()", "bundled PDF viewer renders the original offline");
  await click("Back to study");
  await label("PDF table of contents");
  await has("document.querySelector('.android-reader .pdf-document-toc')?.innerText.includes('Far chapter')", "saved table of contents");
  await label("Search PDF");
  await type(".thread-search input", "azimuth");
  await has("document.querySelector('.thread-search')?.innerText.includes('azimuth offline search marker')", "search across non-rendered offline pages");
  await has("(() => { const button = document.querySelector('.thread-search__items button'); if (!button) return false; button.click(); return true; })()", "jump to the offline search result");
  await has("(() => { const node = document.querySelector('.android-reader #page38 .thread-search-target'); const viewport = node?.closest('.thread-messages')?.getBoundingClientRect(); const target = node?.getBoundingClientRect(); return target && viewport && target.bottom > viewport.top && target.top < viewport.bottom; })()", "reader makes the virtualized match visible");
  await type('.android-reader [aria-label="PDF page number"]', "20");
  await label("Go to PDF page");
  const atPage20 = "document.querySelector('.android-reader [aria-label=\"PDF page number\"]')?.value === '20'";
  await has(atPage20, "jump to a chosen page");
  await click("Library", ".android-library__bar button");
  await open("Offline Algebra Book");
  await has(atPage20, "book position survives reopening the reader");
  await click("Library", ".android-library__bar button");
  await type(".android-library select", userB.id);
  await has("document.querySelector('.android-library[data-theme=light]') && getComputedStyle(document.querySelector('.android-library')).backgroundColor === 'rgb(245, 243, 237)'", "second account retains its light theme");
  await open("Bob Private Study");
  await has("document.querySelector('.android-reader .thread-view')?.innerText.includes('Only Bob has this study')", "separate offline profiles");
  await click("Library", ".android-library__bar button");
  other.updatedAt = new Date(2026, 0, 1).toISOString();
  other.nodes[other.rootId].messages[0].content = "Updated after reconnect";
  await mockApi(connection);
  setNetwork(true);
  await has("navigator.onLine && document.body.innerText.includes('Workspace')", "reconnect the existing reader");
  await has(`(async () => { const request = indexedDB.open('locus-android-library'); const db = await new Promise(r => request.onsuccess = () => r(request.result)); try { const get = db.transaction('library').objectStore('library').get(['reader-b','other']); const row = await new Promise(r => get.onsuccess = () => r(get.result)); return row?.updatedAt === ${JSON.stringify(other.updatedAt)}; } finally { db.close(); } })()`, "automatic refresh of the selected download");
  await open("Bob Private Study");
  await has("document.querySelector('.android-reader .thread-view')?.innerText.includes('Updated after reconnect')", "read the refreshed snapshot");
  console.log("Android emulator: installed APK, cold offline launch, two-account downloads and themes, process restart, KaTeX, branch Back, figures, original PDF, ToC, offline search, isolation and reconnection sync passed.");
} catch (error) {
  if (connection?.socket.readyState === WebSocket.OPEN) {
    const visible = await connection.evaluate("document.body.innerText.slice(0, 600)").catch(() => "");
    if (visible) console.error(`Visible fixture screen: ${visible}`);
  }
  throw error;
} finally {
  connection?.socket.close();
  command("forward", "--remove", `tcp:${base}`);
  setNetwork(true);
}
