import { BookOpen, ChevronLeft, GitBranch, LockKeyhole } from "lucide-react";
import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { LocalMarkdownImages } from "../components/MarkdownMessage";
import { InlineMath } from "../components/MathText";
import { SharedBranchTree, SharedDefinition } from "../components/SharedChatView";
import { ThreadView } from "../components/ThreadView";
import type { InlineDefinition, SelectionDraft } from "../types";
import { holdStudy, ORIGINAL_PDF } from "./downloadStudy";
import { readOfflineAsset, type OfflinePack } from "./offlineStore";

const OriginalPdf = lazy(() => import("./OriginalPdf"));
const NOOP = () => undefined;

export function OfflineReader({ pack, theme, onClose, onOpenOnline }: {
  pack: OfflinePack;
  theme: "light" | "dark";
  onClose: () => void;
  onOpenOnline?: (chatId: string, nodeId: string, page?: number) => void;
}) {
  const { chat, summary } = pack;
  const [nodeId, setNodeId] = useState(chat.rootId);
  const [contentsOpen, setContentsOpen] = useState(false);
  const [searchHost, setSearchHost] = useState<HTMLDivElement | null>(null);
  const [definition, setDefinition] = useState<{
    value: InlineDefinition;
    rect: SelectionDraft["rect"];
    getAnchorRect?: () => SelectionDraft["rect"];
  } | null>(null);
  const [original, setOriginal] = useState<Blob>();
  const [originalError, setOriginalError] = useState("");
  const node = chat.nodes[nodeId];
  const pageKey = `locus.android.page:${summary.accountId}:${summary.chatId}`;
  const currentPage = useRef(Number(localStorage.getItem(pageKey)) || chat.source?.pageStart || 1);
  const initialPage = currentPage.current;
  const onPageChange = useCallback((page: number) => {
    currentPage.current = page;
    try { localStorage.setItem(pageKey, String(page)); } catch { /* Reader still works without bookmarks. */ }
  }, [pageKey]);
  const assets = useMemo(() => new Set(pack.assets), [pack.assets]);
  const resolveImage = useCallback(async (url: string) => {
    const candidate = new URL(url, window.location.origin);
    return candidate.origin === window.location.origin && assets.has(candidate.pathname)
      ? readOfflineAsset(summary, candidate.pathname) : undefined;
  }, [assets, summary]);

  useEffect(() => holdStudy(summary), [summary]);

  const openNode = useCallback((id: string) => {
    if (!chat.nodes[id]) return;
    setNodeId(id);
    setDefinition(null);
    setContentsOpen(false);
  }, [chat.nodes]);

  useEffect(() => {
    const back = (event: Event) => {
      if (event.defaultPrevented) return;
      event.preventDefault();
      if (original) setOriginal(undefined);
      else if (definition) setDefinition(null);
      else if (contentsOpen) setContentsOpen(false);
      else if (node.parentId) openNode(node.parentId);
      else onClose();
    };
    window.addEventListener("locus-device-back", back);
    return () => window.removeEventListener("locus-device-back", back);
  }, [contentsOpen, definition, node.parentId, onClose, openNode, original]);

  return (
    <section className="android-reader app-shell android-theme-surface" data-theme={theme}>
      <header className="android-library__bar">
        <button type="button" onClick={onClose}><ChevronLeft size={17} /> Library</button>
        <h1><InlineMath source={chat.title} /></h1>
        <div ref={setSearchHost} />
        {Object.keys(chat.nodes).length > 1 && (
          <button type="button" aria-label="Browse branches" aria-expanded={contentsOpen} onClick={() => setContentsOpen(!contentsOpen)}><GitBranch size={17} /></button>
        )}
      </header>
      <div className="android-reader__status">
        <span><LockKeyhole size={12} /> On this device · Read only</span>
        {onOpenOnline && <button type="button" onClick={() => onOpenOnline(chat.id, nodeId, nodeId === chat.rootId && chat.source ? currentPage.current : undefined)}>Open online</button>}
        {summary.hasOriginal && <button type="button" onClick={() => {
          setOriginalError("");
          void readOfflineAsset(summary, ORIGINAL_PDF).then((blob) => {
            if (!blob) throw new Error("Original PDF not found on this device.");
            setOriginal(blob);
          }).catch((error) => setOriginalError(error instanceof Error ? error.message : "Could not open the original PDF."));
        }}><BookOpen size={13} /> Original PDF</button>}
      </div>
      {originalError && <p className="android-library__error" role="alert">{originalError}</p>}
      {node.parentId && (
        <div className="android-reader__branch">
          <button type="button" onClick={() => openNode(node.parentId!)}><ChevronLeft size={14} /> Parent</button>
          <InlineMath source={node.title} />
        </div>
      )}
      {contentsOpen && (
        <nav className="android-reader__contents" aria-label="Branches">
          <button type="button" onClick={() => openNode(chat.rootId)}><BookOpen size={14} /> Main thread</button>
          <SharedBranchTree chat={chat} parentId={chat.rootId} activeId={nodeId} onOpen={openNode} />
        </nav>
      )}
      <LocalMarkdownImages.Provider value={resolveImage}>
        <ThreadView
          key={nodeId}
          readOnly
          offlineBook={summary.kind === "pdf" ? pack : undefined}
          initialPdfPage={initialPage}
          onPdfPageChange={onPageChange}
          searchButtonHost={searchHost}
          chat={chat}
          node={node}
          onSelect={NOOP}
          onOpenElaboration={openNode}
          onOpenDefinition={(id, rect, getAnchorRect) => {
            const value = node.definitions?.find((item) => item.id === id);
            if (value?.content) setDefinition({ value, rect, getAnchorRect });
          }}
          onGenerateVisualization={NOOP}
          onFixVisualization={NOOP}
          onCompileVisualization={NOOP}
          onStopVisualization={NOOP}
          onDeleteVisualization={NOOP}
          onGenerateInlineElaboration={NOOP}
          onStopInlineElaboration={NOOP}
          onDeleteInlineElaboration={NOOP}
          onElaborateFurther={NOOP}
          onSend={NOOP}
          onStop={NOOP}
          onEditMessage={NOOP}
          onEditSource={NOOP}
          onEditAssistant={NOOP}
          onRevertSourceEdit={NOOP}
          onRegenerateResponse={NOOP}
          onSwitchMessageRevision={NOOP}
          onSwitchResponseRevision={NOOP}
          onSwitchAssistantEdit={NOOP}
          provider="openai"
          model=""
          onModelChange={NOOP}
          reasoningEffort="none"
          onReasoningEffortChange={NOOP}
          sendShortcut="enter"
        />
      </LocalMarkdownImages.Provider>
      {definition && <SharedDefinition definition={definition.value} rect={definition.rect} getAnchorRect={definition.getAnchorRect} onClose={() => setDefinition(null)} />}
      {original && (
        <Suspense fallback={<div className="android-original" role="status">Opening original PDF…</div>}>
          <OriginalPdf source={original} initialPage={currentPage.current} onClose={() => setOriginal(undefined)} />
        </Suspense>
      )}
    </section>
  );
}
