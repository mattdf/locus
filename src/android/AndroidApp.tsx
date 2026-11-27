import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { AuthGate } from "../components/AuthGate";
import type { RuntimeInfo } from "../runtime";
import type { WorkspaceState } from "../types";
import { DeviceLibrary, type DeviceJob, type SaveCandidate } from "./DeviceLibrary";
import { downloadCatalog, downloadStudy } from "./downloadStudy";
import { offlineStudies, recoverOfflineStorage, removeDeviceAccount, removeOfflineStudy } from "./offlineStore";
import "./android.css";

const LAST_VERIFIED = "locus.android.verified-account";
const App = lazy(() => import("../App"));
const OriginalPdf = lazy(() => import("./OriginalPdf"));
let storageRecovery: Promise<void> | undefined;
const storageReady = () => storageRecovery ??= recoverOfflineStorage();
type DeviceTheme = WorkspaceState["settings"]["theme"];
const themeKey = (id: string) => `locus.android.theme:${id}`;

interface Transfer {
  controller: AbortController;
  finished: Promise<boolean>;
  automatic: boolean;
}

function displayError(error: unknown): string {
  if (error instanceof DOMException) {
    if (error.name === "QuotaExceededError") return "Not enough device storage for this study. Remove a download and try again.";
    if (error.name === "TimeoutError") return "The download timed out. Try again with a more stable connection.";
  }
  return error instanceof Error ? error.message : "Could not save the study to this device.";
}

export default function AndroidApp() {
  const [status, setStatus] = useState<RuntimeInfo | null | undefined>(undefined);
  const [open, setOpen] = useState(!navigator.onLine);
  const [download, setDownload] = useState<SaveCandidate | null>(null);
  const [onlinePdf, setOnlinePdf] = useState<{ url: string; page: number } | null>(null);
  const [job, setJob] = useState<DeviceJob | null>(null);
  const [feedback, setFeedback] = useState("");
  const [changingAccount, setChangingAccount] = useState(false);
  const [revision, setRevision] = useState(0);
  const [authVersion, setAuthVersion] = useState(0);
  const [accountThemes, setAccountThemes] = useState(() => new Map<string, DeviceTheme>());
  const transfer = useRef<Transfer | null>(null);
  const sessionRef = useRef<RuntimeInfo | null | undefined>(undefined);
  const lastSync = useRef({ accountId: "", at: 0 });
  const account = status?.mode === "hosted" && status.authenticated && !status.suspended ? status.user ?? undefined : undefined;

  const themeForAccount = useCallback((id?: string): DeviceTheme => {
    if (!id) return "light";
    const current = accountThemes.get(id);
    if (current) return current;
    try { return localStorage.getItem(themeKey(id)) === "dark" ? "dark" : "light"; }
    catch { return "light"; }
  }, [accountThemes]);

  const rememberTheme = useCallback((theme: DeviceTheme, id?: string) => {
    if (!id || sessionRef.current?.user?.id !== id) return;
    try { localStorage.setItem(themeKey(id), theme); } catch { /* The current session can still use its theme. */ }
    setAccountThemes((current) => current.get(id) === theme ? current : new Map(current).set(id, theme));
  }, []);

  useEffect(() => { void storageReady().catch((error) => setFeedback(displayError(error))); }, []);

  const cancelTransfer = useCallback(async () => {
    const current = transfer.current;
    current?.controller.abort();
    await current?.finished;
  }, []);

  const forgetAccount = useCallback(async (id: string) => {
    await cancelTransfer();
    await storageReady();
    await removeDeviceAccount(id);
    localStorage.removeItem(themeKey(id));
    if (sessionRef.current?.user?.id !== id) {
      setAccountThemes((current) => {
        const next = new Map(current);
        next.delete(id);
        return next;
      });
    }
    const prefix = `locus.android.page:${id}:`;
    for (let index = localStorage.length - 1; index >= 0; index--) {
      const key = localStorage.key(index);
      if (key?.startsWith(prefix)) localStorage.removeItem(key);
    }
    setRevision((value) => value + 1);
  }, [cancelTransfer]);

  const openLibrary = useCallback(() => { setFeedback(""); setOpen(true); }, []);
  const clearDownload = useCallback(() => setDownload(null), []);
  const close = useCallback(() => { setOpen(false); setDownload(null); }, []);

  const onStatus = useCallback((next: RuntimeInfo | null) => {
    const previous = sessionRef.current;
    sessionRef.current = next;
    setStatus(next);
    if (!next?.authenticated || previous?.user?.id !== next.user?.id) setOnlinePdf(null);
    if (!next) {
      setOpen(true);
      setDownload(null);
      lastSync.current.at = 0;
      void cancelTransfer();
    } else if (next.suspended) {
      setOpen(false);
      setDownload(null);
      const id = previous?.user?.id ?? localStorage.getItem(LAST_VERIFIED);
      if (id) void forgetAccount(id).catch((error) => setFeedback(displayError(error)));
      localStorage.removeItem(LAST_VERIFIED);
    } else if (next.authenticated && next.user) {
      localStorage.setItem(LAST_VERIFIED, next.user.id);
    }
    if (previous?.user && next?.user?.id !== previous.user.id) void cancelTransfer();
  }, [cancelTransfer, forgetAccount]);

  const onSignOut = useCallback(async (id: string, keepDownloads: boolean) => {
    await cancelTransfer();
    localStorage.removeItem(LAST_VERIFIED);
    if (!keepDownloads) await forgetAccount(id);
  }, [cancelTransfer, forgetAccount]);

  const device = useMemo(() => ({ onStatus, onSignOut, openLibrary }), [onStatus, onSignOut, openLibrary]);

  const startTransfer = useCallback((accountId: string, candidate: SaveCandidate, includeOriginal: boolean, automatic: boolean) => {
    if (transfer.current) return Promise.resolve(false);
    const controller = new AbortController();
    if (!automatic) setFeedback("");
    setJob({ chatId: candidate.id, label: "Preparing device download…", automatic });
    const finished = (async () => {
      try {
        await storageReady();
        const owner = sessionRef.current?.user;
        if (!owner || owner.id !== accountId) throw new Error("Sign in to this account to download its studies.");
        controller.signal.throwIfAborted();
        if (!automatic) {
          // Request durable storage where supported. Android still owns quota;
          // users can clear the app's files in system settings at any time.
          void navigator.storage?.persist?.().catch(() => {});
        }
        await downloadStudy({ accountId, chatId: candidate.id, includeOriginal, signal: controller.signal,
          onProgress: (label) => setJob({ chatId: candidate.id, label, automatic }),
        });
        setRevision((value) => value + 1);
        if (!automatic) setFeedback("Saved on this device.");
        return true;
      } catch (error) {
        if (!automatic) setFeedback(controller.signal.aborted ? "Download cancelled." : displayError(error));
        return false;
      } finally {
        transfer.current = null;
        setJob(null);
      }
    })();
    transfer.current = { controller, finished, automatic };
    return finished;
  }, []);

  useEffect(() => {
    if (!account || changingAccount || status === undefined) return;
    const controller = new AbortController();
    const id = account.id;
    const run = async () => {
      if (!navigator.onLine || transfer.current || controller.signal.aborted) return;
      if (lastSync.current.accountId === id && Date.now() - lastSync.current.at < 60_000) return;
      lastSync.current = { accountId: id, at: Date.now() };
      await storageReady();
      const existing = await offlineStudies(id);
      if (controller.signal.aborted || !existing.length) return;
      const cloud = new Map((await downloadCatalog(controller.signal)).map((chat) => [chat.id, chat]));
      for (const row of existing) {
        if (controller.signal.aborted || transfer.current || sessionRef.current?.user?.id !== id) return;
        const next = cloud.get(row.chatId);
        if (next && next.updatedAt !== row.updatedAt && next.source?.status !== "importing") {
          const completed = await startTransfer(id, next, row.hasOriginal, true);
          if (!completed) break; // Reconnect/resume will retry, preserving the previous snapshot.
        }
      }
    };
    void run().catch(() => {});
    const interval = window.setInterval(() => { if (document.visibilityState === "visible") void run().catch(() => {}); }, 60_000);
    return () => { controller.abort(); window.clearInterval(interval); };
  }, [account?.id, status, startTransfer, changingAccount]);

  const switchAccount = async () => {
    if (!account || changingAccount) return;
    if (!window.confirm("Sign out of the online workspace and keep its downloads on this device? Anyone using this Android profile can open them in the device library.")) return;
    setChangingAccount(true);
    setFeedback("");
    try {
      await cancelTransfer();
      const response = await fetch("/api/auth/sign-out", {
        method: "POST", headers: { "Content-Type": "application/json" }, body: "{}",
        credentials: "same-origin", signal: AbortSignal.timeout(10_000),
      });
      if (!response.ok) throw new Error("Could not switch accounts. Try again while online.");
      await onSignOut(account.id, true);
      sessionRef.current = undefined;
      setStatus(undefined);
      close();
      setAuthVersion((value) => value + 1);
    } catch (error) { setFeedback(displayError(error)); }
    finally { setChangingAccount(false); }
  };

  const libraryVisible = !status?.suspended && (open || status === null);
  useEffect(() => {
    if (!onlinePdf) return;
    const closePdf = (event: Event) => { event.preventDefault(); setOnlinePdf(null); };
    window.addEventListener("locus-device-back", closePdf);
    return () => window.removeEventListener("locus-device-back", closePdf);
  }, [onlinePdf]);

  return (
    <div className="android-app">
      <div className="android-app__workspace" hidden={libraryVisible} inert={libraryVisible || Boolean(onlinePdf)}>
        <AuthGate key={authVersion} device={device}>
          {(runtime, signOut, refreshRuntime) => (
            <Suspense fallback={<main className="auth-screen">Opening workspace…</main>}>
              <App key={runtime.user?.id ?? runtime.mode} runtime={runtime} onSignOut={async () => {
                if (!window.confirm("Sign out and remove this account's downloads from this device?")) return;
                try { await signOut(); }
                catch (error) { window.alert(displayError(error)); }
              }} onRefreshRuntime={refreshRuntime} onOpenDeviceLibrary={openLibrary} onSaveToDevice={(chat) => {
                setDownload({ id: chat.id, title: chat.title, source: chat.source });
                openLibrary();
              }} onThemeChange={rememberTheme} onOpenOriginalPdf={(id, page) => setOnlinePdf({ url: `/api/pdf-documents/${encodeURIComponent(id)}/source`, page })} />
            </Suspense>
          )}
        </AuthGate>
      </div>
      {!libraryVisible && onlinePdf && (
        <div className="app-shell android-theme-surface android-original" data-theme={themeForAccount(account?.id)}>
          <Suspense fallback={<div className="android-original" role="status">Opening original PDF…</div>}>
            <OriginalPdf source={onlinePdf.url} initialPage={onlinePdf.page} onClose={() => setOnlinePdf(null)} />
          </Suspense>
        </div>
      )}
      {libraryVisible && <DeviceLibrary
        onlineAccount={account} connected={Boolean(status)} revision={revision} requestedDownload={download}
        themeForAccount={themeForAccount}
        job={job} busy={Boolean(job) || changingAccount} feedback={feedback}
        onClose={status ? close : undefined}
        onRetry={() => setAuthVersion((value) => value + 1)}
        onCancel={() => void cancelTransfer()}
        onDownload={async (candidate, withOriginal) => {
          if (!account) return false;
          if (transfer.current?.automatic) await cancelTransfer();
          return startTransfer(account.id, candidate, withOriginal, false);
        }}
        onClearRequest={clearDownload}
        onRemove={(ownerId, chatId) => {
          void removeOfflineStudy(ownerId, chatId).then(() => setRevision((value) => value + 1)).catch((error) => setFeedback(displayError(error)));
        }}
        onForget={(id) => void forgetAccount(id).catch((error) => setFeedback(displayError(error)))}
        onSwitch={account ? () => void switchAccount() : undefined}
        onOpenOnline={account ? (chatId, nodeId, page) => {
          const url = new URL(window.location.href);
          url.search = "";
          url.searchParams.set("chat", chatId);
          if (nodeId) url.searchParams.set("thread", nodeId);
          url.hash = page ? `page${page}` : "";
          history.pushState({}, "", url);
          close();
          window.dispatchEvent(new PopStateEvent("popstate"));
        } : undefined}
      />}
    </div>
  );
}
