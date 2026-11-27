import { BookOpen, ChevronLeft, Download, LibraryBig, RefreshCw, Trash2, WifiOff, X } from "lucide-react";
import { useCallback, useEffect, useMemo, useState } from "react";
import { InlineMath } from "../components/MathText";
import type { ChatTree } from "../types";
import { downloadCatalog } from "./downloadStudy";
import { deviceAccounts, offlineStudies, readOfflinePack, type DeviceAccount, type OfflinePack, type OfflineStudy } from "./offlineStore";
import { OfflineReader } from "./OfflineReader";

export type SaveCandidate = Pick<ChatTree, "id" | "title" | "source">;
export type DeviceJob = { label: string; chatId: string; automatic: boolean };

export function DeviceLibrary({
  onlineAccount, connected, revision, requestedDownload, job, feedback, busy, onClose, onRetry, onCancel,
  onDownload, onClearRequest, onRemove, onForget, onSwitch, onOpenOnline, themeForAccount,
}: {
  onlineAccount?: DeviceAccount;
  themeForAccount: (accountId?: string) => "light" | "dark";
  connected: boolean;
  revision: number;
  requestedDownload: SaveCandidate | null;
  job: DeviceJob | null;
  busy: boolean;
  feedback: string;
  onClose?: () => void;
  onRetry: () => void;
  onCancel: () => void;
  onDownload: (candidate: SaveCandidate, withOriginal: boolean) => Promise<boolean>;
  onClearRequest: () => void;
  onRemove: (accountId: string, chatId: string) => void;
  onForget: (accountId: string) => void;
  onSwitch?: () => void;
  onOpenOnline?: (chatId: string, nodeId: string, page?: number) => void;
}) {
  const [accounts, setAccounts] = useState<DeviceAccount[]>([]);
  const [selected, setSelected] = useState(onlineAccount?.id ?? "");
  const account = accounts.find(({ id }) => id === selected) ?? (onlineAccount?.id === selected ? onlineAccount : undefined);
  const [savedResult, setSavedResult] = useState<{ accountId: string; rows: OfflineStudy[] }>({ accountId: "", rows: [] });
  const saved = savedResult.accountId === selected ? savedResult.rows : EMPTY_STUDIES;
  const [catalog, setCatalog] = useState<ChatTree[] | null>(null);
  const [catalogVisible, setCatalogVisible] = useState(false);
  const [error, setError] = useState("");
  const [query, setQuery] = useState("");
  const [pack, setPack] = useState<OfflinePack>();
  const [candidate, setCandidate] = useState<SaveCandidate | null>(requestedDownload);
  const [includeOriginal, setIncludeOriginal] = useState(false);
  const canDownload = Boolean(onlineAccount && selected === onlineAccount.id);

  useEffect(() => {
    let live = true;
    void deviceAccounts().then((profiles) => {
      if (!live) return;
      setAccounts(profiles);
      setSelected((current) => {
        if (current && profiles.some((profile) => profile.id === current)) return current;
        return onlineAccount?.id ?? (profiles.length === 1 ? profiles[0].id : "");
      });
    }).catch(() => { if (live) setError("Could not open device storage."); });
    return () => { live = false; };
  }, [revision, onlineAccount?.id]);

  useEffect(() => {
    if (!requestedDownload || !onlineAccount) return;
    setSelected(onlineAccount.id);
    setIncludeOriginal(false);
    setCandidate(requestedDownload);
    setPack(undefined);
  }, [requestedDownload, onlineAccount?.id]);

  useEffect(() => {
    let live = true;
    if (selected) void offlineStudies(selected).then((rows) => {
      if (live) setSavedResult({ accountId: selected, rows });
    }).catch(() => { if (live) setError("Could not list saved studies."); });
    return () => { live = false; };
  }, [revision, selected]);

  useEffect(() => {
    setCatalog(null);
    if (!catalogVisible || !canDownload) return;
    const controller = new AbortController();
    void downloadCatalog(controller.signal).then((rows) => {
      if (!controller.signal.aborted) setCatalog(rows);
    }).catch((reason) => { if (!controller.signal.aborted) setError(reason.message); });
    return () => controller.abort();
  }, [catalogVisible, canDownload, revision]);

  const closeReader = useCallback(() => setPack(undefined), []);
  const closeCandidate = useCallback(() => { setCandidate(null); onClearRequest(); }, [onClearRequest]);
  useEffect(() => {
    if (pack) return; // The reader handles native back at the deeper levels.
    const back = (event: Event) => {
      if (candidate && !busy) { event.preventDefault(); closeCandidate(); }
      else if (onClose && !busy) { event.preventDefault(); onClose(); }
    };
    window.addEventListener("locus-device-back", back);
    return () => window.removeEventListener("locus-device-back", back);
  }, [busy, candidate, closeCandidate, onClose, pack]);

  const savedById = useMemo(() => new Map(saved.map((row) => [row.chatId, row])), [saved]);
  const normalized = query.trim().toLocaleLowerCase();
  const matches = (title: string) => title.toLocaleLowerCase().includes(normalized);
  const onlineRows = catalog?.filter((chat) => !savedById.has(chat.id) && matches(chat.title));
  const theme = themeForAccount(account?.id);
  if (pack && pack.summary.accountId === selected && account) {
    return <OfflineReader key={pack.summary.packId} pack={pack} theme={theme} onClose={closeReader} onOpenOnline={canDownload ? onOpenOnline : undefined} />;
  }

  return (
    <section className="android-library app-shell android-theme-surface" data-theme={theme} aria-label="Device library">
      <header className="android-library__bar">
        {onClose && <button type="button" onClick={onClose}><ChevronLeft size={17} /> {onlineAccount ? "Workspace" : "Sign in"}</button>}
        <h1><LibraryBig size={18} /> Device library</h1>
        {!connected && <button type="button" onClick={onRetry}><RefreshCw size={15} /> Retry</button>}
      </header>
      <div className="android-library__body">
        {!connected && <p className="android-library__status"><WifiOff size={16} /> Offline · Only downloaded studies are available.</p>}
        {(accounts.length > 0 || onlineAccount) && (
          <label className="android-library__account">
            Account
            <select value={selected} onChange={(event) => { setSelected(event.target.value); setError(""); closeCandidate(); }}>
              {!selected && <option value="">Choose an account</option>}
              {onlineAccount && !accounts.some((item) => item.id === onlineAccount.id) && <option value={onlineAccount.id}>{onlineAccount.email}</option>}
              {accounts.map((item) => <option key={item.id} value={item.id}>{item.name ? `${item.name} · ` : ""}{item.email}</option>)}
            </select>
          </label>
        )}
        {!accounts.length && !onlineAccount && <p>Sign in online and save a study to make it available on this device.</p>}
        {job && <div className="android-library__job" role="status"><RefreshCw size={15} className="spin" /> {job.label} <button type="button" onClick={onCancel}>Cancel</button></div>}
        {feedback && <p role="status">{feedback}</p>}
        {error && <p className="android-library__error" role="alert">{error}</p>}
        {account && <>
          <div className="android-library__tools">
            <input type="search" aria-label="Filter studies" placeholder="Filter by title" value={query} onChange={(event) => setQuery(event.target.value)} />
            {canDownload && <button type="button" onClick={() => setCatalogVisible(!catalogVisible)}><Download size={15} /> {catalogVisible ? "Hide online studies" : "Add studies"}</button>}
          </div>
          <h2>Downloaded studies</h2>
          {saved.length === 0 && <p>Nothing downloaded for this account yet.</p>}
          <ul className="android-library__rows">
            {saved.filter((row) => matches(row.title)).map((row) => (
              <li key={row.chatId}>
                <button type="button" className="android-library__title" onClick={() => {
                  const owner = selected;
                  setError("");
                  void readOfflinePack(owner, row.chatId).then((item) => {
                    if (!item) throw new Error("This study is no longer saved.");
                    setPack(item);
                  }).catch((reason) => setError(reason.message));
                }}><BookOpen size={16} /><span><InlineMath source={row.title} /><small>{row.kind === "pdf" ? "Book" : "Chat"}{row.hasOriginal ? " · Original PDF" : ""} · {new Date(row.downloadedAt).toLocaleDateString()}</small></span></button>
                {canDownload && row.kind === "pdf" && !row.hasOriginal && <button type="button" aria-label="Add original PDF" onClick={() => {
                  setIncludeOriginal(true);
                  setCandidate({ id: row.chatId, title: row.title });
                }}><Download size={16} /></button>}
                <button type="button" aria-label="Remove download" disabled={job?.chatId === row.chatId} onClick={() => {
                  if (window.confirm("Remove this download? The online study is unchanged.")) onRemove(selected, row.chatId);
                }}><Trash2 size={16} /></button>
              </li>
            ))}
          </ul>
          {!!saved.length && !saved.some((item) => matches(item.title)) && <p>No matching downloads.</p>}
          {canDownload && catalogVisible && <>
            <h2>Available online</h2>
            {!onlineRows && !error && <p>Loading study list…</p>}
            {onlineRows?.length === 0 && <p>No matching studies to download.</p>}
            <ul className="android-library__rows">
              {onlineRows?.map((chat) => (
                <li key={chat.id}>
                  <span className="android-library__title"><BookOpen size={16} /><InlineMath source={chat.title} /></span>
                  <button type="button" disabled={chat.source?.status === "importing"} onClick={() => { setCandidate(chat); setIncludeOriginal(false); }}><Download size={15} /> {chat.source?.status === "importing" ? "Importing…" : "Save"}</button>
                </li>
              ))}
            </ul>
          </>}
          <footer className="android-library__actions">
            {onSwitch && <button type="button" disabled={busy} onClick={onSwitch}>Switch online account</button>}
            <button type="button" disabled={busy} onClick={() => {
              if (window.confirm(`Remove ${account.email} and all its downloads from this device?`)) onForget(account.id);
            }}>Forget offline account</button>
          </footer>
        </>}
      </div>
      {candidate && canDownload && <div className="android-library__backdrop">
        <section className="android-library__dialog" role="dialog" aria-modal="true" aria-label="Save study to device">
          <header><h2>Save to device</h2><button type="button" aria-label="Close download options" onClick={closeCandidate}><X size={17} /></button></header>
          <p><InlineMath source={candidate.title} /></p>
          <p>The downloaded study is readable on this device without an internet connection.</p>
          {candidate.source?.status === "ready" && !savedById.get(candidate.id)?.hasOriginal && <label>
            <input type="checkbox" checked={includeOriginal} onChange={(event) => setIncludeOriginal(event.target.checked)} /> Also save the original PDF (extra storage)
          </label>}
          {job?.chatId === candidate.id && <p role="status">{job.label}</p>}
          {feedback && <p role="status">{feedback}</p>}
          <footer>
            {job?.chatId === candidate.id && <button type="button" onClick={onCancel}>Cancel download</button>}
            <button type="button" className="android-library__primary" disabled={busy} onClick={() => {
              void onDownload(candidate, includeOriginal).then((ok) => { if (ok) closeCandidate(); });
            }}><Download size={16} /> {savedById.has(candidate.id) ? "Update download" : "Download"}</button>
          </footer>
        </section>
      </div>}
    </section>
  );
}

const EMPTY_STUDIES: OfflineStudy[] = [];
