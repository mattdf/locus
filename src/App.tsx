import {
  ArrowDown,
  ArrowUp,
  Activity,
  Archive,
  BookOpen,
  BookOpenText,
  ChartNoAxesCombined,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  CornerDownLeft,
  CornerUpRight,
  Copy,
  Download,
  FileInput,
  Folder,
  FolderInput,
  GitBranch,
  Hash,
  KeyRound,
  Link2,
  LoaderCircle,
  LogOut,
  Map as MapIcon,
  Menu,
  Maximize2,
  Minimize2,
  Moon,
  MoreHorizontal,
  PanelLeftClose,
  Pencil,
  Pin,
  Plus,
  Quote,
  RotateCcw,
  Search,
  Share2,
  ServerCog,
  Settings2,
  ShieldCheck,
  SlidersHorizontal,
  Sparkles,
  Sun,
  Trash2,
  Upload,
  UserRound,
  X,
} from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import type {
  CSSProperties,
  KeyboardEvent as ReactKeyboardEvent,
  PointerEvent as ReactPointerEvent,
} from "react";
import { Composer } from "./components/Composer";
import { AdminAccountsModal } from "./components/AdminAccountsModal";
import { AccountSettingsModal } from "./components/AccountSettingsModal";
import { UsageSettingsModal } from "./components/UsageSettingsModal";
import {
  ShareCreatedModal,
  SharedChatsModal,
  type SharedChatSummary,
} from "./components/SharedChatsModal";
import { InlineMath, MathBlock } from "./components/MathText";
import { ModelPicker } from "./components/ModelPicker";
import { ThreadView } from "./components/ThreadView";
import { useAnchoredPopover } from "./components/useAnchoredPopover";
import { ProviderManagementView } from "./components/ProviderManagementView";
import { SaveFailureModal } from "./components/SaveFailureModal";
import {
  StudyToolsPanel,
  type StudyToolsNavigation,
  type StudyToolsTab,
} from "./components/StudyToolsPanel";
import { PromptProfilesModal } from "./components/PromptProfilesModal";
import {
  RecoveryCenterModal,
  RecoveryFoundModal,
  WorkspaceConflictModal,
} from "./components/RecoveryModals";
import { StudyExportModal } from "./components/StudyExportModal";
import {
  SourceRewriteModal,
  type SourceRewriteMode,
} from "./components/SourceRewriteModal";
import {
  cloneChatForImport,
  downloadChatExport,
  downloadWorkspaceRecovery,
  makeChatExport,
  parseChatImport,
  type ParsedChatImport,
} from "./lib/chatTransfer";
import { markdownBlockquote } from "./lib/markdown";
import {
  annotationAnchor,
  moveAnnotation,
} from "./lib/annotations";
import {
  anchorForSelection,
  anchorFromReplacementRange,
  containingMarkdownSection,
  createPositionMapper,
  markdownBlockRanges,
  parseMarkedRewrite,
  remapAnchor,
  resolveAnchorRange,
  type SourceRange,
} from "./lib/sourceEditing";
import { generationDetails } from "./lib/generation";
import {
  annotationIntegrity,
  workspaceJobs,
  type AnnotationIntegrityItem,
  type StudySearchResult,
  type WorkspaceJob,
} from "./lib/study";
import {
  archiveRecoverySnapshot,
  clearRecoveryDraft,
  deleteRecoverySnapshot,
  listRecoverySnapshots,
  readRecoveryDraft,
  writeRecoveryDraft,
  type RecoveryRecord,
} from "./lib/recovery";
import {
  annotationSnapshots,
  applyAnnotationSnapshots,
  materializeAnnotationSnapshots,
  type AssistantAnnotationKind,
  type AssistantAnnotationRef,
} from "./lib/assistantEdits";
import { applyMarkdownShortcut, isSendShortcut } from "./lib/textarea";
import {
  visualizationEngine,
  visualizationEngineLabel,
  visualizationSource,
} from "./lib/visualization";
import {
  activeEditContent,
  childThreads,
  contextBeforeMessage,
  makeMessage,
  messagesForNode,
  newId,
  threadPath,
  timestamp,
  titleFrom,
  treeDepth,
} from "./lib/tree";
import {
  contextForAnchoredRequest,
  tokenContextWindowForAnchor,
  tokenContextWindowForRange,
} from "./lib/tokenContext";
import { workspaceSyncChanges } from "./lib/workspaceSync";
import type {
  AnnotationTarget,
  AssistantEditGroup,
  ChatCategory,
  ChatTree,
  GenerationMetrics,
  HighlightAnchor,
  InlineDefinition,
  InlineElaboration,
  InlineVisualization,
  Message,
  MessageRevisionGroup,
  ResponseRevisionGroup,
  ProviderConnectionSummary,
  ProviderKind,
  ProviderModelOption,
  PromptProfilePurpose,
  PdfChatSource,
  PdfImportProgress,
  PdfImportStage,
  PdfPageFurniture,
  ReasoningEffort,
  SelectionDraft,
  SelectionAction,
  SourceEditUndo,
  ThreadNode,
  VisualizationContextScope,
  VisualizationEngine,
  WorkspaceState,
} from "./types";
import {
  DEFAULT_DEFINITION_MODELS,
  DEFAULT_LOCAL_BASE_URL,
  DEFAULT_PROVIDER_MODELS,
  DEFAULT_VISUALIZATION_MODELS,
  compatibleReasoningEffort,
} from "./lib/providers";
import type { RuntimeInfo } from "./runtime";

const UNCATEGORIZED_CATEGORY_ID = "__uncategorized__";
const PDF_IMPORT_STAGES = new Set<PdfImportStage>([
  "queued",
  "preparing",
  "ocr",
  "mistral",
  "exporting",
  "images",
  "repair",
  "assembling",
  "completed",
  "failed",
]);
const SELECTION_ACTION_OPTIONS = [
  { id: "define", label: "Define" },
  { id: "visualize", label: "Visualize" },
  { id: "rewrite", label: "Rewrite" },
  { id: "elaborate", label: "Elaborate" },
  { id: "quote", label: "Quote" },
  { id: "copy", label: "Copy" },
] as const;

function normalizedMobileSelectionActions(
  actions: readonly SelectionAction[] | undefined,
): SelectionAction[] {
  const allowed = new Set<SelectionAction>(
    SELECTION_ACTION_OPTIONS.map((option) => option.id),
  );
  const normalized: SelectionAction[] = [];
  for (const action of actions ?? []) {
    const candidate = action === "elaborate-inline" ? "elaborate" : action;
    if (allowed.has(candidate) && !normalized.includes(candidate)) {
      normalized.push(candidate);
    }
  }
  for (const fallback of ["define", "elaborate", "rewrite"] as SelectionAction[]) {
    if (!normalized.includes(fallback)) normalized.push(fallback);
  }
  return normalized.slice(0, 3);
}

const DEFAULT_STATE: WorkspaceState = {
  version: 1,
  categories: [],
  chats: [],
  activeChatId: null,
  settings: {
    provider: "openai",
    definitionProvider: "openai",
    visualizationProvider: "openai",
    rewriteProvider: "openai",
    providerModels: { ...DEFAULT_PROVIDER_MODELS },
    definitionModels: { ...DEFAULT_DEFINITION_MODELS },
    visualizationModels: { ...DEFAULT_VISUALIZATION_MODELS },
    rewriteModels: { ...DEFAULT_PROVIDER_MODELS },
    definitionReasoningEfforts: { openai: "medium", openrouter: "medium", anthropic: "medium", kimi: "medium", glm: "medium", minimax: "medium", deepseek: "high", qwen: "medium", custom: "medium" },
    visualizationReasoningEfforts: { openai: "high", openrouter: "high", anthropic: "high", kimi: "high", glm: "high", minimax: "high", deepseek: "max", qwen: "high", custom: "medium" },
    rewriteReasoningEfforts: { openai: "high", openrouter: "high", anthropic: "high", kimi: "high", glm: "high", minimax: "high", deepseek: "max", qwen: "high", custom: "medium" },
    localBaseUrl: DEFAULT_LOCAL_BASE_URL,
    model: "gpt-5.6-sol",
    reasoningEffort: "max",
    maxOutputTokens: 50_000,
    customInstructions: "",
    focusDrawerWidth: 440,
    sidebarCollapsed: false,
    collapsedCategoryIds: [],
    theme: "light",
    textScale: 100,
    sendShortcut: "enter",
    mobileSelectionActions: ["define", "elaborate", "rewrite"],
    promptProfiles: [],
    promptProfileAssignments: {},
  },
};

interface ApiError {
  error?: string;
  requestId?: string;
}

function saveFailureMessage(error: unknown): string {
  if (typeof navigator !== "undefined" && !navigator.onLine) {
    return "The browser is offline. Reconnect, then retry the save.";
  }
  if (error instanceof Error && error.message.trim()) return error.message;
  return "The workspace could not be saved for an unknown reason.";
}

async function writeTextToClipboard(value: string): Promise<void> {
  if (navigator.clipboard?.writeText) {
    try {
      await navigator.clipboard.writeText(value);
      return;
    } catch {
      // Fall through for older mobile browsers and restricted clipboard contexts.
    }
  }
  const fallback = document.createElement("textarea");
  fallback.value = value;
  fallback.setAttribute("readonly", "");
  fallback.style.cssText =
    "position:fixed;left:-10000px;top:0;width:1px;height:1px;opacity:0";
  document.body.appendChild(fallback);
  fallback.select();
  const copied = document.execCommand("copy");
  fallback.remove();
  if (!copied) throw new Error("Clipboard access was denied");
}

function providerForPromptPurpose(
  settings: WorkspaceState["settings"],
  purpose: PromptProfilePurpose,
): string {
  if (purpose === "definition") return settings.definitionProvider;
  if (purpose === "visualization") return settings.visualizationProvider;
  if (purpose === "rewrite") return settings.rewriteProvider;
  return settings.provider;
}

function instructionsForPurpose(
  settings: WorkspaceState["settings"],
  purpose: PromptProfilePurpose,
): string {
  const provider = providerForPromptPurpose(settings, purpose);
  const profileId = settings.promptProfileAssignments[purpose]?.[provider];
  const profile = settings.promptProfiles.find((candidate) => candidate.id === profileId);
  return [
    settings.customInstructions.trim(),
    profile?.instructions.trim()
      ? `<active_prompt_profile name="${profile.name.replace(/"/g, "&quot;")}">\n${profile.instructions.trim()}\n</active_prompt_profile>`
      : "",
  ]
    .filter(Boolean)
    .join("\n\n");
}

function workspaceContentSignature(workspace: WorkspaceState): string {
  return JSON.stringify({ ...workspace, activeChatId: null });
}

interface GenerationResult {
  content: string;
  stopped: boolean;
  generation: GenerationMetrics;
}

interface GenerationStatusSnapshot {
  id: string;
  status: "running" | "completed" | "stopped" | "failed";
  content: string;
  generation?: GenerationMetrics;
  error?: string;
}

interface VisualizationCompileResult {
  svg: string;
  log: string;
  durationMs: number;
  source?: string;
}

type VisualizationFollowup =
  | { kind: "repair"; source: string; diagnostic: string }
  | { kind: "revision"; source: string; instruction: string };

class VisualizationCompileError extends Error {
  constructor(message: string, readonly log = "") {
    super(message);
  }
}

class GenerationStreamError extends Error {
  constructor(message: string, readonly generation: GenerationMetrics) {
    super(message);
  }
}

class GenerationStatusHttpError extends Error {
  constructor(message: string, readonly status: number) {
    super(message);
  }
}

class WorkspaceSaveConflictError extends Error {}

interface PendingGeneration {
  kind: "message" | "definition" | "visualization" | "inline-elaboration";
  chatId: string;
  nodeId: string;
  assistantId: string;
  requestId: string;
}

interface ViewLocation {
  chatId: string | null;
  nodeId: string | null;
  maximized: boolean;
}

interface ThreadScrollRequest {
  id: string;
  nodeId: string;
  anchor: HighlightAnchor;
}

interface HostedWorkspaceResponse {
  state: WorkspaceState;
  revision: number;
}

function isChatLoaded(chat: ChatTree | null | undefined): boolean {
  return Boolean(chat?.rootId && chat.nodes?.[chat.rootId]);
}

function chatWithIndexMetadata(chat: ChatTree, indexEntry: ChatTree): ChatTree {
  return {
    ...chat,
    title: indexEntry.title,
    pinned: indexEntry.pinned,
    categoryId: indexEntry.categoryId,
    createdAt: indexEntry.createdAt,
    updatedAt: indexEntry.updatedAt,
    branchCount: undefined,
  };
}

async function fetchWorkspaceIndex(
  mode: "local" | "hosted",
): Promise<HostedWorkspaceResponse> {
  const response = await fetch(
    mode === "hosted" ? "/api/workspace/index" : "/api/state/index",
    { credentials: "same-origin", cache: "no-store" },
  );
  if (!response.ok) throw new Error("Could not load your workspace");
  return (await response.json()) as HostedWorkspaceResponse;
}

async function fetchWorkspaceChat(
  mode: "local" | "hosted",
  chatId: string,
): Promise<ChatTree> {
  const prefix = mode === "hosted" ? "/api/workspace/chats/" : "/api/state/chats/";
  const response = await fetch(`${prefix}${encodeURIComponent(chatId)}`, {
    credentials: "same-origin",
    cache: "no-store",
  });
  const payload = (await response.json().catch(() => ({}))) as {
    chat?: ChatTree;
    error?: string;
  };
  if (!response.ok || !payload.chat || !isChatLoaded(payload.chat)) {
    throw new Error(payload.error || "Could not load this chat");
  }
  return payload.chat;
}

function mergeLoadedChatsIntoIndex(
  indexState: WorkspaceState,
  loadedState: WorkspaceState | null,
  requiredChat?: ChatTree,
): WorkspaceState {
  const loaded = new Map<string, ChatTree>();
  for (const chat of loadedState?.chats ?? []) {
    if (isChatLoaded(chat)) loaded.set(chat.id, chat);
  }
  if (requiredChat) loaded.set(requiredChat.id, requiredChat);
  return {
    ...indexState,
    chats: indexState.chats.map((entry) => {
      const full = loaded.get(entry.id);
      return full ? chatWithIndexMetadata(full, entry) : entry;
    }),
  };
}

interface WorkspaceConflictState {
  chatId: string;
  localChat: ChatTree;
  remoteState: WorkspaceState;
  remoteRevision: number;
}

type SourceAnnotationKind = AssistantAnnotationKind;

interface SourceAnnotationRef extends AssistantAnnotationRef {
  key: string;
  markerId: string;
  kind: SourceAnnotationKind;
  id: string;
  anchor: HighlightAnchor;
}

interface SourceRewriteState {
  chatId: string;
  nodeId: string;
  messageId: string;
  targetRole: "source" | "assistant" | "inline-elaboration";
  start: number;
  end: number;
  documentContent: string;
  original: string;
  initialMode: SourceRewriteMode;
  wholeDocument: boolean;
  proposed: string | null;
  markerRanges: Record<string, SourceRange>;
  generating: boolean;
  reviewCount: number;
  requestId?: string;
  error: string;
}

interface AnnotationMenuState {
  chatId: string;
  nodeId: string;
  target: AnnotationTarget;
  anchor: HighlightAnchor;
  left: number;
  top: number;
}

interface AnnotationMoveState {
  chatId: string;
  nodeId: string;
  target: AnnotationTarget;
  originalAnchor: HighlightAnchor;
  candidate?: SelectionDraft;
  error: string;
}

function readViewLocation(): ViewLocation {
  const params = new URLSearchParams(window.location.search);
  return {
    chatId: params.get("chat"),
    nodeId: params.get("thread"),
    maximized: params.get("view") === "focus",
  };
}

function readPdfPageAnchor(): number | null {
  const match = /^#page(\d+)$/.exec(window.location.hash);
  if (!match) return null;
  const page = Number(match[1]);
  return Number.isSafeInteger(page) && page > 0 ? page : null;
}

function replacePdfPageAnchor(page: number): void {
  if (!Number.isSafeInteger(page) || page < 1) return;
  const hash = `#page${page}`;
  if (window.location.hash === hash) return;
  const url = `${window.location.pathname}${window.location.search}${hash}`;
  window.history.replaceState(
    { ...(window.history.state ?? {}), pdfPage: page },
    "",
    url,
  );
}

function viewUrl(chat: ChatTree | null, nodeId: string | null, maximized: boolean): string {
  const params = new URLSearchParams();
  if (chat) {
    params.set("chat", chat.id);
    if (nodeId && nodeId !== chat.rootId && chat.nodes[nodeId]) {
      params.set("thread", nodeId);
      if (maximized) params.set("view", "focus");
    }
  }
  const query = params.toString();
  return `${window.location.pathname}${query ? `?${query}` : ""}`;
}

function assistantMessageById(node: ThreadNode, assistantId: string): Message | undefined {
  const direct = node.messages.find((message) => message.id === assistantId);
  if (direct) return direct;
  for (const group of Object.values(node.messageRevisions ?? {})) {
    const variant = group.variants.find(
      (candidate) => candidate.assistantMessage.id === assistantId,
    );
    if (variant) return variant.assistantMessage;
  }
  for (const group of Object.values(node.responseRevisions ?? {})) {
    const response = group.responses.find((candidate) => candidate.id === assistantId);
    if (response) return response;
  }
  return undefined;
}

function pendingGenerations(workspace: WorkspaceState): PendingGeneration[] {
  const pending = new Map<string, PendingGeneration>();
  workspace.chats.forEach((chat) => {
    Object.values(chat.nodes).forEach((node) => {
      const messages = [
        ...node.messages,
        ...Object.values(node.messageRevisions ?? {}).flatMap((group) =>
          group.variants.map((variant) => variant.assistantMessage),
        ),
        ...Object.values(node.responseRevisions ?? {}).flatMap((group) =>
          group.responses,
        ),
      ];
      messages.forEach((message) => {
        if (message.role !== "assistant" || !message.pending || !message.requestId) return;
        pending.set(message.id, {
          kind: "message",
          chatId: chat.id,
          nodeId: node.id,
          assistantId: message.id,
          requestId: message.requestId,
        });
      });
      (node.definitions ?? []).forEach((definition) => {
        if (!definition.pending || !definition.requestId) return;
        pending.set(`definition:${definition.id}`, {
          kind: "definition",
          chatId: chat.id,
          nodeId: node.id,
          assistantId: definition.id,
          requestId: definition.requestId,
        });
      });
      (node.visualizations ?? []).forEach((visualization) => {
        if (visualization.status !== "generating" || !visualization.requestId) return;
        pending.set(`visualization:${visualization.id}`, {
          kind: "visualization",
          chatId: chat.id,
          nodeId: node.id,
          assistantId: visualization.id,
          requestId: visualization.requestId,
        });
      });
      (node.inlineElaborations ?? []).forEach((elaboration) => {
        if (!elaboration.pending || !elaboration.requestId) return;
        pending.set(`inline-elaboration:${elaboration.id}`, {
          kind: "inline-elaboration",
          chatId: chat.id,
          nodeId: node.id,
          assistantId: elaboration.id,
          requestId: elaboration.requestId,
        });
      });
    });
  });
  return [...pending.values()];
}

function makePendingAssistant(): Message & { requestId: string } {
  return {
    ...makeMessage("assistant", ""),
    pending: true,
    requestId: newId(),
  };
}

function branchSubtreeIds(chat: ChatTree, nodeId: string): string[] {
  const childrenByParent = new Map<string, string[]>();
  Object.values(chat.nodes).forEach((node) => {
    if (!node.parentId) return;
    const siblings = childrenByParent.get(node.parentId) ?? [];
    siblings.push(node.id);
    childrenByParent.set(node.parentId, siblings);
  });

  const subtree: string[] = [];
  const pending = [nodeId];
  const seen = new Set<string>();
  while (pending.length) {
    const currentId = pending.pop();
    if (!currentId || seen.has(currentId) || !chat.nodes[currentId]) continue;
    seen.add(currentId);
    subtree.push(currentId);
    pending.push(...(childrenByParent.get(currentId) ?? []));
  }
  return subtree;
}

function anchorFromDraft(selection: SelectionDraft): HighlightAnchor {
  return {
    sourceNodeId: selection.sourceNodeId,
    sourceMessageId: selection.sourceMessageId,
    quote: selection.quote,
    blockIndex: selection.blockIndex,
    start: selection.start,
    end: selection.end,
    prefix: selection.prefix,
    suffix: selection.suffix,
    status: selection.status,
  };
}

function annotationLabel(kind: AnnotationTarget["kind"]): string {
  if (kind === "branch") return "branch";
  if (kind === "definition") return "definition";
  if (kind === "visualization") return "visualization";
  return "inline elaboration";
}

function visualizationContextContent(
  content: string,
  anchor: HighlightAnchor,
  scope: VisualizationContextScope,
): string {
  if (scope === "selection") return "";
  if (scope === "message") return content;

  const blocks = markdownBlockRanges(content);
  if (!blocks.length) return content;
  const selected = resolveAnchorRange(content, anchor);
  const overlapping = blocks
    .map((block, index) => ({ block, index }))
    .filter(({ block }) => selected.start < block.end && selected.end > block.start);
  const first = overlapping[0]?.index ?? Math.min(anchor.blockIndex, blocks.length - 1);
  const last = overlapping.at(-1)?.index ?? first;
  const start = blocks[Math.max(0, first - 1)]?.start ?? 0;
  const end = blocks[Math.min(blocks.length - 1, last + 1)]?.end ?? content.length;
  return content.slice(start, end);
}

function sourceAnnotations(
  chat: ChatTree,
  nodeId: string,
  messageId: string,
): SourceAnnotationRef[] {
  const node = chat.nodes[nodeId];
  if (!node) return [];
  const refs: Omit<SourceAnnotationRef, "markerId">[] = [];
  Object.values(chat.nodes).forEach((candidate) => {
    if (
      candidate.parentId === nodeId &&
      candidate.anchor?.sourceMessageId === messageId
    ) {
      refs.push({
        key: `branch:${candidate.id}`,
        kind: "branch",
        id: candidate.id,
        anchor: candidate.anchor,
      });
    }
  });
  (node.definitions ?? []).forEach((definition) => {
    if (definition.anchor.sourceMessageId !== messageId) return;
    refs.push({
      key: `definition:${definition.id}`,
      kind: "definition",
      id: definition.id,
      anchor: definition.anchor,
    });
  });
  (node.visualizations ?? []).forEach((visualization) => {
    if (visualization.anchor.sourceMessageId !== messageId) return;
    refs.push({
      key: `visualization:${visualization.id}`,
      kind: "visualization",
      id: visualization.id,
      anchor: visualization.anchor,
    });
  });
  (node.inlineElaborations ?? []).forEach((elaboration) => {
    if (elaboration.anchor.sourceMessageId !== messageId) return;
    refs.push({
      key: `inline-elaboration:${elaboration.id}`,
      kind: "inline-elaboration",
      id: elaboration.id,
      anchor: elaboration.anchor,
    });
  });
  return refs.map((ref, index) => ({ ...ref, markerId: `a${index}` }));
}

function oneParagraph(content: string): string {
  const firstBlock = content.trim().split(/\n\s*\n/, 1)[0] ?? "";
  return firstBlock
    .replace(/^\s{0,3}(?:#{1,6}|[-*+])\s+/, "")
    .replace(/\s*\n\s*/g, " ")
    .trim();
}

function BranchTree({
  chat,
  parentId,
  activeNodeId,
  onOpen,
  onRename,
  onDelete,
  root = false,
}: {
  chat: ChatTree;
  parentId: string;
  activeNodeId: string | null;
  onOpen: (nodeId: string) => void;
  onRename: (nodeId: string) => void;
  onDelete: (nodeId: string) => void;
  root?: boolean;
}) {
  const children = childThreads(chat, parentId).sort((left, right) =>
    left.createdAt.localeCompare(right.createdAt),
  );
  if (!children.length) return null;

  return (
    <ul className={`branch-tree ${root ? "branch-tree--root" : ""}`}>
      {children.map((node) => (
        <li key={node.id}>
          <div className="branch-tree__row">
            <button
              type="button"
              className={`branch-tree__open ${node.id === activeNodeId ? "active" : ""}`}
              aria-label={`Open branch: ${node.title}`}
              onClick={() => onOpen(node.id)}
            >
              <GitBranch size={13} />
              <InlineMath source={node.title} />
            </button>
            <button
              className="branch-tree__rename"
              type="button"
              aria-label={`Rename branch: ${node.title}`}
              onClick={() => onRename(node.id)}
            >
              <Pencil size={11} />
            </button>
            <button
              className="branch-tree__delete"
              type="button"
              aria-label={`Delete branch: ${node.title}`}
              onClick={() => onDelete(node.id)}
            >
              <Trash2 size={11} />
            </button>
          </div>
          <BranchTree
            chat={chat}
            parentId={node.id}
            activeNodeId={activeNodeId}
            onOpen={onOpen}
            onRename={onRename}
            onDelete={onDelete}
          />
        </li>
      ))}
    </ul>
  );
}

async function readGenerationStream(
  response: Response,
  onDelta: (delta: string) => void,
  onSnapshot: (content: string) => void,
): Promise<GenerationResult> {
  if (!response.ok) {
    const data = (await response.json().catch(() => ({}))) as ApiError;
    throw new Error(data.error ?? "The model request failed");
  }
  if (!response.body) throw new Error("The browser could not read the response stream");

  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  let content = "";
  let streamError: string | null = null;
  let streamErrorGeneration: GenerationMetrics | null = null;
  let generation: GenerationMetrics | null = null;
  let terminal = false;
  let stopped = false;

  const consumeLine = (line: string) => {
    if (!line.trim()) return;
    const event = JSON.parse(line) as
      | { type: "snapshot"; content: string }
      | { type: "delta"; delta: string }
      | { type: "done"; generation: GenerationMetrics }
      | { type: "stopped"; generation: GenerationMetrics }
      | { type: "error"; error: string; generation: GenerationMetrics };
    if (event.type === "snapshot") {
      content = event.content;
      onSnapshot(content);
    } else if (event.type === "delta") {
      content += event.delta;
      onDelta(event.delta);
    } else if (event.type === "done") {
      terminal = true;
      generation = event.generation;
    } else if (event.type === "stopped") {
      terminal = true;
      stopped = true;
      generation = event.generation;
    } else if (event.type === "error") {
      terminal = true;
      generation = event.generation;
      streamError = event.error;
      streamErrorGeneration = event.generation;
    }
  };

  while (true) {
    const { done, value } = await reader.read();
    buffer += decoder.decode(value, { stream: !done });
    const lines = buffer.split("\n");
    buffer = lines.pop() ?? "";
    lines.forEach(consumeLine);
    if (done) break;
  }
  consumeLine(buffer);
  if (streamError) {
    if (!streamErrorGeneration) throw new Error(streamError);
    throw new GenerationStreamError(streamError, streamErrorGeneration);
  }
  if (!terminal) throw new Error("The response stream disconnected");
  if (!generation) throw new Error("The response stream omitted generation details");
  if (!content && !stopped) throw new Error("The model returned no text");
  return { content, stopped, generation };
}

async function modelRequest(
  requestId: string,
  payload: unknown,
  onDelta: (delta: string) => void,
  onSnapshot: (content: string) => void,
  signal?: AbortSignal,
): Promise<GenerationResult> {
  while (true) {
    if (signal?.aborted) throw new DOMException("The request was aborted", "AbortError");
    try {
      const response = await fetch("/api/respond", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ...(payload as object), requestId }),
        signal,
      });
      if (response.ok) break;
      const data = (await response.json().catch(() => ({}))) as ApiError;
      if (response.status < 500) {
        throw new GenerationStatusHttpError(
          data.error ?? "The model request could not be started",
          response.status,
        );
      }
    } catch (error) {
      if (signal?.aborted) throw error;
      if (error instanceof GenerationStatusHttpError) throw error;
    }
    await waitForGenerationReconnect(signal);
  }
  return observeGeneration(requestId, onDelta, onSnapshot, signal);
}

async function resumeModelRequest(
  requestId: string,
  onDelta: (delta: string) => void,
  onSnapshot: (content: string) => void,
  signal?: AbortSignal,
): Promise<GenerationResult> {
  return observeGeneration(requestId, onDelta, onSnapshot, signal);
}

function waitForGenerationReconnect(
  signal?: AbortSignal,
  timeoutMs = document.visibilityState === "visible" ? 1_500 : 5_000,
): Promise<void> {
  if (signal?.aborted) {
    return Promise.reject(new DOMException("The request was aborted", "AbortError"));
  }
  return new Promise((resolve, reject) => {
    const timeout = window.setTimeout(finish, timeoutMs);
    const wakeOnline = () => finish();
    const wakeVisible = () => {
      if (document.visibilityState === "visible") finish();
    };
    const abort = () => {
      cleanup();
      reject(new DOMException("The request was aborted", "AbortError"));
    };
    function cleanup() {
      window.clearTimeout(timeout);
      window.removeEventListener("online", wakeOnline);
      document.removeEventListener("visibilitychange", wakeVisible);
      signal?.removeEventListener("abort", abort);
    }
    function finish() {
      cleanup();
      resolve();
    }
    window.addEventListener("online", wakeOnline);
    document.addEventListener("visibilitychange", wakeVisible);
    signal?.addEventListener("abort", abort, { once: true });
  });
}

async function readGenerationStatus(
  requestId: string,
  signal?: AbortSignal,
): Promise<GenerationStatusSnapshot> {
  const response = await fetch(
    `/api/respond/${encodeURIComponent(requestId)}/status`,
    { credentials: "same-origin", cache: "no-store", signal },
  );
  const data = (await response.json().catch(() => ({}))) as
    | GenerationStatusSnapshot
    | ApiError;
  if (!response.ok || !("status" in data)) {
    throw new GenerationStatusHttpError(
      "error" in data && data.error
        ? data.error
        : "The generation status could not be loaded",
      response.status,
    );
  }
  return data;
}

function completedGeneration(
  snapshot: GenerationStatusSnapshot,
): GenerationResult | null {
  if (snapshot.status === "running") return null;
  if (snapshot.status === "failed") {
    if (snapshot.generation) {
      throw new GenerationStreamError(
        snapshot.error ?? "The model request failed",
        snapshot.generation,
      );
    }
    throw new Error(snapshot.error ?? "The model request failed");
  }
  if (!snapshot.generation) {
    throw new Error("The completed response omitted generation details");
  }
  if (!snapshot.content && snapshot.status === "completed") {
    throw new Error("The model returned no text");
  }
  return {
    content: snapshot.content,
    stopped: snapshot.status === "stopped",
    generation: snapshot.generation,
  };
}

async function pollGeneration(
  requestId: string,
  onSnapshot: (content: string) => void,
  signal?: AbortSignal,
): Promise<GenerationResult> {
  while (true) {
    if (signal?.aborted) throw new DOMException("The request was aborted", "AbortError");
    try {
      const snapshot = await readGenerationStatus(requestId, signal);
      onSnapshot(snapshot.content);
      const result = completedGeneration(snapshot);
      if (result) return result;
    } catch (error) {
      if (signal?.aborted) throw error;
      if (
        error instanceof GenerationStatusHttpError &&
        error.status >= 400 &&
        error.status < 500
      ) {
        throw error;
      }
    }
    await waitForGenerationReconnect(signal);
  }
}

async function observeGeneration(
  requestId: string,
  onDelta: (delta: string) => void,
  onSnapshot: (content: string) => void,
  signal?: AbortSignal,
): Promise<GenerationResult> {
  // Status is authoritative and survives a lost stream (and, when hosted, an
  // app-process replacement). The stream is only a live observer.
  let initial: GenerationStatusSnapshot;
  while (true) {
    try {
      initial = await readGenerationStatus(requestId, signal);
      break;
    } catch (error) {
      if (signal?.aborted) throw error;
      if (
        error instanceof GenerationStatusHttpError &&
        error.status >= 400 &&
        error.status < 500
      ) {
        throw error;
      }
      await waitForGenerationReconnect(signal);
    }
  }
  onSnapshot(initial.content);
  const completed = completedGeneration(initial);
  if (completed) return completed;

  const streamController = new AbortController();
  const stopObserver = () => streamController.abort();
  const suspendObserver = () => {
    if (document.visibilityState === "hidden") stopObserver();
  };
  signal?.addEventListener("abort", stopObserver, { once: true });
  document.addEventListener("visibilitychange", suspendObserver);
  window.addEventListener("pagehide", stopObserver);
  try {
    const response = await fetch(
      `/api/respond/${encodeURIComponent(requestId)}/stream`,
      {
        credentials: "same-origin",
        cache: "no-store",
        signal: streamController.signal,
      },
    );
    return await readGenerationStream(response, onDelta, onSnapshot);
  } catch (error) {
    if (signal?.aborted) throw error;
    if (error instanceof GenerationStreamError) throw error;
    return pollGeneration(requestId, onSnapshot, signal);
  } finally {
    signal?.removeEventListener("abort", stopObserver);
    document.removeEventListener("visibilitychange", suspendObserver);
    window.removeEventListener("pagehide", stopObserver);
  }
}

function extractVisualizationSource(response: string, engine: VisualizationEngine): string {
  const fenceLanguage = engine === "tikz" ? "(?:tikz|latex|tex)?" : "(?:metapost|mp)?";
  const fenced = response.match(
    new RegExp("```" + fenceLanguage + "\\s*\\n([\\s\\S]*?)```", "i"),
  )?.[1];
  let source = (fenced ?? response).trim();
  if (engine === "tikz") {
    source = source.match(/\\begin\s*\{tikzpicture\}(?:\[[^\]]*\])?([\s\S]*?)\\end\s*\{tikzpicture\}/i)?.[1]?.trim() ?? source;
  } else {
    source = source
      .replace(/^\s*outputformat\s*:=\s*["']svg["']\s*;\s*/i, "")
      .replace(/^\s*outputtemplate\s*:=\s*[^;]+;\s*/i, "")
      .replace(/^\s*prologues\s*:=\s*[^;]+;\s*/i, "")
      .replace(/^\s*beginfig\s*\(\s*1\s*\)\s*;\s*/i, "")
      .replace(/\s*endfig\s*;\s*end\s*\.\s*$/i, "")
      .trim();
  }
  if (!source) throw new Error(`The model returned no ${visualizationEngineLabel(engine)} source`);
  return source;
}

async function compileVisualizationRequest(
  engine: VisualizationEngine,
  source: string,
  signal?: AbortSignal,
): Promise<VisualizationCompileResult> {
  const response = await fetch(`/api/${engine}/compile`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ source }),
    signal,
  });
  const data = (await response.json().catch(() => ({}))) as
    | VisualizationCompileResult
    | { error?: string; log?: string };
  if (!response.ok) {
    const error = data as { error?: string; log?: string };
    throw new VisualizationCompileError(
      error.error ?? `${visualizationEngineLabel(engine)} compilation failed`,
      error.log,
    );
  }
  return data as VisualizationCompileResult;
}

function SelectionToolbar({
  selection,
  onDefine,
  onVisualize,
  onElaborate,
  onElaborateInline,
  onCopy,
  onQuote,
  onRewrite,
  onDismiss,
  mobileActions,
}: {
  selection: SelectionDraft;
  onDefine: () => void;
  onVisualize: () => void;
  onElaborate: () => void;
  onElaborateInline: () => void;
  onCopy: () => Promise<void>;
  onQuote: () => void;
  onRewrite?: () => void;
  onDismiss: () => void;
  mobileActions: SelectionAction[];
}) {
  const [rect, setRect] = useState(selection.rect);
  const [elaborateMenuOpen, setElaborateMenuOpen] = useState(false);
  const [copied, setCopied] = useState(false);
  const inlineElaborationSelection = selection.surface === "inline-elaboration";
  const actionStyle = (action: SelectionAction) =>
    ({
      "--mobile-action-order": mobileActions.indexOf(action) >= 0
        ? mobileActions.indexOf(action)
        : mobileActions.length + SELECTION_ACTION_OPTIONS.findIndex(
            (candidate) => candidate.id === action,
          ),
    }) as CSSProperties;

  useEffect(() => setRect(selection.rect), [selection]);

  useEffect(() => {
    let frameId: number | null = null;
    const syncSelection = () => {
      if (frameId !== null) window.cancelAnimationFrame(frameId);
      frameId = window.requestAnimationFrame(() => {
        frameId = null;
        const liveSelection = window.getSelection();
        if (!liveSelection || liveSelection.isCollapsed || !liveSelection.rangeCount) {
          onDismiss();
          return;
        }

        const range = liveSelection.getRangeAt(0);
        if (!range.toString().trim()) {
          onDismiss();
          return;
        }

        const bounds = range.getBoundingClientRect();
        if (!bounds.width && !bounds.height) {
          onDismiss();
          return;
        }

        setRect({
          left: bounds.left,
          top: bounds.top,
          width: bounds.width,
          height: bounds.height,
        });
      });
    };

    document.addEventListener("selectionchange", syncSelection);
    document.addEventListener("scroll", syncSelection, true);
    window.addEventListener("resize", syncSelection);
    return () => {
      if (frameId !== null) window.cancelAnimationFrame(frameId);
      document.removeEventListener("selectionchange", syncSelection);
      document.removeEventListener("scroll", syncSelection, true);
      window.removeEventListener("resize", syncSelection);
    };
  }, [selection.sourceNodeId, selection.sourceMessageId, selection.quote]);

  return (
    <div
      className="selection-toolbar"
      style={{
        left: Math.max(
          Math.min(250, window.innerWidth / 2),
          Math.min(
            window.innerWidth - Math.min(250, window.innerWidth / 2),
            rect.left + rect.width / 2,
          ),
        ),
        top: rect.top > 70 ? rect.top - 12 : rect.top + rect.height + 46,
      }}
      onPointerDown={(event) => event.preventDefault()}
    >
      <span className="selection-toolbar__quote">
        “<InlineMath source={selection.quote} />”
      </span>
      <button
        className="selection-define-button"
        type="button"
        style={actionStyle("define")}
        onClick={onDefine}
      >
        <BookOpen size={14} /> Define
      </button>
      {inlineElaborationSelection && onRewrite && (
        <button
          className="selection-rewrite-button"
          type="button"
          style={actionStyle("rewrite")}
          onClick={onRewrite}
        >
          <Pencil size={14} /> Rewrite
        </button>
      )}
      {!inlineElaborationSelection && <>
        <button
          className="selection-visualize-button"
          type="button"
          style={actionStyle("visualize")}
          onClick={onVisualize}
        >
          <ChartNoAxesCombined size={14} /> Visualize
        </button>
        {onRewrite && (
          <button
            className="selection-rewrite-button"
            type="button"
            style={actionStyle("rewrite")}
            onClick={onRewrite}
          >
            <Pencil size={14} /> Rewrite
          </button>
        )}
        <div className="selection-elaborate-split" style={actionStyle("elaborate")}>
          <button type="button" onClick={onElaborate}>
            <CornerUpRight size={14} /> Elaborate
          </button>
          <button
            type="button"
            aria-label="Elaborate options"
            aria-haspopup="menu"
            aria-expanded={elaborateMenuOpen}
            onClick={() => setElaborateMenuOpen((open) => !open)}
          >
            <ChevronDown size={12} />
          </button>
          {elaborateMenuOpen && (
            <div className="selection-elaborate-menu" role="menu">
              <button type="button" role="menuitem" onClick={onElaborateInline}>
                <strong>Elaborate inline</strong>
                <span>Short explanation below the selection</span>
              </button>
            </div>
          )}
        </div>
        <button
          className="selection-quote-button"
          type="button"
          style={actionStyle("quote")}
          onClick={onQuote}
        >
          <Quote size={14} /> Quote
        </button>
      </>}
      <button
        className="selection-copy-button"
        type="button"
        style={actionStyle("copy")}
        onClick={() => {
          void onCopy().then(() => {
            setCopied(true);
            window.setTimeout(() => setCopied(false), 1_500);
          }).catch(() => undefined);
        }}
      >
        <Copy size={14} /> {copied ? "Copied" : "Copy"}
      </button>
      <button
        type="button"
        className="toolbar-close"
        aria-label="Dismiss"
        onClick={() => {
          window.getSelection()?.removeAllRanges();
          onDismiss();
        }}
      >
        <X size={13} />
      </button>
    </div>
  );
}

function DefinitionPopover({
  definition,
  rect,
  getAnchorRect,
  onStop,
  onGenerate,
  onRegenerate,
  onDelete,
  onDismiss,
}: {
  definition: InlineDefinition;
  rect: SelectionDraft["rect"];
  getAnchorRect?: () => SelectionDraft["rect"];
  onStop: () => void;
  onGenerate: (hint: string) => void;
  onRegenerate: (hint: string) => void;
  onDelete: () => void;
  onDismiss: () => void;
}) {
  const popoverRef = useRef<HTMLDivElement>(null);
  const hintRef = useRef<HTMLInputElement>(null);
  const [hint, setHint] = useState(definition.hint ?? "");
  const position = useAnchoredPopover({
    anchorRect: rect,
    getAnchorRect,
    popoverRef,
    onDismiss,
  });

  useEffect(() => setHint(definition.hint ?? ""), [definition.id, definition.hint]);
  useEffect(() => {
    if (definition.draft) hintRef.current?.focus({ preventScroll: true });
  }, [definition.id, definition.draft]);

  return (
    <div
      className="definition-popover"
      ref={popoverRef}
      role="dialog"
      aria-label="Definition"
      style={{ left: position.left, top: position.top }}
    >
      <header>
        <span><BookOpen size={13} /> Definition</span>
        <div className="definition-popover__actions">
          {!definition.draft && <button
            type="button"
            aria-label="Regenerate definition"
            title="Regenerate definition"
            disabled={definition.pending}
            onClick={() => onRegenerate(hint.trim())}
          >
            <RotateCcw size={13} />
          </button>}
          <button
            className="definition-popover__delete"
            type="button"
            aria-label="Delete definition"
            title="Delete definition"
            disabled={definition.pending}
            onClick={onDelete}
          >
            <Trash2 size={13} />
          </button>
          <button type="button" aria-label="Close definition" title="Close" onClick={onDismiss}>
            <X size={13} />
          </button>
        </div>
      </header>
      {!definition.pending && (
        <div className="definition-popover__guidance">
          <label htmlFor={`definition-hint-${definition.id}`}>
            Guidance <small>optional</small>
          </label>
          <div>
            <input
              ref={hintRef}
              id={`definition-hint-${definition.id}`}
              type="text"
              value={hint}
              maxLength={500}
              placeholder="e.g. Emphasize the geometric intuition"
              onChange={(event) => setHint(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === "Enter" && definition.draft) {
                  event.preventDefault();
                  onGenerate(hint.trim());
                }
              }}
            />
            {definition.draft && (
              <button type="button" onClick={() => onGenerate(hint.trim())}>Define</button>
            )}
          </div>
        </div>
      )}
      {definition.pending ? (
        <div className="definition-popover__loading" aria-live="polite">
          <span /> Defining…
          <button type="button" onClick={onStop}>Stop</button>
        </div>
      ) : definition.draft ? null : (
        <MathBlock
          className={definition.error ? "definition-popover__error" : ""}
          source={definition.content}
        />
      )}
      {!definition.pending && definition.generation && (
        <footer>{generationDetails(definition.generation)}</footer>
      )}
    </div>
  );
}

function SidebarSearchBox({
  committedValue,
  onCommittedValueChange,
}: {
  committedValue: string;
  onCommittedValueChange: (value: string) => void;
}) {
  const [value, setValue] = useState(committedValue);
  const previousCommittedValue = useRef(committedValue);

  useEffect(() => {
    if (!value) {
      onCommittedValueChange("");
      return;
    }
    const timer = window.setTimeout(() => onCommittedValueChange(value), 75);
    return () => window.clearTimeout(timer);
  }, [onCommittedValueChange, value]);

  useEffect(() => {
    if (!committedValue && previousCommittedValue.current) setValue("");
    previousCommittedValue.current = committedValue;
  }, [committedValue]);

  return (
    <label className="search-box">
      <Search size={14} />
      <input
        value={value}
        onChange={(event) => setValue(event.target.value)}
        placeholder="Search titles, content, equations…"
      />
    </label>
  );
}

function NewChatScreen({
  initialMode,
  onCreate,
  onPdfQueued,
  onOpenSidebar,
  categories,
  provider,
  providerRef,
  modelOptions,
  model,
  onModelChange,
  reasoningEffort,
  onReasoningEffortChange,
  maxOutputTokens,
  sendShortcut,
}: {
  initialMode: "ask" | "import";
  onCreate: (
    mode: "ask" | "import",
    content: string,
    title: string,
    categoryId: string | null,
  ) => void;
  onPdfQueued: (
    source: PdfChatSource,
    title: string,
    categoryId: string | null,
  ) => void;
  onOpenSidebar: () => void;
  categories: ChatCategory[];
  provider: ProviderKind;
  providerRef: string;
  modelOptions: ProviderModelOption[];
  model: string;
  onModelChange: (model: string) => void;
  reasoningEffort: ReasoningEffort;
  onReasoningEffortChange: (effort: ReasoningEffort) => void;
  maxOutputTokens: number;
  sendShortcut: WorkspaceState["settings"]["sendShortcut"];
}) {
  type PdfInspection = {
    uploadId: string;
    filename: string;
    byteSize: number;
    pageCount: number;
    expiresAt: string;
  };

  const [mode, setMode] = useState<"ask" | "import" | "pdf">(initialMode);
  const [content, setContent] = useState("");
  const [title, setTitle] = useState("");
  const [categoryId, setCategoryId] = useState("");
  const [fixMath, setFixMath] = useState(false);
  const [repairModelOverride, setRepairModelOverride] = useState<{ provider: string; model: string } | null>(null);
  const [repairEffort, setRepairEffort] = useState<ReasoningEffort>("low");
  const [repairingMath, setRepairingMath] = useState(false);
  const [mathRepairError, setMathRepairError] = useState("");
  const mathRepair = useRef<{ id: string; controller: AbortController } | null>(null);
  const [pdfFile, setPdfFile] = useState<File | null>(null);
  const [pdfInspection, setPdfInspection] = useState<PdfInspection | null>(null);
  const [pdfInspecting, setPdfInspecting] = useState(false);
  const [pdfScope, setPdfScope] = useState<"all" | "range">("all");
  const [pdfPageStart, setPdfPageStart] = useState("1");
  const [pdfPageEnd, setPdfPageEnd] = useState("1");
  const [pdfUploading, setPdfUploading] = useState(false);
  const [pdfError, setPdfError] = useState("");
  const [pdfAvailable, setPdfAvailable] = useState<boolean | null>(null);
  const pdfInspectionSequence = useRef(0);

  useEffect(() => setMode(initialMode), [initialMode]);
  useEffect(() => () => mathRepair.current?.controller.abort(), []);
  useEffect(() => {
    if (categoryId && !categories.some((category) => category.id === categoryId)) {
      setCategoryId("");
    }
  }, [categories, categoryId]);

  useEffect(() => {
    if (mode !== "pdf" || pdfAvailable !== null) return;
    fetch("/api/pdf-imports/status", { cache: "no-store" })
      .then(async (response) => {
        const result = (await response.json().catch(() => ({}))) as {
          available?: boolean;
        };
        setPdfAvailable(response.ok && result.available === true);
      })
      .catch(() => setPdfAvailable(false));
  }, [mode, pdfAvailable]);

  const discardStagedPdf = (uploadId: string) => {
    void fetch(`/api/pdf-imports/staged/${encodeURIComponent(uploadId)}`, {
      method: "DELETE",
      credentials: "same-origin",
    }).catch(() => undefined);
  };

  const inspectPdf = async (file: File | null) => {
    const sequence = ++pdfInspectionSequence.current;
    if (pdfInspection) discardStagedPdf(pdfInspection.uploadId);
    setPdfFile(file);
    setPdfInspection(null);
    setPdfScope("all");
    setPdfPageStart("1");
    setPdfPageEnd("1");
    setPdfError("");
    if (!file) {
      setPdfInspecting(false);
      return;
    }

    setPdfInspecting(true);
    try {
      const parameters = new URLSearchParams({ filename: file.name });
      const response = await fetch(`/api/pdf-imports/inspect?${parameters}`, {
        method: "POST",
        headers: { "Content-Type": "application/pdf" },
        credentials: "same-origin",
        body: file,
      });
      const result = (await response.json().catch(() => ({}))) as {
        upload_id?: string;
        filename?: string;
        byte_size?: number;
        page_count?: number;
        expires_at?: string;
        error?: string;
      };
      if (
        !response.ok ||
        !result.upload_id ||
        typeof result.filename !== "string" ||
        !Number.isSafeInteger(result.byte_size) ||
        !Number.isSafeInteger(result.page_count) ||
        result.page_count! < 1 ||
        typeof result.expires_at !== "string"
      ) {
        throw new Error(result.error || "Could not inspect the PDF");
      }
      if (sequence !== pdfInspectionSequence.current) {
        discardStagedPdf(result.upload_id);
        return;
      }
      setPdfInspection({
        uploadId: result.upload_id,
        filename: result.filename,
        byteSize: result.byte_size!,
        pageCount: result.page_count!,
        expiresAt: result.expires_at,
      });
      setPdfPageEnd(String(result.page_count));
    } catch (error) {
      if (sequence === pdfInspectionSequence.current) {
        setPdfError(
          error instanceof Error ? error.message : "Could not inspect the PDF",
        );
      }
    } finally {
      if (sequence === pdfInspectionSequence.current) setPdfInspecting(false);
    }
  };

  const parsedPdfPageStart = Number(pdfPageStart);
  const parsedPdfPageEnd = Number(pdfPageEnd);
  const pdfRangeValid = Boolean(
    pdfInspection &&
    Number.isSafeInteger(parsedPdfPageStart) &&
    Number.isSafeInteger(parsedPdfPageEnd) &&
    parsedPdfPageStart >= 1 &&
    parsedPdfPageStart <= parsedPdfPageEnd &&
    parsedPdfPageEnd <= pdfInspection.pageCount,
  );
  const selectedPdfPages =
    pdfScope === "all"
      ? pdfInspection?.pageCount ?? 0
      : pdfRangeValid
        ? parsedPdfPageEnd - parsedPdfPageStart + 1
        : 0;
  const repairModel = repairModelOverride?.provider === providerRef ? repairModelOverride.model : model;
  const needsModel = mode === "ask" ? !model.trim() : fixMath && !repairModel.trim();

  const submitNewChat = async () => {
    if (mathRepair.current) return;
    if (mode === "pdf") {
      if (
        !pdfFile ||
        !pdfInspection ||
        pdfUploading ||
        pdfInspecting ||
        (pdfScope === "range" && !pdfRangeValid)
      ) return;
      setPdfUploading(true);
      setPdfError("");
      try {
        const response = await fetch(
          `/api/pdf-imports/staged/${encodeURIComponent(pdfInspection.uploadId)}`,
          {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          credentials: "same-origin",
          body: JSON.stringify({
            title: title.trim() || undefined,
            pageStart: pdfScope === "range" ? parsedPdfPageStart : undefined,
            pageEnd: pdfScope === "range" ? parsedPdfPageEnd : undefined,
          }),
          },
        );
        const result = (await response.json().catch(() => ({}))) as {
          job_id?: string;
          chat_id?: string;
          document_id?: string;
          page_count?: number;
          page_start?: number;
          page_end?: number;
          processed_page_count?: number;
          error?: string;
        };
        if (
          !response.ok ||
          !result.job_id ||
          !result.chat_id ||
          !result.document_id ||
          !Number.isSafeInteger(result.page_count)
        ) {
          throw new Error(result.error || "Could not queue the PDF import");
        }
        onPdfQueued(
          {
            kind: "pdf",
            jobId: result.job_id,
            workerChatId: result.chat_id,
            documentId: result.document_id,
            filename: pdfFile.name,
            pageCount: result.page_count!,
            pageStart: result.page_start,
            pageEnd: result.page_end,
            processedPageCount: result.processed_page_count,
            status: "importing",
          },
          title.trim(),
          categoryId || null,
        );
      } catch (error) {
        setPdfError(error instanceof Error ? error.message : "Could not import the PDF");
        setPdfUploading(false);
      }
      return;
    }
    if (!content.trim() || needsModel) return;
    if (mode === "import" && fixMath) {
      const id = newId();
      const controller = new AbortController();
      mathRepair.current = { id, controller };
      setRepairingMath(true);
      setMathRepairError("");
      try {
        const result = await modelRequest(
          id,
          {
            provider: providerRef,
            model: repairModel.trim(),
            reasoningEffort: compatibleReasoningEffort(provider, repairModel.trim(), repairEffort),
            maxOutputTokens,
            context: [],
            message: content,
            purpose: "markdown-math-repair",
          },
          () => undefined,
          () => undefined,
          controller.signal,
        );
        if (controller.signal.aborted) return;
        if (result.stopped) {
          setMathRepairError("Math repair stopped. Your draft is still here.");
          return;
        }
        onCreate("import", result.content, title.trim(), categoryId || null);
      } catch (error) {
        if (controller.signal.aborted) return;
        setMathRepairError(error instanceof Error ? error.message : "Could not repair the math.");
      } finally {
        mathRepair.current = null;
        if (!controller.signal.aborted) setRepairingMath(false);
      }
      return;
    }
    onCreate(mode, content.trim(), title.trim(), categoryId || null);
  };

  const stopMathRepair = async () => {
    const repair = mathRepair.current;
    if (!repair) return;
    try {
      const response = await fetch(`/api/respond/${encodeURIComponent(repair.id)}/abort`, { method: "POST" });
      if (!response.ok && response.status !== 409) {
        const result = (await response.json().catch(() => ({}))) as ApiError;
        throw new Error(result.error ?? "Could not stop math repair");
      }
    } catch (error) {
      if (mathRepair.current === repair && !repair.controller.signal.aborted) {
        setMathRepairError(error instanceof Error ? error.message : "Could not stop math repair");
      }
    }
  };

  return (
    <main className="new-chat">
      <button
        className="new-chat__sidebar-button"
        type="button"
        aria-label="Open studies"
        onClick={onOpenSidebar}
      >
        <Menu size={19} />
      </button>
      <header className="new-chat__mobile-header">
        <button
          className="menu-button"
          type="button"
          aria-label="Open studies"
          onClick={onOpenSidebar}
        >
          <Menu size={19} />
        </button>
        <strong>Locus</strong>
      </header>
      <div className="new-chat__inner">
        <div className="new-chat__mark">
          <GitBranch size={25} />
        </div>
        <p className="eyebrow">Locus Chat</p>
        <h1>Dive deep into any topic</h1>
        <p className="new-chat__lede">
          Select any passage or equation to open a child thread. Child threads can branch
          again at any depth.
        </p>

        <section className="start-card">
          <div className="mode-switch" role="tablist" aria-label="New chat mode">
            <button
              type="button"
              role="tab"
              aria-selected={mode === "ask"}
              className={mode === "ask" ? "active" : ""}
              disabled={repairingMath}
              onClick={() => setMode("ask")}
            >
              <Sparkles size={15} /> Ask Locus
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={mode === "import"}
              className={mode === "import" ? "active" : ""}
              disabled={repairingMath}
              onClick={() => setMode("import")}
            >
              <FileInput size={15} /> Import Markdown
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={mode === "pdf"}
              className={mode === "pdf" ? "active" : ""}
              disabled={repairingMath}
              onClick={() => setMode("pdf")}
            >
              <Upload size={15} /> Import PDF
            </button>
          </div>
          <div className="start-card__meta">
            <input
              className="title-input"
              value={title}
              onChange={(event) => setTitle(event.target.value)}
              placeholder="Title (optional)"
              aria-label="Chat title"
              disabled={repairingMath}
            />
            <select
              className="start-card__category"
              aria-label="Category for new chat"
              value={categoryId}
              disabled={repairingMath}
              onChange={(event) => setCategoryId(event.target.value)}
            >
              <option value="">Uncategorized</option>
              {categories.map((category) => (
                <option value={category.id} key={category.id}>
                  {category.name}
                </option>
              ))}
            </select>
          </div>
          {mode === "pdf" ? (
            <div
              className={`pdf-import-field ${
                pdfInspection ? "pdf-import-field--inspected" : ""
              }`}
            >
              <input
                id="pdf-import-file"
                type="file"
                accept="application/pdf,.pdf"
                disabled={pdfUploading}
                onChange={(event) => {
                  void inspectPdf(event.target.files?.[0] ?? null);
                  event.target.value = "";
                }}
              />
              <label htmlFor="pdf-import-file">
                {pdfInspecting
                  ? <LoaderCircle className="spin" size={22} />
                  : <Upload size={22} />}
                <strong>
                  {pdfFile
                    ? pdfFile.name
                    : "Choose a PDF"}
                </strong>
                <span>
                  {pdfInspecting
                    ? "Uploading and reading document information…"
                    : pdfInspection
                      ? `${(pdfInspection.byteSize / (1024 * 1024)).toFixed(1)} MB · ${
                          pdfInspection.pageCount
                        } ${pdfInspection.pageCount === 1 ? "page" : "pages"} · Click to choose another`
                      : pdfFile
                        ? `${(pdfFile.size / (1024 * 1024)).toFixed(1)} MB`
                    : "The document will be converted to Markdown with its figures preserved."}
                </span>
              </label>
              {pdfInspection && (
                <fieldset className="pdf-import-options">
                  <legend>Pages to convert</legend>
                  <label
                    className={`pdf-import-option ${
                      pdfScope === "all" ? "pdf-import-option--active" : ""
                    }`}
                  >
                    <input
                      type="radio"
                      name="pdf-page-scope"
                      value="all"
                      checked={pdfScope === "all"}
                      onChange={() => setPdfScope("all")}
                    />
                    <span>
                      <strong>Entire document</strong>
                      <small>
                        Convert all {pdfInspection.pageCount}{" "}
                        {pdfInspection.pageCount === 1 ? "page" : "pages"}
                      </small>
                    </span>
                  </label>
                  <label
                    className={`pdf-import-option ${
                      pdfScope === "range" ? "pdf-import-option--active" : ""
                    }`}
                  >
                    <input
                      type="radio"
                      name="pdf-page-scope"
                      value="range"
                      checked={pdfScope === "range"}
                      onChange={() => setPdfScope("range")}
                    />
                    <span>
                      <strong>Page range</strong>
                      <small>Convert only the pages you specify</small>
                    </span>
                  </label>
                  {pdfScope === "range" && (
                    <div className="pdf-page-range">
                      <label>
                        <span>From</span>
                        <input
                          type="number"
                          inputMode="numeric"
                          min={1}
                          max={pdfInspection.pageCount}
                          value={pdfPageStart}
                          onChange={(event) => setPdfPageStart(event.target.value)}
                          aria-invalid={!pdfRangeValid}
                        />
                      </label>
                      <span aria-hidden="true">–</span>
                      <label>
                        <span>To</span>
                        <input
                          type="number"
                          inputMode="numeric"
                          min={1}
                          max={pdfInspection.pageCount}
                          value={pdfPageEnd}
                          onChange={(event) => setPdfPageEnd(event.target.value)}
                          aria-invalid={!pdfRangeValid}
                        />
                      </label>
                      <small>
                        {pdfRangeValid
                          ? `${selectedPdfPages} ${
                              selectedPdfPages === 1 ? "page" : "pages"
                            } selected`
                          : `Enter a range between 1 and ${pdfInspection.pageCount}`}
                      </small>
                    </div>
                  )}
                  <p>
                    Only the selected pages are sent to OCR and counted toward usage.
                    The original PDF remains available in full.
                  </p>
                </fieldset>
              )}
              {pdfAvailable === false && (
                <p className="pdf-import-field__error" role="alert">
                  The PDF conversion service is not available.
                </p>
              )}
              {pdfError && (
                <p className="pdf-import-field__error" role="alert">{pdfError}</p>
              )}
            </div>
          ) : (
            <textarea
              autoFocus
              value={content}
              readOnly={repairingMath}
              onChange={(event) => {
                setContent(event.target.value);
                setMathRepairError("");
              }}
              onKeyDown={(event) => {
                if (repairingMath) return;
                if (applyMarkdownShortcut(event, content, setContent)) return;
                if (isSendShortcut(event, sendShortcut)) {
                  event.preventDefault();
                  void submitNewChat();
                }
              }}
              rows={9}
              placeholder={
                mode === "import"
                  ? "Paste Markdown here. Equations like $\\nabla_\\theta L$ render automatically."
                  : "What are you trying to understand? Include as much context as you like."
              }
              aria-label={mode === "import" ? "Markdown to import" : "Question for Locus"}
            />
          )}
          {mode === "import" && (
            <>
              <label className="start-card__math-repair">
                <input
                  type="checkbox"
                  checked={fixMath}
                  disabled={repairingMath}
                  onChange={(event) => {
                    setFixMath(event.target.checked);
                    setMathRepairError("");
                  }}
                />
                Fix math formatting (Markdown / KaTeX)
              </label>
              {mathRepairError && (
                <p className="start-card__repair-error" role="alert">{mathRepairError}</p>
              )}
            </>
          )}
          <div className="start-card__footer">
            {mode === "ask" ? (
              <ModelPicker
                className="start-card__model-picker"
                provider={provider}
                modelOptions={modelOptions}
                value={model}
                onChange={onModelChange}
                reasoningEffort={reasoningEffort}
                onReasoningEffortChange={onReasoningEffortChange}
                ariaLabel="Model for new chat"
                reasoningAriaLabel="Reasoning effort for new chat"
              />
            ) : mode === "import" ? (
              fixMath ? (
                <fieldset className="start-card__repair-model" disabled={repairingMath}>
                  <ModelPicker
                    provider={provider}
                    modelOptions={modelOptions}
                    value={repairModel}
                    onChange={(value) => {
                      setRepairModelOverride({ provider: providerRef, model: value });
                      setRepairEffort((effort) => compatibleReasoningEffort(provider, value, effort));
                    }}
                    reasoningEffort={repairEffort}
                    onReasoningEffortChange={setRepairEffort}
                    ariaLabel="Model for math repair"
                    reasoningAriaLabel="Reasoning effort for math repair"
                  />
                  <small>The selected provider receives the pasted Markdown.</small>
                </fieldset>
              ) : <span>Saved without a model call</span>
            ) : (
              <span>
                {pdfUploading
                  ? "Starting conversion…"
                  : pdfInspecting
                    ? "Reading PDF…"
                    : pdfInspection
                      ? `Ready to convert ${selectedPdfPages} of ${pdfInspection.pageCount} ${
                          pdfInspection.pageCount === 1 ? "page" : "pages"
                        }`
                      : "Converted with Mistral OCR"}
              </span>
            )}
            {mode === "import" && repairingMath && (
              <button className="start-card__stop-repair" type="button" onClick={() => void stopMathRepair()}>
                Stop
              </button>
            )}
            <button
              className="primary-button"
              type="button"
              disabled={
                mode === "pdf"
                  ? !pdfFile ||
                    !pdfInspection ||
                    pdfUploading ||
                    pdfInspecting ||
                    pdfAvailable === false ||
                    (pdfScope === "range" && !pdfRangeValid)
                  : repairingMath || !content.trim() || needsModel
              }
              onClick={() => void submitNewChat()}
            >
              {mode === "import"
                ? repairingMath ? "Fixing math…" : "Create from Markdown"
                : mode === "pdf"
                  ? pdfUploading
                    ? "Starting…"
                    : pdfInspecting
                      ? "Reading PDF…"
                      : pdfScope === "range"
                        ? "Convert selected pages"
                        : "Convert PDF"
                  : "Start conversation"}
              {mode === "import" && repairingMath
                ? <LoaderCircle className="spin" size={16} />
                : <ChevronRight size={16} />}
            </button>
          </div>
        </section>
      </div>
    </main>
  );
}

export default function App({
  runtime,
  onSignOut,
  onRefreshRuntime,
  onOpenDeviceLibrary,
  onSaveToDevice,
  onOpenOriginalPdf,
  onThemeChange,
}: {
  runtime: RuntimeInfo;
  onSignOut: () => Promise<void>;
  onRefreshRuntime: () => Promise<void>;
  onOpenDeviceLibrary?: () => void;
  onSaveToDevice?: (chat: ChatTree) => void;
  onOpenOriginalPdf?: (documentId: string, page: number) => void;
  onThemeChange?: (theme: WorkspaceState["settings"]["theme"], accountId?: string) => void;
}) {
  const [workspace, setWorkspace] = useState<WorkspaceState>(DEFAULT_STATE);
  const [loaded, setLoaded] = useState(false);
  const [loadError, setLoadError] = useState("");
  const theme = workspace.settings.theme;
  useEffect(() => {
    // Don't replace the device preference with the placeholder workspace's light theme.
    if (loaded && !loadError) onThemeChange?.(theme, runtime.user?.id);
  }, [loaded, loadError, onThemeChange, runtime.user?.id, theme]);
  const [search, setSearch] = useState("");
  const [workspaceSearchResults, setWorkspaceSearchResults] = useState<
    StudySearchResult[]
  >([]);
  const [workspaceSearchPending, setWorkspaceSearchPending] = useState(false);
  const [workspaceSearchError, setWorkspaceSearchError] = useState("");
  const [loadingChatIds, setLoadingChatIds] = useState<Set<string>>(() => new Set());
  const [activeNodeId, setActiveNodeId] = useState<string | null>(null);
  const [selection, setSelection] = useState<SelectionDraft | null>(null);
  const [annotationMenu, setAnnotationMenu] = useState<AnnotationMenuState | null>(null);
  const [annotationMove, setAnnotationMove] = useState<AnnotationMoveState | null>(null);
  const [draft, setDraft] = useState<SelectionDraft | null>(null);
  const [sourceRewrite, setSourceRewrite] = useState<SourceRewriteState | null>(null);
  const [definitionPopover, setDefinitionPopover] = useState<{
    chatId: string;
    nodeId: string;
    definitionId: string;
    rect: SelectionDraft["rect"];
    getAnchorRect?: () => SelectionDraft["rect"];
  } | null>(null);
  const draftReturnView = useRef<{
    chatId: string;
    nodeId: string;
    maximized: boolean;
  } | null>(null);
  const draftRef = useRef(draft);
  draftRef.current = draft;
  const [composerInsertion, setComposerInsertion] = useState<{
    id: string;
    nodeId: string;
    value: string;
  } | null>(null);
  const [newMode, setNewMode] = useState<"ask" | "import">("ask");
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [mainSearchHost, setMainSearchHost] = useState<HTMLSpanElement | null>(null);
  const [branchSearchHost, setBranchSearchHost] = useState<HTMLSpanElement | null>(null);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [studyToolsOpen, setStudyToolsOpen] = useState<StudyToolsTab | null>(null);
  const [accountSettingsOpen, setAccountSettingsOpen] = useState(false);
  const [usageOpen, setUsageOpen] = useState(false);
  const [providersOpen, setProvidersOpen] = useState(false);
  const [adminAccountsOpen, setAdminAccountsOpen] = useState(false);
  const [sharedChatsOpen, setSharedChatsOpen] = useState(false);
  const [shareCreating, setShareCreating] = useState(false);
  const [shareResult, setShareResult] = useState<SharedChatSummary | null>(null);
  const [shareError, setShareError] = useState("");
  const [saveState, setSaveState] = useState<"saved" | "saving" | "error">("saved");
  const [saveFailure, setSaveFailure] = useState<string | null>(null);
  const [saveAttempt, setSaveAttempt] = useState(0);
  const [customInstructionsOpen, setCustomInstructionsOpen] = useState(false);
  const [promptProfilesOpen, setPromptProfilesOpen] = useState(false);
  const [recoveryCenterOpen, setRecoveryCenterOpen] = useState(false);
  const [recoveryRecords, setRecoveryRecords] = useState<RecoveryRecord[]>([]);
  const [recoveryFound, setRecoveryFound] = useState<RecoveryRecord | null>(null);
  const [workspaceConflict, setWorkspaceConflict] =
    useState<WorkspaceConflictState | null>(null);
  const [studyExportOpen, setStudyExportOpen] = useState(false);
  const [jobCompletionNotice, setJobCompletionNotice] =
    useState<WorkspaceJob | null>(null);
  const [pdfImportProgressByJob, setPdfImportProgressByJob] = useState<
    Record<string, PdfImportProgress>
  >({});
  const [customInstructionsDraft, setCustomInstructionsDraft] = useState("");
  const [providerConnections, setProviderConnections] = useState<ProviderConnectionSummary[]>([]);
  const [providerModels, setProviderModels] = useState<ProviderModelOption[]>([]);
  const [providerModelsStatus, setProviderModelsStatus] =
    useState<"idle" | "loading" | "loaded" | "error">("idle");
  const [drawerWidth, setDrawerWidth] = useState(440);
  const [chatMenuOpen, setChatMenuOpen] = useState(false);
  const [branchMenuOpen, setBranchMenuOpen] = useState<"main" | "focus" | null>(null);
  const [renamingNodeId, setRenamingNodeId] = useState<string | null>(null);
  const [renameDraft, setRenameDraft] = useState("");
  const [categoryMenuId, setCategoryMenuId] = useState<string | null>(null);
  const [categoryEditor, setCategoryEditor] = useState<{
    categoryId: string | null;
    name: string;
  } | null>(null);
  const [jsonImportOpen, setJsonImportOpen] = useState(false);
  const [jsonImport, setJsonImport] = useState<ParsedChatImport | null>(null);
  const [jsonImportFilename, setJsonImportFilename] = useState("");
  const [jsonImportError, setJsonImportError] = useState("");
  const [jsonImportTarget, setJsonImportTarget] = useState("uncategorized");
  const [jsonImportNewCategory, setJsonImportNewCategory] = useState("");
  const [threadScrollRequest, setThreadScrollRequest] =
    useState<ThreadScrollRequest | null>(null);
  const [focusMaximized, setFocusMaximized] = useState(false);
  const responseControllers = useRef(new Map<string, AbortController>());
  const sourceRewriteController = useRef<AbortController | null>(null);
  const visualizationCompiles = useRef(new Set<string>());
  const assistantDeltaBuffers = useRef(
    new Map<string, { chatId: string; nodeId: string; delta: string }>(),
  );
  const assistantDeltaFrame = useRef<number | null>(null);
  const workspaceRef = useRef(workspace);
  const lastSavedWorkspaceRef = useRef<WorkspaceState | null>(null);
  const hostedRevisionRef = useRef(0);
  const chatLoadPromisesRef = useRef(new Map<string, Promise<ChatTree>>());
  const locationLoadSequenceRef = useRef(0);
  const saveQueueRef = useRef<Promise<void>>(Promise.resolve());
  const saveRetryTimerRef = useRef<number | null>(null);
  const saveRetryCountRef = useRef(0);
  const recoveryDraftTimerRef = useRef<number | null>(null);
  const lastRecoveryArchiveRef = useRef(0);
  const previousJobStatusesRef = useRef<Map<string, WorkspaceJob["status"]> | null>(
    null,
  );
  const activeNodeIdRef = useRef(activeNodeId);
  const historyAction = useRef<"push" | "replace">("replace");
  const managedProviderAppliedRef = useRef(false);
  workspaceRef.current = workspace;
  activeNodeIdRef.current = activeNodeId;

  async function ensureChatLoaded(chatId: string): Promise<ChatTree> {
    const existing = workspaceRef.current.chats.find((chat) => chat.id === chatId);
    if (!existing) throw new Error("Chat not found");
    if (isChatLoaded(existing)) return existing;

    const pending = chatLoadPromisesRef.current.get(chatId);
    if (pending) return pending;

    const request = fetchWorkspaceChat(runtime.mode, chatId)
      .then((remoteChat) => {
        const current = workspaceRef.current;
        const currentIndexEntry = current.chats.find((chat) => chat.id === chatId);
        if (!currentIndexEntry) throw new Error("Chat no longer exists");
        if (isChatLoaded(currentIndexEntry)) return currentIndexEntry;

        const loadedChat = chatWithIndexMetadata(remoteChat, currentIndexEntry);
        const next: WorkspaceState = {
          ...current,
          chats: current.chats.map((chat) =>
            chat.id === chatId ? loadedChat : chat,
          ),
        };

        const baseline = lastSavedWorkspaceRef.current;
        if (baseline) {
          const baselineIndexEntry = baseline.chats.find((chat) => chat.id === chatId);
          if (baselineIndexEntry) {
            const baselineChat =
              baselineIndexEntry === currentIndexEntry
                ? loadedChat
                : chatWithIndexMetadata(remoteChat, baselineIndexEntry);
            lastSavedWorkspaceRef.current = {
              ...baseline,
              chats: baseline.chats.map((chat) =>
                chat.id === chatId ? baselineChat : chat,
              ),
            };
          }
        }

        workspaceRef.current = next;
        setWorkspace(next);
        return loadedChat;
      })
      .finally(() => {
        chatLoadPromisesRef.current.delete(chatId);
        setLoadingChatIds((current) => {
          if (!current.has(chatId)) return current;
          const next = new Set(current);
          next.delete(chatId);
          return next;
        });
      });
    chatLoadPromisesRef.current.set(chatId, request);
    setLoadingChatIds((current) => new Set(current).add(chatId));
    return request;
  }

  useEffect(
    () => () => {
      if (assistantDeltaFrame.current !== null) {
        window.cancelAnimationFrame(assistantDeltaFrame.current);
      }
      assistantDeltaBuffers.current.clear();
      sourceRewriteController.current?.abort();
      if (saveRetryTimerRef.current !== null) {
        window.clearTimeout(saveRetryTimerRef.current);
      }
      if (recoveryDraftTimerRef.current !== null) {
        window.clearTimeout(recoveryDraftTimerRef.current);
      }
    },
    [],
  );

  const activeChat = workspace.chats.find((chat) => chat.id === workspace.activeChatId) ?? null;
  const recoveryOwnerKey =
    runtime.mode === "hosted" && runtime.user?.id
      ? `hosted:${runtime.user.id}`
      : "local";
  const allWorkspaceJobs = useMemo(() => workspaceJobs(workspace), [workspace]);
  const activeAnnotationIntegrity = useMemo(
    () => (activeChat ? annotationIntegrity(activeChat) : []),
    [activeChat],
  );
  useEffect(() => {
    const query = search.trim();
    if (!query) {
      setWorkspaceSearchResults([]);
      setWorkspaceSearchPending(false);
      setWorkspaceSearchError("");
      return;
    }

    const controller = new AbortController();
    setWorkspaceSearchPending(true);
    setWorkspaceSearchResults([]);
    setWorkspaceSearchError("");
    void (async () => {
      try {
        const response = await fetch(
          `/api/search?q=${encodeURIComponent(query)}&limit=80`,
          { cache: "no-store", signal: controller.signal },
        );
        const payload = (await response.json()) as {
          error?: string;
          results?: StudySearchResult[];
        };
        if (!response.ok) throw new Error(payload.error || "Search failed");
        setWorkspaceSearchResults(payload.results ?? []);
      } catch (error) {
        if (controller.signal.aborted) return;
        setWorkspaceSearchError(
          error instanceof Error ? error.message : "Search failed",
        );
      } finally {
        if (!controller.signal.aborted) setWorkspaceSearchPending(false);
      }
    })();
    return () => controller.abort();
  }, [search]);
  useEffect(() => {
    const previous = previousJobStatusesRef.current;
    const next = new Map(allWorkspaceJobs.map((job) => [job.id, job.status]));
    previousJobStatusesRef.current = next;
    if (!previous) return;
    const completed = allWorkspaceJobs.find(
      (job) =>
        previous.get(job.id) === "running" &&
        job.status !== "running" &&
        job.status !== "draft",
    );
    if (completed) setJobCompletionNotice(completed);
  }, [allWorkspaceJobs]);
  useEffect(() => {
    if (!jobCompletionNotice) return;
    const noticeId = jobCompletionNotice.id;
    const timer = window.setTimeout(() => {
      setJobCompletionNotice((notice) =>
        notice?.id === noticeId ? null : notice,
      );
    }, 7_000);
    return () => window.clearTimeout(timer);
  }, [jobCompletionNotice?.id, jobCompletionNotice?.status]);
  const isAdministrator = runtime.mode === "hosted" && Boolean(
    runtime.user?.role?.split(",").includes("admin"),
  );
  const providerKind = (providerRef: string): ProviderKind =>
    providerConnections.find((connection) => connection.id === providerRef)?.kind ??
    (providerRef === "openai" || providerRef === "openrouter" || providerRef === "anthropic" ||
    providerRef === "kimi" || providerRef === "glm" || providerRef === "minimax" ||
    providerRef === "deepseek" || providerRef === "qwen"
      ? providerRef
      : "custom");
  const rootNode = activeChat ? activeChat.nodes[activeChat.rootId] : null;
  const activeNode =
    activeChat && activeNodeId && activeChat.nodes[activeNodeId]
      ? activeChat.nodes[activeNodeId]
      : rootNode;
  const sideNode = activeNode && rootNode && activeNode.id !== rootNode.id ? activeNode : null;
  const leftPaneNode =
    activeChat && rootNode
      ? draft
        ? activeChat.nodes[draft.sourceNodeId] ?? rootNode
        : sideNode?.parentId
          ? activeChat.nodes[sideNode.parentId] ?? rootNode
          : rootNode
      : null;
  const selectedNode = selection && activeChat
    ? activeChat.nodes[selection.sourceNodeId]
    : null;
  const selectedMessage = selectedNode
    ? messagesForNode(selectedNode).find(
        (message) => message.id === selection?.sourceMessageId,
      )
    : null;
  const selectedInlineElaboration = selectedNode?.inlineElaborations?.find(
    (elaboration) => elaboration.id === selection?.sourceMessageId,
  );
  const selectionIsRewritable = Boolean(
    selectedMessage?.role === "source" ||
    selectedMessage?.role === "assistant" ||
    selectedInlineElaboration,
  );
  const importingPdfSignature = workspace.chats
    .filter((chat) => chat.source?.kind === "pdf" && chat.source.status === "importing")
    .map((chat) => `${chat.id}:${chat.source!.jobId}`)
    .sort()
    .join("|");

  const closeElaborationDraft = () => {
    if (!draftRef.current) {
      draftReturnView.current = null;
      setDraft(null);
      return;
    }
    const returnView = draftReturnView.current;
    draftReturnView.current = null;
    setDraft(null);
    if (!returnView) return;

    const chat = workspaceRef.current.chats.find(
      (item) => item.id === returnView.chatId,
    );
    if (!chat || !chat.nodes[returnView.nodeId]) return;

    historyAction.current = "push";
    setActiveNodeId(returnView.nodeId);
    setFocusMaximized(
      returnView.maximized && returnView.nodeId !== chat.rootId,
    );
  };

  const closeFocusedThread = () => {
    if (!activeChat || !rootNode || !sideNode?.parentId) return;
    const parent = activeChat.nodes[sideNode.parentId];
    if (!parent) return;

    historyAction.current = "push";
    if (sideNode.anchor) {
      setThreadScrollRequest({
        id: newId(),
        nodeId: parent.id,
        anchor: sideNode.anchor,
      });
    }
    setActiveNodeId(parent.id);
    setFocusMaximized(parent.id !== rootNode.id);
  };

  const deleteBranchSubtree = (nodeId: string) => {
    if (!activeChat || nodeId === activeChat.rootId) return;
    const node = activeChat.nodes[nodeId];
    const parent = node?.parentId ? activeChat.nodes[node.parentId] : null;
    if (!node || !parent) return;

    const subtreeIds = branchSubtreeIds(activeChat, nodeId);
    const nestedCount = subtreeIds.length - 1;
    const confirmed = window.confirm(
      nestedCount
        ? `Delete “${node.title}” and its ${nestedCount} nested elaboration${nestedCount === 1 ? "" : "s"}? This cannot be undone.`
        : `Delete “${node.title}”? This cannot be undone.`,
    );
    if (!confirmed) return;

    const removedIds = new Set(subtreeIds);
    pendingGenerations(workspaceRef.current)
      .filter(
        (pending) =>
          pending.chatId === activeChat.id && removedIds.has(pending.nodeId),
      )
      .forEach((pending) => {
        assistantDeltaBuffers.current.delete(pending.assistantId);
        const controller = responseControllers.current.get(pending.assistantId);
        void fetch(`/api/respond/${encodeURIComponent(pending.requestId)}/abort`, {
          method: "POST",
        })
          .catch(() => undefined)
          .finally(() => {
            controller?.abort();
            if (responseControllers.current.get(pending.assistantId) === controller) {
              responseControllers.current.delete(pending.assistantId);
            }
          });
      });

    const activeWasRemoved = Boolean(
      activeNodeIdRef.current && removedIds.has(activeNodeIdRef.current),
    );
    const draftWasRemoved = Boolean(
      draftRef.current && removedIds.has(draftRef.current.sourceNodeId),
    );
    const shouldReturnToParent = activeWasRemoved || draftWasRemoved;

    setWorkspace((current) => ({
      ...current,
      chats: current.chats.map((chat) => {
        if (chat.id !== activeChat.id) return chat;
        const updatedAt = timestamp();
        const nodes = Object.fromEntries(
          Object.entries(chat.nodes).filter(([id]) => !removedIds.has(id)),
        );
        Object.values(nodes).forEach((remainingNode) => {
          const inlineElaborations = remainingNode.inlineElaborations?.map((elaboration) =>
            elaboration.furtherElaborationNodeId &&
            removedIds.has(elaboration.furtherElaborationNodeId)
              ? { ...elaboration, furtherElaborationNodeId: undefined, updatedAt }
              : elaboration,
          );
          if (
            inlineElaborations?.some(
              (elaboration, index) => elaboration !== remainingNode.inlineElaborations?.[index],
            )
          ) {
            nodes[remainingNode.id] = {
              ...remainingNode,
              inlineElaborations,
              updatedAt,
            };
          }
        });
        const currentParent = nodes[parent.id];
        if (
          currentParent?.sourceEditUndo &&
          node.anchor?.sourceMessageId === currentParent.sourceEditUndo.sourceMessageId
        ) {
          nodes[parent.id] = {
            ...currentParent,
            sourceEditUndo: undefined,
            updatedAt,
          };
        }
        return {
          ...chat,
          updatedAt,
          nodes,
        };
      }),
    }));
    setSelection(null);
    setDefinitionPopover((current) =>
      current && removedIds.has(current.nodeId) ? null : current,
    );
    setComposerInsertion((current) =>
      current && removedIds.has(current.nodeId) ? null : current,
    );
    setThreadScrollRequest((current) =>
      current && removedIds.has(current.nodeId) ? null : current,
    );
    setRenamingNodeId((current) =>
      current && removedIds.has(current) ? null : current,
    );
    setBranchMenuOpen(null);

    if (draftWasRemoved) {
      draftReturnView.current = null;
      setDraft(null);
    }
    if (shouldReturnToParent) {
      historyAction.current = "push";
      setActiveNodeId(parent.id);
      setFocusMaximized(parent.id !== activeChat.rootId);
      if (node.anchor) {
        setThreadScrollRequest({
          id: newId(),
          nodeId: parent.id,
          anchor: node.anchor,
        });
      }
    }
  };

  useEffect(() => {
    setLoadError("");
    fetchWorkspaceIndex(runtime.mode)
      .then(async ({ state, revision }) => {
        const requestedView = readViewLocation();
        const chatIndexEntry = requestedView.chatId
          ? state.chats.find((item) => item.id === requestedView.chatId) ?? null
          : null;
        const chat = chatIndexEntry
          ? chatWithIndexMetadata(
              await fetchWorkspaceChat(runtime.mode, chatIndexEntry.id),
              chatIndexEntry,
            )
          : null;
        const requestedNode =
          chat && requestedView.nodeId && chat.nodes[requestedView.nodeId]
            ? requestedView.nodeId
            : chat?.rootId ?? null;
        const nextState: WorkspaceState = {
          ...state,
          chats: chat
            ? state.chats.map((item) => (item.id === chat.id ? chat : item))
            : state.chats,
          activeChatId: chat?.id ?? null,
          settings: {
            ...state.settings,
            mobileSelectionActions: normalizedMobileSelectionActions(
              state.settings.mobileSelectionActions,
            ),
          },
        };
        hostedRevisionRef.current = revision;
        lastSavedWorkspaceRef.current = nextState;
        workspaceRef.current = nextState;
        setWorkspace(nextState);
        setDrawerWidth(state.settings.focusDrawerWidth ?? 440);
        setActiveNodeId(requestedNode);
        const requestedThread = requestedNode ? chat?.nodes[requestedNode] : null;
        if (
          chat &&
          requestedThread?.parentId === chat.rootId &&
          requestedThread.anchor
        ) {
          setThreadScrollRequest({
            id: newId(),
            nodeId: chat.rootId,
            anchor: requestedThread.anchor,
          });
        }
        setFocusMaximized(
          Boolean(chat && requestedNode !== chat.rootId && requestedView.maximized),
        );
        try {
          const [draftRecord, records] = await Promise.all([
            readRecoveryDraft(recoveryOwnerKey),
            listRecoverySnapshots(recoveryOwnerKey),
          ]);
          setRecoveryRecords(records);
          if (
            draftRecord &&
            workspaceContentSignature(draftRecord.workspace) !==
              workspaceContentSignature(nextState)
          ) {
            setRecoveryFound(draftRecord);
          } else if (draftRecord) {
            await clearRecoveryDraft(recoveryOwnerKey);
            setRecoveryRecords((current) =>
              current.filter((record) => record.id !== draftRecord.id),
            );
          }
        } catch {
          // IndexedDB recovery is an additional safety layer; workspace loading remains usable.
        }
      })
      .catch((error) => {
        if (runtime.mode === "local") {
          lastSavedWorkspaceRef.current = DEFAULT_STATE;
          setWorkspace(DEFAULT_STATE);
        } else {
          setLoadError(error instanceof Error ? error.message : "Could not load your workspace");
        }
      })
      .finally(() => setLoaded(true));
  }, [recoveryOwnerKey, runtime.mode]);

  useEffect(() => {
    if (!loaded) return;
    const applyLocation = async () => {
      const sequence = ++locationLoadSequenceRef.current;
      const requestedView = readViewLocation();
      let state = workspaceRef.current;
      const chatIndexEntry = requestedView.chatId
        ? state.chats.find((item) => item.id === requestedView.chatId) ?? null
        : null;
      let chat = chatIndexEntry;
      if (chatIndexEntry && !isChatLoaded(chatIndexEntry)) {
        try {
          chat = await ensureChatLoaded(chatIndexEntry.id);
          state = workspaceRef.current;
        } catch (error) {
          if (sequence === locationLoadSequenceRef.current) {
            window.alert(error instanceof Error ? error.message : "Could not load this chat");
          }
          return;
        }
      }
      if (sequence !== locationLoadSequenceRef.current) return;
      const nodeId =
        chat && requestedView.nodeId && chat.nodes[requestedView.nodeId]
          ? requestedView.nodeId
          : chat?.rootId ?? null;
      const previousNodeId = activeNodeIdRef.current;
      const previousNode =
        chat && state.activeChatId === chat.id && previousNodeId
          ? chat.nodes[previousNodeId]
          : null;
      if (previousNode?.parentId === nodeId && previousNode.anchor && nodeId) {
        setThreadScrollRequest({
          id: newId(),
          nodeId,
          anchor: previousNode.anchor,
        });
      }
      historyAction.current = "replace";
      setWorkspace((current) => ({ ...current, activeChatId: chat?.id ?? null }));
      setActiveNodeId(nodeId);
      setFocusMaximized(Boolean(chat && nodeId !== chat.rootId && requestedView.maximized));
      setDraft(null);
      setSelection(null);
      setAnnotationMenu(null);
      setAnnotationMove(null);
      setDefinitionPopover(null);
      setChatMenuOpen(false);
      setBranchMenuOpen(null);
    };
    const onPopState = () => void applyLocation();
    window.addEventListener("popstate", onPopState);
    return () => window.removeEventListener("popstate", onPopState);
  }, [loaded]);

  useEffect(() => {
    if (!loaded) return;
    const url = viewUrl(activeChat, activeNode?.id ?? null, focusMaximized);
    const currentUrl = `${window.location.pathname}${window.location.search}`;
    const method = historyAction.current;
    historyAction.current = "replace";
    if (url !== currentUrl) {
      const state = {
        chatId: activeChat?.id ?? null,
        nodeId: activeNode?.id ?? null,
        maximized: Boolean(sideNode && focusMaximized),
      };
      if (method === "push") window.history.pushState(state, "", url);
      else window.history.replaceState(state, "", url);
    }
    document.title = activeChat
      ? sideNode
        ? `${sideNode.title} — ${activeChat.title} · Locus`
        : `${activeChat.title} · Locus`
      : "Locus";
  }, [loaded, activeChat?.id, activeChat?.title, activeNode?.id, activeNode?.title, focusMaximized]);

  useEffect(() => {
    fetch("/api/provider-connections", { cache: "no-store" })
      .then(async (response) => {
        const result = (await response.json().catch(() => ({}))) as {
          providers?: ProviderConnectionSummary[];
        };
        if (!response.ok || !result.providers) throw new Error("Could not load providers");
        return result.providers;
      })
      .then(setProviderConnections)
      .catch(() => setProviderConnections([]));
  }, []);

  useEffect(() => {
    if (
      managedProviderAppliedRef.current ||
      runtime.mode !== "hosted" ||
      !loaded ||
      !providerConnections.length ||
      workspace.chats.length > 0
    ) return;
    const currentProvider = workspace.settings.provider;
    if (providerConnections.find((connection) => connection.id === currentProvider)?.configured) {
      managedProviderAppliedRef.current = true;
      return;
    }
    const managedConnection = providerConnections.find((connection) => connection.source === "managed");
    if (!managedConnection) return;
    const managedProvider = managedConnection.id;
    managedProviderAppliedRef.current = true;
    setWorkspace((current) => {
      const providerModels = {
        ...current.settings.providerModels,
        [current.settings.provider]: current.settings.model,
      };
      const model = providerModels[managedProvider] || DEFAULT_PROVIDER_MODELS[managedConnection.kind];
      return {
        ...current,
        settings: {
          ...current.settings,
          provider: managedProvider,
          providerModels,
          model,
          reasoningEffort: compatibleReasoningEffort(
            managedConnection.kind,
            model,
            current.settings.reasoningEffort,
          ),
        },
      };
    });
  }, [loaded, providerConnections, runtime.mode, workspace.chats.length, workspace.settings.provider]);

  useEffect(() => {
    if (!loaded || providerKind(workspace.settings.provider) === "openai") {
      setProviderModels([]);
      setProviderModelsStatus("idle");
      return;
    }
    const controller = new AbortController();
    const timeout = window.setTimeout(() => {
      setProviderModelsStatus("loading");
      fetch(`/api/provider-connections/${encodeURIComponent(workspace.settings.provider)}/models`, {
        signal: controller.signal,
      })
        .then(async (response) => {
          const data = (await response.json().catch(() => ({}))) as
            | { models: ProviderModelOption[] }
            | ApiError;
          if (!response.ok || !("models" in data)) {
            throw new Error("error" in data ? data.error : "Could not load models");
          }
          return data.models;
        })
        .then((models) => {
          setProviderModels(models);
          setProviderModelsStatus("loaded");
        })
        .catch((error) => {
          if (error instanceof DOMException && error.name === "AbortError") return;
          setProviderModels([]);
          setProviderModelsStatus("error");
        });
    }, 450);
    return () => {
      window.clearTimeout(timeout);
      controller.abort();
    };
  }, [loaded, workspace.settings.provider, providerConnections]);

  useEffect(() => {
    if (!loaded || loadError || recoveryFound) return;
    const baseline = lastSavedWorkspaceRef.current;
    if (
      baseline &&
      !workspaceSyncChanges(baseline, workspace, hostedRevisionRef.current)
    ) {
      return;
    }
    if (recoveryDraftTimerRef.current !== null) {
      window.clearTimeout(recoveryDraftTimerRef.current);
    }
    const snapshot = workspace;
    recoveryDraftTimerRef.current = window.setTimeout(() => {
      recoveryDraftTimerRef.current = null;
      void writeRecoveryDraft(recoveryOwnerKey, snapshot)
        .then(() => listRecoverySnapshots(recoveryOwnerKey))
        .then(setRecoveryRecords)
        .catch(() => undefined);
    }, 250);
    return () => {
      if (recoveryDraftTimerRef.current !== null) {
        window.clearTimeout(recoveryDraftTimerRef.current);
        recoveryDraftTimerRef.current = null;
      }
    };
  }, [loaded, loadError, recoveryFound, recoveryOwnerKey, workspace]);

  useEffect(() => {
    if (!loaded || loadError) return;
    const currentBaseline = lastSavedWorkspaceRef.current;
    if (
      currentBaseline &&
      !workspaceSyncChanges(currentBaseline, workspace, hostedRevisionRef.current)
    ) {
      lastSavedWorkspaceRef.current = workspace;
      setSaveState("saved");
      setSaveFailure(null);
      saveRetryCountRef.current = 0;
      if (!recoveryFound) {
        void clearRecoveryDraft(recoveryOwnerKey)
          .then(() => listRecoverySnapshots(recoveryOwnerKey))
          .then(setRecoveryRecords)
          .catch(() => undefined);
      }
      return;
    }
    setSaveState("saving");
    const timeout = window.setTimeout(() => {
      const target = workspace;
      const markTargetSaved = () => {
        if (workspaceRef.current !== target) return;
        if (saveRetryTimerRef.current !== null) {
          window.clearTimeout(saveRetryTimerRef.current);
          saveRetryTimerRef.current = null;
        }
        saveRetryCountRef.current = 0;
        setSaveState("saved");
        setSaveFailure(null);
        void clearRecoveryDraft(recoveryOwnerKey)
          .then(() => {
            const now = Date.now();
            if (now - lastRecoveryArchiveRef.current > 10 * 60_000) {
              lastRecoveryArchiveRef.current = now;
              return archiveRecoverySnapshot(recoveryOwnerKey, target, "saved");
            }
          })
          .then(() => listRecoverySnapshots(recoveryOwnerKey))
          .then(setRecoveryRecords)
          .catch(() => undefined);
      };
      saveQueueRef.current = saveQueueRef.current
        .catch(() => undefined)
        .then(async () => {
          const baseline = lastSavedWorkspaceRef.current;
          if (!baseline) throw new Error("Workspace has not finished loading");
          const changes = workspaceSyncChanges(baseline, target, hostedRevisionRef.current);
          if (!changes) {
            lastSavedWorkspaceRef.current = target;
            markTargetSaved();
            return;
          }
          if (runtime.mode === "local") {
            const response = await fetch("/api/state/sync", {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify(changes),
            });
            if (!response.ok) {
              const result = (await response.json().catch(() => ({}))) as ApiError & {
                chatId?: string;
              };
              if (response.status === 409 && result.chatId) {
                const [remoteIndex, remoteChat] = await Promise.all([
                  fetchWorkspaceIndex("local"),
                  fetchWorkspaceChat("local", result.chatId),
                ]);
                const localChat = target.chats.find((chat) => chat.id === result.chatId);
                if (localChat) {
                  setWorkspaceConflict({
                    chatId: result.chatId,
                    localChat,
                    remoteState: mergeLoadedChatsIntoIndex(
                      remoteIndex.state,
                      lastSavedWorkspaceRef.current,
                      remoteChat,
                    ),
                    remoteRevision: 0,
                  });
                  throw new WorkspaceSaveConflictError(result.error ?? "Save conflict");
                }
              }
              const detail = result.error || `Save request failed with HTTP ${response.status}`;
              throw new Error(
                result.requestId ? `${detail} (request ${result.requestId})` : detail,
              );
            }
            lastSavedWorkspaceRef.current = target;
            markTargetSaved();
            return;
          }

          const response = await fetch("/api/workspace/sync", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            credentials: "same-origin",
            body: JSON.stringify(changes),
          });
          const result = (await response.json().catch(() => ({}))) as {
            revision?: number;
            error?: string;
            chatId?: string;
          };
          if (response.status === 401) {
            throw new Error(
              "Your session expired. Download an unsaved backup before signing in again or reloading this tab.",
            );
          }
          if (response.status === 409 && result.chatId) {
            const [remote, remoteChat] = await Promise.all([
              fetchWorkspaceIndex("hosted"),
              fetchWorkspaceChat("hosted", result.chatId),
            ]);
            const localChat = target.chats.find((chat) => chat.id === result.chatId);
            if (localChat) {
              setWorkspaceConflict({
                chatId: result.chatId,
                localChat,
                remoteState: mergeLoadedChatsIntoIndex(
                  remote.state,
                  lastSavedWorkspaceRef.current,
                  remoteChat,
                ),
                remoteRevision: remote.revision,
              });
              throw new WorkspaceSaveConflictError(result.error ?? "Save conflict");
            }
            throw new Error("The conflicting workspace could not be loaded safely.");
          }
          if (!response.ok || !Number.isSafeInteger(result.revision)) {
            const detail = result.error ?? `Save request failed with HTTP ${response.status}`;
            throw new Error(detail);
          }
          hostedRevisionRef.current = result.revision!;
          lastSavedWorkspaceRef.current = target;
          markTargetSaved();
        })
        .catch((error: unknown) => {
          setSaveState("error");
          if (error instanceof WorkspaceSaveConflictError) {
            setSaveFailure(null);
            return;
          }
          const message = saveFailureMessage(error);
          setSaveFailure(message);
          void archiveRecoverySnapshot(
            recoveryOwnerKey,
            workspaceRef.current,
            "failure",
          )
            .then(() => listRecoverySnapshots(recoveryOwnerKey))
            .then(setRecoveryRecords)
            .catch(() => undefined);
          if (saveRetryTimerRef.current === null && navigator.onLine) {
            const delays = [2_000, 5_000, 15_000, 30_000, 60_000];
            const delay = delays[
              Math.min(saveRetryCountRef.current, delays.length - 1)
            ];
            saveRetryCountRef.current += 1;
            saveRetryTimerRef.current = window.setTimeout(() => {
              saveRetryTimerRef.current = null;
              setSaveAttempt((attempt) => attempt + 1);
            }, delay);
          }
        });
    }, 350);
    return () => window.clearTimeout(timeout);
  }, [
    loaded,
    loadError,
    recoveryFound,
    recoveryOwnerKey,
    runtime.mode,
    saveAttempt,
    workspace,
  ]);

  useEffect(() => {
    if (saveState === "saved") return;
    const warnBeforeLeaving = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      event.returnValue = "";
    };
    window.addEventListener("beforeunload", warnBeforeLeaving);
    return () => window.removeEventListener("beforeunload", warnBeforeLeaving);
  }, [saveState]);

  useEffect(() => {
    const retryWhenOnline = () => {
      if (saveState !== "error" || workspaceConflict) return;
      if (saveRetryTimerRef.current !== null) {
        window.clearTimeout(saveRetryTimerRef.current);
        saveRetryTimerRef.current = null;
      }
      setSaveAttempt((attempt) => attempt + 1);
    };
    window.addEventListener("online", retryWhenOnline);
    return () => window.removeEventListener("online", retryWhenOnline);
  }, [saveState, workspaceConflict]);

  useEffect(() => {
    if (!loaded || !importingPdfSignature) return;
    let stopped = false;
    let timer: number | null = null;
    let polling = false;

    const poll = async () => {
      if (stopped || polling) return;
      polling = true;
      const imports = workspaceRef.current.chats
        .filter(
          (chat) =>
            chat.source?.kind === "pdf" &&
            chat.source.status === "importing",
        )
        .map((chat) => ({
          chatId: chat.id,
          jobId: chat.source!.jobId,
          documentId: chat.source!.documentId,
        }));
      await Promise.all(imports.map(async (item) => {
        try {
          const response = await fetch(
            `/api/pdf-imports/${encodeURIComponent(item.jobId)}`,
            { cache: "no-store", credentials: "same-origin" },
          );
          const job = (await response.json().catch(() => ({}))) as {
            status?: "queued" | "running" | "completed" | "failed";
            stage?: string;
            progress_current?: number;
            progress_total?: number;
            progress_message?: string | null;
            started_at?: string | null;
            error?: string | null;
          };
          if (!response.ok) return;
          if (job.status) {
            const progress: PdfImportProgress = {
              jobId: item.jobId,
              status: job.status,
              stage: PDF_IMPORT_STAGES.has(job.stage as PdfImportStage)
                ? job.stage as PdfImportStage
                : job.status === "queued"
                  ? "queued"
                  : "preparing",
              current: Number.isFinite(job.progress_current)
                ? Math.max(0, Number(job.progress_current))
                : 0,
              total: Number.isFinite(job.progress_total)
                ? Math.max(0, Number(job.progress_total))
                : 0,
              message: typeof job.progress_message === "string"
                ? job.progress_message
                : null,
              startedAt: typeof job.started_at === "string" ? job.started_at : null,
            };
            setPdfImportProgressByJob((current) => {
              const previous = current[item.jobId];
              if (
                previous &&
                previous.status === progress.status &&
                previous.stage === progress.stage &&
                previous.current === progress.current &&
                previous.total === progress.total &&
                previous.message === progress.message &&
                previous.startedAt === progress.startedAt
              ) return current;
              return { ...current, [item.jobId]: progress };
            });
          }
          if (job.status === "failed") {
            const updatedAt = timestamp();
            setWorkspace((current) => ({
              ...current,
              chats: current.chats.map((chat) => {
                if (
                  chat.id !== item.chatId ||
                  chat.source?.jobId !== item.jobId ||
                  chat.source.status !== "importing"
                ) return chat;
                const root = chat.nodes[chat.rootId];
                const error = job.error || "The PDF conversion failed.";
                return {
                  ...chat,
                  source: { ...chat.source, status: "error", error },
                  updatedAt,
                  nodes: {
                    ...chat.nodes,
                    [root.id]: {
                      ...root,
                      messages: root.messages.map((message) =>
                        message.role === "source"
                          ? {
                              ...message,
                              content: `# PDF import failed\n\n${error}`,
                              error: true,
                            }
                          : message,
                      ),
                      updatedAt,
                    },
                  },
                };
              }),
            }));
            return;
          }
          if (job.status !== "completed") return;

          const [markdownResponse, layoutResponse] = await Promise.all([
            fetch(
              `/api/pdf-documents/${encodeURIComponent(item.documentId)}/markdown`,
              { cache: "no-store", credentials: "same-origin" },
            ),
            fetch(
              `/api/pdf-documents/${encodeURIComponent(item.documentId)}/layout`,
              { cache: "no-store", credentials: "same-origin" },
            ).catch(() => null),
          ]);
          const markdown = await markdownResponse.text();
          if (!markdownResponse.ok) return;
          const layout = layoutResponse?.ok
            ? await layoutResponse.json().catch(() => null) as
                | { pages?: PdfPageFurniture[] }
                | null
            : null;
          const updatedAt = timestamp();
          setWorkspace((current) => ({
            ...current,
            chats: current.chats.map((chat) => {
              if (
                chat.id !== item.chatId ||
                chat.source?.jobId !== item.jobId ||
                chat.source.status !== "importing"
              ) return chat;
              const root = chat.nodes[chat.rootId];
              return {
                ...chat,
                source: {
                  ...chat.source,
                  status: "ready",
                  error: undefined,
                  pageFurniture: Array.isArray(layout?.pages)
                    ? layout.pages
                    : chat.source.pageFurniture,
                },
                updatedAt,
                nodes: {
                  ...chat.nodes,
                  [root.id]: {
                    ...root,
                    messages: root.messages.map((message) =>
                      message.role === "source"
                        ? { ...message, content: markdown, error: false }
                        : message,
                    ),
                    updatedAt,
                  },
                },
              };
            }),
          }));
        } catch {
          // Durable jobs continue server-side. Transient polling failures retry.
        }
      }));
      polling = false;
      if (!stopped) timer = window.setTimeout(poll, 2_000);
    };

    void poll();
    return () => {
      stopped = true;
      if (timer !== null) window.clearTimeout(timer);
    };
  }, [importingPdfSignature, loaded]);

  useEffect(() => {
    const close = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setSelection(null);
        setAnnotationMenu(null);
        setAnnotationMove(null);
        setDefinitionPopover(null);
        window.getSelection()?.removeAllRanges();
        closeElaborationDraft();
        setSettingsOpen(false);
        setStudyToolsOpen(null);
        setProvidersOpen(false);
        setCustomInstructionsOpen(false);
        setPromptProfilesOpen(false);
        setRecoveryCenterOpen(false);
        setStudyExportOpen(false);
        setChatMenuOpen(false);
        setBranchMenuOpen(null);
        setRenamingNodeId(null);
        setCategoryMenuId(null);
        setCategoryEditor(null);
        setJsonImportOpen(false);
        setSharedChatsOpen(false);
        setShareResult(null);
        setShareError("");
        if (!sourceRewriteController.current) setSourceRewrite(null);
      }
    };
    window.addEventListener("keydown", close);
    return () => window.removeEventListener("keydown", close);
  }, []);

  const updateChat = (chatId: string, update: (chat: ChatTree) => ChatTree) => {
    setWorkspace((current) => ({
      ...current,
      chats: current.chats.map((chat) => (chat.id === chatId ? update(chat) : chat)),
    }));
  };

  const openAnnotationContextMenu = (
    nodeId: string,
    target: AnnotationTarget,
    point: { left: number; top: number },
  ) => {
    const chat = workspaceRef.current.chats.find(
      (candidate) => candidate.id === workspaceRef.current.activeChatId,
    );
    if (!chat) return;
    const anchor = annotationAnchor(chat, nodeId, target);
    if (!anchor) return;
    setSelection(null);
    setDefinitionPopover(null);
    setAnnotationMove(null);
    setAnnotationMenu({
      chatId: chat.id,
      nodeId,
      target,
      anchor,
      left: point.left,
      top: point.top,
    });
  };

  const beginAnnotationMove = () => {
    if (!annotationMenu) return;
    setAnnotationMove({
      chatId: annotationMenu.chatId,
      nodeId: annotationMenu.nodeId,
      target: annotationMenu.target,
      originalAnchor: annotationMenu.anchor,
      error: "",
    });
    setAnnotationMenu(null);
    setSelection(null);
    window.getSelection()?.removeAllRanges();
  };

  const handlePassageSelection = (nextSelection: SelectionDraft) => {
    if (!annotationMove) {
      setAnnotationMenu(null);
      setSelection(nextSelection);
      return;
    }
    if (annotationMove.candidate) return;
    if (
      nextSelection.sourceNodeId !== annotationMove.nodeId ||
      nextSelection.sourceMessageId !== annotationMove.originalAnchor.sourceMessageId
    ) {
      setAnnotationMove((current) =>
        current
          ? {
              ...current,
              error: "Select a new passage inside the same message as the annotation.",
            }
          : current,
      );
      window.getSelection()?.removeAllRanges();
      return;
    }
    setAnnotationMove((current) =>
      current ? { ...current, candidate: nextSelection, error: "" } : current,
    );
    setSelection(null);
    window.requestAnimationFrame(() => window.getSelection()?.removeAllRanges());
  };

  const cancelAnnotationMove = () => {
    setAnnotationMenu(null);
    setAnnotationMove(null);
    setSelection(null);
    window.getSelection()?.removeAllRanges();
  };

  const confirmAnnotationMove = () => {
    if (!annotationMove?.candidate) return;
    const updatedAt = timestamp();
    const nextAnchor = anchorFromDraft(annotationMove.candidate);
    updateChat(annotationMove.chatId, (chat) =>
      moveAnnotation(
        chat,
        annotationMove.nodeId,
        annotationMove.target,
        nextAnchor,
        updatedAt,
      ),
    );
    setAnnotationMove(null);
    setSelection(null);
    window.getSelection()?.removeAllRanges();
  };

  const refreshRecoveryRecords = () => {
    void listRecoverySnapshots(recoveryOwnerKey)
      .then(setRecoveryRecords)
      .catch(() => undefined);
  };

  const restoreRecoveryRecord = (record: RecoveryRecord) => {
    const recoveredSettings = record.workspace.settings as Partial<
      WorkspaceState["settings"]
    >;
    const restored = {
      ...record.workspace,
      settings: {
        ...DEFAULT_STATE.settings,
        ...recoveredSettings,
        providerModels: {
          ...DEFAULT_STATE.settings.providerModels,
          ...(recoveredSettings.providerModels ?? {}),
        },
        definitionModels: {
          ...DEFAULT_STATE.settings.definitionModels,
          ...(recoveredSettings.definitionModels ?? {}),
        },
        visualizationModels: {
          ...DEFAULT_STATE.settings.visualizationModels,
          ...(recoveredSettings.visualizationModels ?? {}),
        },
        rewriteModels: {
          ...DEFAULT_STATE.settings.rewriteModels,
          ...(recoveredSettings.rewriteModels ?? {}),
        },
        promptProfiles: recoveredSettings.promptProfiles ?? [],
        promptProfileAssignments:
          recoveredSettings.promptProfileAssignments ?? {},
        mobileSelectionActions:
          normalizedMobileSelectionActions(
            recoveredSettings.mobileSelectionActions ??
              DEFAULT_STATE.settings.mobileSelectionActions,
          ),
      },
      activeChatId:
        record.workspace.activeChatId &&
        record.workspace.chats.some((chat) => chat.id === record.workspace.activeChatId)
          ? record.workspace.activeChatId
          : null,
    };
    workspaceRef.current = restored;
    setWorkspace(restored);
    const chat = restored.chats.find((item) => item.id === restored.activeChatId);
    setActiveNodeId(chat?.rootId ?? null);
    setRecoveryFound(null);
    setRecoveryCenterOpen(false);
    setSaveState("saving");
    setSaveAttempt((attempt) => attempt + 1);
  };

  const discardRecoveryDraft = () => {
    void clearRecoveryDraft(recoveryOwnerKey)
      .then(() => listRecoverySnapshots(recoveryOwnerKey))
      .then(setRecoveryRecords)
      .catch(() => undefined);
    setRecoveryFound(null);
  };

  const createManualRecoverySnapshot = () => {
    void archiveRecoverySnapshot(
      recoveryOwnerKey,
      workspaceRef.current,
      "manual",
    )
      .then(() => listRecoverySnapshots(recoveryOwnerKey))
      .then(setRecoveryRecords)
      .catch(() => undefined);
  };

  const resolveWorkspaceConflict = (
    choice: "local" | "remote" | "both",
  ) => {
    const conflict = workspaceConflict;
    const baseline = lastSavedWorkspaceRef.current;
    if (!conflict || !baseline) return;
    const local = workspaceRef.current;
    const remote = conflict.remoteState;
    const localChanges = workspaceSyncChanges(
      baseline,
      local,
      hostedRevisionRef.current,
    );
    const remoteChats = new Map(remote.chats.map((chat) => [chat.id, chat]));
    let duplicateChatId: string | null = null;

    if (localChanges?.upsertChats) {
      localChanges.upsertChats.forEach((chat) => {
        if (chat.id !== conflict.chatId) remoteChats.set(chat.id, chat);
      });
    }
    if (localChanges?.deleteChatIds) {
      localChanges.deleteChatIds.forEach((chatId) => {
        if (chatId !== conflict.chatId) remoteChats.delete(chatId);
      });
    }

    if (choice === "local") {
      remoteChats.set(conflict.chatId, conflict.localChat);
    } else if (choice === "both") {
      const duplicate = {
        ...cloneChatForImport(conflict.localChat, newId()),
        title: `${conflict.localChat.title} (recovered copy)`,
        pinned: false,
        updatedAt: timestamp(),
      };
      duplicateChatId = duplicate.id;
      remoteChats.set(duplicate.id, duplicate);
    }

    const next: WorkspaceState = {
      ...remote,
      settings: localChanges?.settings ?? remote.settings,
      categories: localChanges?.categories ?? remote.categories,
      chats: [...remoteChats.values()],
      activeChatId:
        duplicateChatId ??
        (local.activeChatId && remoteChats.has(local.activeChatId)
          ? local.activeChatId
          : remoteChats.has(conflict.chatId)
            ? conflict.chatId
            : null),
    };
    hostedRevisionRef.current = conflict.remoteRevision;
    lastSavedWorkspaceRef.current = {
      ...remote,
      activeChatId: next.activeChatId,
    };
    workspaceRef.current = next;
    setWorkspace(next);
    const nextActiveChat = next.chats.find((chat) => chat.id === next.activeChatId);
    if (!nextActiveChat?.nodes[activeNodeIdRef.current ?? ""]) {
      setActiveNodeId(nextActiveChat?.rootId ?? null);
    }
    setWorkspaceConflict(null);
    setSaveState("saving");
    setSaveAttempt((attempt) => attempt + 1);
  };

  const navigateToStudyLocation = async (location: StudyToolsNavigation) => {
    let chat = workspaceRef.current.chats.find(
      (candidate) => candidate.id === location.chatId,
    );
    if (!chat) return;
    try {
      if (!isChatLoaded(chat)) chat = await ensureChatLoaded(chat.id);
    } catch (error) {
      window.alert(error instanceof Error ? error.message : "Could not load this chat");
      return;
    }
    const node = chat.nodes[location.nodeId];
    if (!node) return;
    historyAction.current = "push";
    setWorkspace((current) => ({ ...current, activeChatId: chat.id }));
    setActiveNodeId(node.id);
    setFocusMaximized(false);
    setSidebarOpen(false);
    setStudyToolsOpen(null);
    setSelection(null);
    setDefinitionPopover(null);
    if (location.anchor) {
      setThreadScrollRequest({
        id: newId(),
        nodeId: node.id,
        anchor: location.anchor,
      });
    }
  };

  const repairAnnotationManually = async (item: AnnotationIntegrityItem) => {
    setStudyToolsOpen(null);
    await navigateToStudyLocation({
      chatId: item.chatId,
      nodeId: item.nodeId,
      anchor: item.anchor,
      annotation: item.target,
    });
    setAnnotationMove({
      chatId: item.chatId,
      nodeId: item.nodeId,
      target: item.target,
      originalAnchor: item.anchor,
      error: "",
    });
  };

  const autoRepairAnnotations = (items: AnnotationIntegrityItem[]) => {
    const byChat = new Map<string, AnnotationIntegrityItem[]>();
    items.forEach((item) => {
      if (!item.suggestedAnchor) return;
      const current = byChat.get(item.chatId);
      if (current) current.push(item);
      else byChat.set(item.chatId, [item]);
    });
    byChat.forEach((chatItems, chatId) => {
      updateChat(chatId, (chat) =>
        chatItems.reduce(
          (current, item) =>
            item.suggestedAnchor
              ? moveAnnotation(
                  current,
                  item.nodeId,
                  item.target,
                  item.suggestedAnchor,
                  timestamp(),
                )
              : current,
          chat,
        ),
      );
    });
  };

  const shareActiveChat = async () => {
    const chatId = workspaceRef.current.activeChatId;
    if (runtime.mode !== "hosted" || !chatId || shareCreating) return;
    setShareCreating(true);
    setShareError("");
    try {
      // Let the debounced workspace save enqueue, then wait for it. The server
      // creates the snapshot from its own persisted copy, never from client JSON.
      await new Promise<void>((resolve) => window.setTimeout(resolve, 400));
      await saveQueueRef.current;
      const persistedChat = lastSavedWorkspaceRef.current?.chats.find((chat) => chat.id === chatId);
      const currentChat = workspaceRef.current.chats.find((chat) => chat.id === chatId);
      if (!persistedChat || !currentChat || persistedChat.updatedAt !== currentChat.updatedAt) {
        throw new Error("This chat has not finished saving yet. Try sharing again in a moment.");
      }
      const response = await fetch("/api/shares", {
        method: "POST",
        credentials: "same-origin",
        cache: "no-store",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ chatId }),
      });
      const result = (await response.json().catch(() => ({}))) as {
        share?: SharedChatSummary;
        error?: string;
      };
      if (!response.ok || !result.share) {
        throw new Error(result.error ?? "Could not create a public link");
      }
      setShareResult(result.share);
    } catch (reason) {
      setShareError(reason instanceof Error ? reason.message : "Could not create a public link");
    } finally {
      setShareCreating(false);
    }
  };

  const updateAssistantMessage = (
    chatId: string,
    nodeId: string,
    assistantId: string,
    update: (message: Message) => Message,
    touchChat = false,
  ) => {
    updateChat(chatId, (chat) => {
      const node = chat.nodes[nodeId];
      if (!node) return chat;
      let changed = false;
      const messages = node.messages.map((message) => {
        if (message.id !== assistantId) return message;
        changed = true;
        return update(message);
      });
      const messageRevisions = Object.fromEntries(
        Object.entries(node.messageRevisions ?? {}).map(([groupId, group]) => [
          groupId,
          {
            ...group,
            variants: group.variants.map((variant) => {
              if (variant.assistantMessage.id !== assistantId) return variant;
              changed = true;
              return { ...variant, assistantMessage: update(variant.assistantMessage) };
            }),
          },
        ]),
      );
      const responseRevisions = node.responseRevisions
        ? Object.fromEntries(
            Object.entries(node.responseRevisions).map(([groupId, group]) => [
              groupId,
              {
                ...group,
                responses: group.responses.map((response) => {
                  if (response.id !== assistantId) return response;
                  changed = true;
                  return update(response);
                }),
              },
            ]),
          )
        : undefined;
      if (!changed) return chat;
      const updatedAt = touchChat ? timestamp() : chat.updatedAt;
      return {
        ...chat,
        updatedAt,
        nodes: {
          ...chat.nodes,
          [nodeId]: {
            ...node,
            updatedAt: touchChat ? updatedAt : node.updatedAt,
            messages,
            messageRevisions,
            responseRevisions,
          },
        },
      };
    });
  };

  const updateDefinition = (
    chatId: string,
    nodeId: string,
    definitionId: string,
    update: (definition: InlineDefinition) => InlineDefinition,
  ) => {
    updateChat(chatId, (chat) => {
      const node = chat.nodes[nodeId];
      if (!node?.definitions?.some((definition) => definition.id === definitionId)) {
        return chat;
      }
      const updatedAt = timestamp();
      return {
        ...chat,
        updatedAt,
        nodes: {
          ...chat.nodes,
          [nodeId]: {
            ...node,
            updatedAt,
            definitions: node.definitions.map((definition) =>
              definition.id === definitionId ? update(definition) : definition,
            ),
          },
        },
      };
    });
  };

  const updateVisualization = (
    chatId: string,
    nodeId: string,
    visualizationId: string,
    update: (visualization: InlineVisualization) => InlineVisualization,
  ) => {
    updateChat(chatId, (chat) => {
      const node = chat.nodes[nodeId];
      if (!node?.visualizations?.some((visualization) => visualization.id === visualizationId)) {
        return chat;
      }
      const updatedAt = timestamp();
      return {
        ...chat,
        updatedAt,
        nodes: {
          ...chat.nodes,
          [nodeId]: {
            ...node,
            updatedAt,
            visualizations: node.visualizations.map((visualization) =>
              visualization.id === visualizationId ? update(visualization) : visualization,
            ),
          },
        },
      };
    });
  };

  const updateInlineElaboration = (
    chatId: string,
    nodeId: string,
    elaborationId: string,
    update: (elaboration: InlineElaboration) => InlineElaboration,
  ) => {
    updateChat(chatId, (chat) => {
      const node = chat.nodes[nodeId];
      if (!node?.inlineElaborations?.some((item) => item.id === elaborationId)) {
        return chat;
      }
      const updatedAt = timestamp();
      return {
        ...chat,
        updatedAt,
        nodes: {
          ...chat.nodes,
          [nodeId]: {
            ...node,
            updatedAt,
            inlineElaborations: node.inlineElaborations.map((elaboration) =>
              elaboration.id === elaborationId ? update(elaboration) : elaboration,
            ),
          },
        },
      };
    });
  };

  const discardAssistantDelta = (assistantId: string) => {
    assistantDeltaBuffers.current.delete(assistantId);
    if (
      assistantDeltaBuffers.current.size === 0 &&
      assistantDeltaFrame.current !== null
    ) {
      window.cancelAnimationFrame(assistantDeltaFrame.current);
      assistantDeltaFrame.current = null;
    }
  };

  const flushAssistantDeltas = () => {
    if (assistantDeltaFrame.current !== null) {
      window.cancelAnimationFrame(assistantDeltaFrame.current);
    }
    assistantDeltaFrame.current = null;
    const pending = Array.from(assistantDeltaBuffers.current.entries());
    assistantDeltaBuffers.current.clear();
    pending.forEach(([assistantId, buffered]) => {
      updateAssistantMessage(
        buffered.chatId,
        buffered.nodeId,
        assistantId,
        (message) => ({
          ...message,
          content: `${message.content}${buffered.delta}`,
        }),
      );
    });
  };

  const finishAssistant = (
    chatId: string,
    nodeId: string,
    assistantId: string,
    content: string,
    error = false,
    generation?: GenerationMetrics,
  ) => {
    discardAssistantDelta(assistantId);
    updateAssistantMessage(
      chatId,
      nodeId,
      assistantId,
      (message) => ({
        ...message,
        content,
        pending: false,
        error,
        stopped: false,
        generation,
      }),
      true,
    );
  };

  const appendAssistantDelta = (
    chatId: string,
    nodeId: string,
    assistantId: string,
    delta: string,
  ) => {
    const buffered = assistantDeltaBuffers.current.get(assistantId);
    if (buffered) buffered.delta += delta;
    else assistantDeltaBuffers.current.set(assistantId, { chatId, nodeId, delta });
    if (assistantDeltaFrame.current === null) {
      assistantDeltaFrame.current = window.requestAnimationFrame(flushAssistantDeltas);
    }
  };

  const replaceAssistantContent = (
    chatId: string,
    nodeId: string,
    assistantId: string,
    content: string,
  ) => {
    discardAssistantDelta(assistantId);
    updateAssistantMessage(chatId, nodeId, assistantId, (message) => ({
      ...message,
      content,
    }));
  };

  const markAssistantStopped = (
    chatId: string,
    nodeId: string,
    assistantId: string,
    generation?: GenerationMetrics,
    content?: string,
  ) => {
    discardAssistantDelta(assistantId);
    updateAssistantMessage(
      chatId,
      nodeId,
      assistantId,
      (message) => ({
        ...message,
        pending: false,
        error: false,
        stopped: true,
        generation,
        ...(content === undefined ? {} : { content }),
      }),
      true,
    );
  };

  const askModel = async (
    chat: ChatTree,
    nodeId: string,
    userMessage: Message,
    assistantId: string,
    requestId: string,
    anchor?: HighlightAnchor,
  ) => {
    const controller = new AbortController();
    responseControllers.current.set(assistantId, controller);
    try {
      const result = await modelRequest(
        requestId,
        {
          provider: workspace.settings.provider,
          localBaseUrl: workspace.settings.localBaseUrl,
          model: workspace.settings.model,
          reasoningEffort: workspace.settings.reasoningEffort,
          maxOutputTokens: workspace.settings.maxOutputTokens,
          customInstructions: instructionsForPurpose(workspace.settings, "chat"),
          context: await contextForAnchoredRequest(
            chat,
            nodeId,
            [userMessage.id, assistantId],
            anchor,
          ),
          message: userMessage.content,
          anchor,
        },
        (delta) => appendAssistantDelta(chat.id, nodeId, assistantId, delta),
        (content) => replaceAssistantContent(chat.id, nodeId, assistantId, content),
        controller.signal,
      );
      if (controller.signal.aborted) return;
      if (result.stopped) {
        markAssistantStopped(
          chat.id,
          nodeId,
          assistantId,
          result.generation,
          result.content,
        );
      }
      else finishAssistant(chat.id, nodeId, assistantId, result.content, false, result.generation);
    } catch (error) {
      if (controller.signal.aborted) return;
      finishAssistant(
        chat.id,
        nodeId,
        assistantId,
        error instanceof Error ? error.message : "The request failed",
        true,
        error instanceof GenerationStreamError ? error.generation : undefined,
      );
    } finally {
      if (responseControllers.current.get(assistantId) === controller) {
        responseControllers.current.delete(assistantId);
      }
    }
  };

  const askDefinition = async (
    chat: ChatTree,
    nodeId: string,
    definition: InlineDefinition,
  ) => {
    if (!definition.requestId) return;
    const node = chat.nodes[nodeId];
    const sourceMessage = node
      ? messagesForNode(node).find(
          (message) => message.id === definition.anchor.sourceMessageId,
        )
      : null;
    const sourceElaboration = node?.inlineElaborations?.find(
      (elaboration) => elaboration.id === definition.anchor.sourceMessageId,
    );
    const source = sourceMessage
      ? { role: sourceMessage.role, content: sourceMessage.content }
      : sourceElaboration
        ? {
            role: "assistant" as const,
            content: activeEditContent(node!, sourceElaboration.id, sourceElaboration.content),
          }
        : null;
    if (!node || !source) {
      updateDefinition(chat.id, nodeId, definition.id, (current) => ({
        ...current,
        content: "The selected content is no longer available.",
        pending: false,
        error: true,
      }));
      return;
    }
    const controller = new AbortController();
    responseControllers.current.set(definition.id, controller);
    try {
      const sourceContext = (
        await tokenContextWindowForAnchor(source.content, definition.anchor)
      ).content;
      const definitionModel =
        workspace.settings.definitionModels[workspace.settings.definitionProvider]?.trim() ||
        DEFAULT_DEFINITION_MODELS[providerKind(workspace.settings.definitionProvider)];
      const result = await modelRequest(
        definition.requestId,
        {
          provider: workspace.settings.definitionProvider,
          model: definitionModel,
          reasoningEffort: compatibleReasoningEffort(
            providerKind(workspace.settings.definitionProvider),
            definitionModel,
            workspace.settings.definitionReasoningEfforts[
              workspace.settings.definitionProvider
            ] || "medium",
          ),
          maxOutputTokens: workspace.settings.maxOutputTokens,
          customInstructions: instructionsForPurpose(workspace.settings, "definition"),
          context: [
            {
              title: node.title,
              messages: [
                {
                  role: source.role,
                  content: sourceContext,
                },
              ],
            },
          ],
          message:
            `Define or explain only the selected passage in one concise paragraph. Return the paragraph directly: no heading, list, preamble, follow-up question, or second paragraph. Preserve useful mathematical notation with inline LaTeX.${
              definition.hint?.trim()
                ? `\n\nUse the following as private guidance for emphasis or framing. Do not quote it, mention it, or describe it as an instruction in the answer:\n<definition_guidance>\n${definition.hint.trim()}\n</definition_guidance>`
                : ""
            }`,
          anchor: definition.anchor,
          purpose: "definition",
        },
        () => undefined,
        () => undefined,
        controller.signal,
      );
      if (controller.signal.aborted) return;
      const content = oneParagraph(result.content);
      updateDefinition(chat.id, nodeId, definition.id, (current) => ({
        ...current,
        content: content || "No definition was returned.",
        pending: false,
        error: result.stopped || !content,
        generation: result.generation,
      }));
    } catch (error) {
      if (controller.signal.aborted) return;
      updateDefinition(chat.id, nodeId, definition.id, (current) => ({
        ...current,
        content: error instanceof Error ? error.message : "The definition request failed",
        pending: false,
        error: true,
        generation:
          error instanceof GenerationStreamError ? error.generation : undefined,
      }));
    } finally {
      if (responseControllers.current.get(definition.id) === controller) {
        responseControllers.current.delete(definition.id);
      }
    }
  };

  const stopDefinition = async (
    chatId: string,
    nodeId: string,
    definitionId: string,
  ) => {
    const chat = workspaceRef.current.chats.find((item) => item.id === chatId);
    const definition = chat?.nodes[nodeId]?.definitions?.find(
      (item) => item.id === definitionId,
    );
    if (!definition?.pending || !definition.requestId) return;
    try {
      const response = await fetch(
        `/api/respond/${encodeURIComponent(definition.requestId)}/abort`,
        { method: "POST" },
      );
      if (!response.ok) {
        const data = (await response.json().catch(() => ({}))) as ApiError;
        throw new Error(data.error ?? "The server could not stop this definition");
      }
      const data = (await response.json()) as {
        stopped: boolean;
        generation: GenerationMetrics;
      };
      responseControllers.current.get(definition.id)?.abort();
      updateDefinition(chatId, nodeId, definitionId, (current) => ({
        ...current,
        content: "Definition stopped.",
        pending: false,
        error: true,
        generation: data.generation,
      }));
    } catch (error) {
      window.alert(
        error instanceof Error ? error.message : "The definition could not be stopped",
      );
    }
  };

  const regenerateDefinition = (
    chatId: string,
    nodeId: string,
    definitionId: string,
    hint: string,
  ) => {
    const chat = workspaceRef.current.chats.find((item) => item.id === chatId);
    const node = chat?.nodes[nodeId];
    const definition = node?.definitions?.find((item) => item.id === definitionId);
    if (!chat || !node || !definition || definition.pending) return;

    const regenerated: InlineDefinition = {
      ...definition,
      content: "",
      hint: hint.trim(),
      draft: false,
      pending: true,
      error: false,
      requestId: newId(),
      generation: undefined,
    };
    const updatedAt = timestamp();
    const nextChat: ChatTree = {
      ...chat,
      updatedAt,
      nodes: {
        ...chat.nodes,
        [nodeId]: {
          ...node,
          updatedAt,
          definitions: (node.definitions ?? []).map((item) =>
            item.id === definitionId ? regenerated : item,
          ),
        },
      },
    };
    setWorkspace((current) => ({
      ...current,
      chats: current.chats.map((item) => item.id === chatId ? nextChat : item),
    }));
    void askDefinition(nextChat, nodeId, regenerated);
  };

  const deleteDefinition = (
    chatId: string,
    nodeId: string,
    definitionId: string,
  ) => {
    const chat = workspaceRef.current.chats.find((item) => item.id === chatId);
    const definition = chat?.nodes[nodeId]?.definitions?.find(
      (item) => item.id === definitionId,
    );
    if (!chat || !definition || definition.pending) return;
    if (!window.confirm("Delete this definition?")) return;

    updateChat(chatId, (current) => {
      const node = current.nodes[nodeId];
      if (!node) return current;
      const updatedAt = timestamp();
      return {
        ...current,
        updatedAt,
        nodes: {
          ...current.nodes,
          [nodeId]: {
            ...node,
            updatedAt,
            sourceEditUndo:
              node.sourceEditUndo?.sourceMessageId === definition.anchor.sourceMessageId
                ? undefined
                : node.sourceEditUndo,
            definitions: (node.definitions ?? []).filter(
              (item) => item.id !== definitionId,
            ),
          },
        },
      };
    });
    setDefinitionPopover((current) =>
      current?.chatId === chatId &&
      current.nodeId === nodeId &&
      current.definitionId === definitionId
        ? null
        : current,
    );
  };

  const askInlineElaboration = async (
    chat: ChatTree,
    nodeId: string,
    elaboration: InlineElaboration,
  ) => {
    if (!elaboration.requestId) return;
    const node = chat.nodes[nodeId];
    const sourceMessage = node
      ? messagesForNode(node).find(
          (message) => message.id === elaboration.anchor.sourceMessageId,
        )
      : null;
    if (!node || !sourceMessage) {
      updateInlineElaboration(chat.id, nodeId, elaboration.id, (current) => ({
        ...current,
        content: "The selected message is no longer available.",
        pending: false,
        error: true,
        requestId: undefined,
        updatedAt: timestamp(),
      }));
      return;
    }

    const controller = new AbortController();
    responseControllers.current.set(elaboration.id, controller);
    try {
      const settings = workspaceRef.current.settings;
      const sourceContext = (
        await tokenContextWindowForAnchor(
          sourceMessage.content,
          elaboration.anchor,
        )
      ).content;
      const result = await modelRequest(
        elaboration.requestId,
        {
          provider: settings.provider,
          model: settings.model,
          reasoningEffort: settings.reasoningEffort,
          maxOutputTokens: settings.maxOutputTokens,
          customInstructions: instructionsForPurpose(settings, "inline-elaboration"),
          context: [
            {
              title: node.title,
              messages: [{ role: sourceMessage.role, content: sourceContext }],
            },
          ],
          message: `Elucidate only the selected passage inline. Keep the response short: at most three compact paragraph-level blocks total. A block may be a short paragraph, a concise worked example, or a necessary displayed equation. Return the explanation directly with no heading, preamble, summary, follow-up question, or offer to continue.${
            elaboration.hint.trim()
              ? `\n\nUse the following as private guidance for what to clarify. Do not quote it, mention it, or describe it as an instruction:\n<inline_elaboration_guidance>\n${elaboration.hint.trim()}\n</inline_elaboration_guidance>`
              : ""
          }`,
          anchor: elaboration.anchor,
        },
        () => undefined,
        () => undefined,
        controller.signal,
      );
      if (controller.signal.aborted) return;
      const content = result.content.trim();
      updateInlineElaboration(chat.id, nodeId, elaboration.id, (current) => ({
        ...current,
        content: content || "No inline elaboration was returned.",
        pending: false,
        error: result.stopped || !content,
        requestId: undefined,
        generation: result.generation,
        updatedAt: timestamp(),
      }));
    } catch (error) {
      if (controller.signal.aborted) return;
      updateInlineElaboration(chat.id, nodeId, elaboration.id, (current) => ({
        ...current,
        content: error instanceof Error ? error.message : "The inline elaboration failed.",
        pending: false,
        error: true,
        requestId: undefined,
        generation:
          error instanceof GenerationStreamError ? error.generation : undefined,
        updatedAt: timestamp(),
      }));
    } finally {
      if (responseControllers.current.get(elaboration.id) === controller) {
        responseControllers.current.delete(elaboration.id);
      }
    }
  };

  const generateInlineElaboration = (
    chatId: string,
    nodeId: string,
    elaborationId: string,
    hint: string,
  ) => {
    const chat = workspaceRef.current.chats.find((item) => item.id === chatId);
    const node = chat?.nodes[nodeId];
    const elaboration = node?.inlineElaborations?.find((item) => item.id === elaborationId);
    if (!chat || !node || !elaboration || elaboration.pending) return;

    const updatedAt = timestamp();
    const pending: InlineElaboration = {
      ...elaboration,
      hint: hint.trim(),
      content: "",
      pending: true,
      error: false,
      requestId: newId(),
      generation: undefined,
      updatedAt,
    };
    const nextChat: ChatTree = {
      ...chat,
      updatedAt,
      nodes: {
        ...chat.nodes,
        [nodeId]: {
          ...node,
          updatedAt,
          assistantEdits: (() => {
            if (!node.assistantEdits?.[elaborationId]) return node.assistantEdits;
            const remaining = { ...node.assistantEdits };
            delete remaining[elaborationId];
            return Object.keys(remaining).length ? remaining : undefined;
          })(),
          sourceEditUndo:
            node.sourceEditUndo?.sourceMessageId === elaboration.anchor.sourceMessageId
              ? undefined
              : node.sourceEditUndo,
          inlineElaborations: (node.inlineElaborations ?? []).map((item) =>
            item.id === elaborationId ? pending : item,
          ),
        },
      },
    };
    setWorkspace((current) => ({
      ...current,
      chats: current.chats.map((item) => item.id === chatId ? nextChat : item),
    }));
    void askInlineElaboration(nextChat, nodeId, pending);
  };

  const elaborateFurtherFromInline = (
    chatId: string,
    nodeId: string,
    elaborationId: string,
  ) => {
    const chat = workspaceRef.current.chats.find((item) => item.id === chatId);
    const parent = chat?.nodes[nodeId];
    const elaboration = parent?.inlineElaborations?.find(
      (item) => item.id === elaborationId,
    );
    if (!chat || !parent || !elaboration || elaboration.pending || elaboration.error) return;

    const existingNode = elaboration.furtherElaborationNodeId
      ? chat.nodes[elaboration.furtherElaborationNodeId]
      : undefined;
    if (existingNode) {
      historyAction.current = "push";
      setActiveNodeId(existingNode.id);
      setFocusMaximized(false);
      setSelection(null);
      return;
    }

    const createdAt = timestamp();
    const childId = newId();
    const request = elaboration.hint.trim() || "Elaborate further on this passage.";
    const userMessage = makeMessage("user", request);
    const assistantMessage = makePendingAssistant();
    const child: ThreadNode = {
      id: childId,
      parentId: parent.id,
      title: titleFrom(elaboration.anchor.quote, "Further elaboration"),
      anchor: { ...elaboration.anchor },
      messages: [userMessage, assistantMessage],
      createdAt,
      updatedAt: createdAt,
    };
    const nextParent: ThreadNode = {
      ...parent,
      updatedAt: createdAt,
      sourceEditUndo:
        parent.sourceEditUndo?.sourceMessageId === elaboration.anchor.sourceMessageId
          ? undefined
          : parent.sourceEditUndo,
      inlineElaborations: (parent.inlineElaborations ?? []).map((item) =>
        item.id === elaboration.id
          ? { ...item, furtherElaborationNodeId: childId, updatedAt: createdAt }
          : item,
      ),
    };
    const nextChat: ChatTree = {
      ...chat,
      updatedAt: createdAt,
      nodes: {
        ...chat.nodes,
        [parent.id]: nextParent,
        [child.id]: child,
      },
    };
    setWorkspace((current) => ({
      ...current,
      chats: current.chats.map((item) => item.id === chat.id ? nextChat : item),
    }));
    historyAction.current = "push";
    setActiveNodeId(child.id);
    setFocusMaximized(false);
    setSelection(null);
    window.getSelection()?.removeAllRanges();
    void askModel(
      nextChat,
      child.id,
      userMessage,
      assistantMessage.id,
      assistantMessage.requestId,
      child.anchor,
    );
  };

  const stopInlineElaboration = async (
    chatId: string,
    nodeId: string,
    elaborationId: string,
  ) => {
    const elaboration = workspaceRef.current.chats
      .find((chat) => chat.id === chatId)
      ?.nodes[nodeId]?.inlineElaborations?.find((item) => item.id === elaborationId);
    if (!elaboration?.pending || !elaboration.requestId) return;
    try {
      const response = await fetch(
        `/api/respond/${encodeURIComponent(elaboration.requestId)}/abort`,
        { method: "POST" },
      );
      const result = (await response.json().catch(() => ({}))) as
        | { stopped: boolean; generation: GenerationMetrics }
        | ApiError;
      if (!response.ok) {
        throw new Error("error" in result && result.error ? result.error : "Could not stop the inline elaboration");
      }
      responseControllers.current.get(elaborationId)?.abort();
      updateInlineElaboration(chatId, nodeId, elaborationId, (current) => ({
        ...current,
        content: "Inline elaboration stopped.",
        pending: false,
        error: true,
        requestId: undefined,
        generation: "generation" in result ? result.generation : undefined,
        updatedAt: timestamp(),
      }));
    } catch (error) {
      window.alert(error instanceof Error ? error.message : "Could not stop the inline elaboration");
    }
  };

  const deleteInlineElaboration = (
    chatId: string,
    nodeId: string,
    elaborationId: string,
  ) => {
    const chat = workspaceRef.current.chats.find((item) => item.id === chatId);
    const node = chat?.nodes[nodeId];
    const elaboration = node?.inlineElaborations?.find((item) => item.id === elaborationId);
    if (!chat || !node || !elaboration || elaboration.pending) return;
    if (!window.confirm("Delete this inline elaboration?")) return;
    const nestedDefinitionIds = new Set(
      (node.definitions ?? [])
        .filter((definition) => definition.anchor.sourceMessageId === elaboration.id)
        .map((definition) => definition.id),
    );
    (node.definitions ?? [])
      .filter(
        (definition) =>
          nestedDefinitionIds.has(definition.id) &&
          definition.pending &&
          definition.requestId,
      )
      .forEach((definition) => {
        const controller = responseControllers.current.get(definition.id);
        void fetch(`/api/respond/${encodeURIComponent(definition.requestId!)}/abort`, {
          method: "POST",
        })
          .catch(() => undefined)
          .finally(() => {
            controller?.abort();
            if (responseControllers.current.get(definition.id) === controller) {
              responseControllers.current.delete(definition.id);
            }
          });
      });
    updateChat(chatId, (current) => {
      const currentNode = current.nodes[nodeId];
      if (!currentNode) return current;
      const updatedAt = timestamp();
      return {
        ...current,
        updatedAt,
        nodes: {
          ...current.nodes,
          [nodeId]: {
            ...currentNode,
            updatedAt,
            assistantEdits: (() => {
              if (!currentNode.assistantEdits?.[elaborationId]) {
                return currentNode.assistantEdits;
              }
              const remaining = { ...currentNode.assistantEdits };
              delete remaining[elaborationId];
              return Object.keys(remaining).length ? remaining : undefined;
            })(),
            inlineElaborations: (currentNode.inlineElaborations ?? []).filter(
              (item) => item.id !== elaborationId,
            ),
            definitions: (currentNode.definitions ?? []).filter(
              (definition) => !nestedDefinitionIds.has(definition.id),
            ),
            sourceEditUndo:
              currentNode.sourceEditUndo?.sourceMessageId === elaboration.anchor.sourceMessageId
                ? undefined
                : currentNode.sourceEditUndo,
          },
        },
      };
    });
    setDefinitionPopover((current) =>
      current && nestedDefinitionIds.has(current.definitionId) ? null : current,
    );
  };

  const compileVisualization = async (
    chatId: string,
    nodeId: string,
    visualizationId: string,
    source: string,
    generation?: GenerationMetrics,
    engineOverride?: VisualizationEngine,
  ): Promise<VisualizationCompileError | null> => {
    const storedVisualization = workspaceRef.current.chats
      .find((chat) => chat.id === chatId)
      ?.nodes[nodeId]?.visualizations?.find((item) => item.id === visualizationId);
    const engine = engineOverride ?? visualizationEngine(storedVisualization ?? { engine: undefined });
    const compileKey = `${chatId}:${nodeId}:${visualizationId}`;
    if (visualizationCompiles.current.has(compileKey)) {
      return new VisualizationCompileError("This visualization is already compiling.");
    }
    visualizationCompiles.current.add(compileKey);
    const updatedAt = timestamp();
    updateVisualization(chatId, nodeId, visualizationId, (current) => ({
      ...current,
      status: "compiling",
      engine,
      source,
      svg: undefined,
      errorStage: undefined,
      errorMessage: undefined,
      compilerLog: undefined,
      requestId: undefined,
      generation: generation ?? current.generation,
      updatedAt,
    }));
    try {
      const result = await compileVisualizationRequest(engine, source);
      updateVisualization(chatId, nodeId, visualizationId, (current) => ({
        ...current,
        status: "ready",
        source: result.source ?? source,
        svg: result.svg,
        compilerLog: result.log,
        compileDurationMs: result.durationMs,
        updatedAt: timestamp(),
      }));
      visualizationCompiles.current.delete(compileKey);
      return null;
    } catch (error) {
      updateVisualization(chatId, nodeId, visualizationId, (current) => ({
        ...current,
        status: "error",
        errorStage: "compile",
        errorMessage:
          error instanceof Error
            ? error.message
            : `${visualizationEngineLabel(engine)} compilation failed`,
        compilerLog: error instanceof VisualizationCompileError ? error.log : "",
        updatedAt: timestamp(),
      }));
      visualizationCompiles.current.delete(compileKey);
      return error instanceof VisualizationCompileError
        ? error
        : new VisualizationCompileError(
            error instanceof Error
              ? error.message
              : `${visualizationEngineLabel(engine)} compilation failed`,
          );
    }
  };

  const generateVisualization = async (
    chatId: string,
    nodeId: string,
    visualizationId: string,
    hint: string,
    engineOverride?: VisualizationEngine,
    followup?: VisualizationFollowup,
    contextScopeOverride?: VisualizationContextScope,
  ): Promise<void> => {
    const chat = workspaceRef.current.chats.find((item) => item.id === chatId);
    const node = chat?.nodes[nodeId];
    const visualization = node?.visualizations?.find((item) => item.id === visualizationId);
    const sourceMessage = node
      ? messagesForNode(node).find(
          (message) => message.id === visualization?.anchor.sourceMessageId,
        )
      : null;
    if (!chat || !node || !visualization || !sourceMessage) return;
    const engine = engineOverride ?? visualizationEngine(visualization);
    const contextScope = contextScopeOverride ?? visualization.contextScope ?? "selection";
    const engineLabel = visualizationEngineLabel(engine);

    if (followup?.kind !== "repair") {
      try {
        const statusResponse = await fetch(`/api/${engine}/status`);
        const status = (await statusResponse.json()) as { available?: boolean } & ApiError;
        if (!statusResponse.ok || !status.available) {
          updateVisualization(chatId, nodeId, visualizationId, (current) => ({
            ...current,
            hint,
            engine,
            contextScope,
            status: "error",
            errorStage: "compile",
            errorMessage:
              status.error ?? "The compiler image is unavailable. Run: npm run metapost:build",
            updatedAt: timestamp(),
          }));
          return;
        }
      } catch {
        updateVisualization(chatId, nodeId, visualizationId, (current) => ({
          ...current,
          hint,
          engine,
          contextScope,
          status: "error",
          errorStage: "compile",
          errorMessage: `Could not verify the ${engineLabel} compiler before generation.`,
          updatedAt: timestamp(),
        }));
        return;
      }
    }

    const requestId = newId();
    updateVisualization(chatId, nodeId, visualizationId, (current) => ({
      ...current,
      hint,
      engine,
      contextScope,
      status: "generating",
      requestId,
      svg: followup ? current.svg : undefined,
      errorStage: undefined,
      errorMessage: undefined,
      compilerLog: followup?.kind === "repair" ? followup.diagnostic : undefined,
      updatedAt: timestamp(),
    }));
    const controller = new AbortController();
    responseControllers.current.set(visualizationId, controller);
    try {
      const visualizationModel =
        workspaceRef.current.settings.visualizationModels[
          workspaceRef.current.settings.visualizationProvider
        ]?.trim() || DEFAULT_VISUALIZATION_MODELS[
          providerKind(workspaceRef.current.settings.visualizationProvider)
        ];
      const prompt = followup?.kind === "repair"
        ? `Repair the following ${engineLabel} figure body so it compiles under the required restricted output contract. Preserve its intended content and return only the corrected body.\n\n<failed_source>\n${followup.source}\n</failed_source>\n\n<compiler_log>\n${followup.diagnostic.slice(-12_000)}\n</compiler_log>`
        : followup?.kind === "revision"
          ? `Revise the following existing ${engineLabel} figure body according to the one-time instruction. Return the complete replacement figure body, preserve everything that already works, and make only the changes needed to satisfy the instruction. Do not describe the changes.\n\n<existing_source>\n${followup.source}\n</existing_source>\n\n<revision_request>\n${followup.instruction}\n</revision_request>`
          : `Visualize the highlighted passage according to the semantic-design criteria. Include one concise explainer line inside the figure stating the mathematical relationship it reveals. ${
              hint
                ? `Use the following as private generation direction only. Never reproduce, quote, paraphrase, label, or footnote it in the figure:\n<private_visualization_direction>\n${hint}\n</private_visualization_direction>`
                : "Choose the diagram form that best exposes the passage's most important relationship."
            }`;
      const contextContent = visualizationContextContent(
        sourceMessage.content,
        visualization.anchor,
        contextScope,
      );
      const result = await modelRequest(
        requestId,
        {
          provider: workspaceRef.current.settings.visualizationProvider,
          model: visualizationModel,
          reasoningEffort: compatibleReasoningEffort(
            providerKind(workspaceRef.current.settings.visualizationProvider),
            visualizationModel,
            workspaceRef.current.settings.visualizationReasoningEfforts[
              workspaceRef.current.settings.visualizationProvider
            ] || "high",
          ),
          maxOutputTokens: workspaceRef.current.settings.maxOutputTokens,
          customInstructions: instructionsForPurpose(
            workspaceRef.current.settings,
            "visualization",
          ),
          context: [
            {
              title: node.title,
              messages: contextContent
                ? [{ role: sourceMessage.role, content: contextContent }]
                : [],
            },
          ],
          message: prompt,
          anchor: visualization.anchor,
          purpose: "visualization",
          visualizationEngine: engine,
        },
        () => undefined,
        () => undefined,
        controller.signal,
      );
      if (controller.signal.aborted) return;
      if (result.stopped) {
        updateVisualization(chatId, nodeId, visualizationId, (current) => ({
          ...current,
          status: "error",
          errorStage: "model",
          errorMessage: "Visualization generation stopped.",
          requestId: undefined,
          generation: result.generation,
          updatedAt: timestamp(),
        }));
        return;
      }
      const source = extractVisualizationSource(result.content, engine);
      const compileError = await compileVisualization(
        chatId,
        nodeId,
        visualizationId,
        source,
        result.generation,
        engine,
      );
      if (compileError && followup?.kind !== "repair") {
        await generateVisualization(chatId, nodeId, visualizationId, hint, engine, {
          kind: "repair", source, diagnostic: compileError.log || compileError.message,
        }, contextScope);
      }
    } catch (error) {
      if (controller.signal.aborted) return;
      updateVisualization(chatId, nodeId, visualizationId, (current) => ({
        ...current,
        status: "error",
        errorStage: "model",
        errorMessage: error instanceof Error ? error.message : "Visualization generation failed",
        requestId: undefined,
        generation: error instanceof GenerationStreamError ? error.generation : current.generation,
        updatedAt: timestamp(),
      }));
    } finally {
      if (responseControllers.current.get(visualizationId) === controller) {
        responseControllers.current.delete(visualizationId);
      }
    }
  };

  const reviseVisualization = async (
    chatId: string,
    nodeId: string,
    visualizationId: string,
    instruction: string,
  ): Promise<void> => {
    const visualization = workspaceRef.current.chats
      .find((chat) => chat.id === chatId)
      ?.nodes[nodeId]?.visualizations?.find((item) => item.id === visualizationId);
    const source = visualization ? visualizationSource(visualization).trim() : "";
    const revisionInstruction = instruction.trim();
    if (!visualization || !source || !revisionInstruction) return;
    await generateVisualization(
      chatId,
      nodeId,
      visualizationId,
      visualization.hint,
      visualizationEngine(visualization),
      {
      kind: "revision",
      source,
      instruction: revisionInstruction,
      },
    );
  };

  const stopVisualization = async (
    chatId: string,
    nodeId: string,
    visualizationId: string,
  ) => {
    const chat = workspaceRef.current.chats.find((item) => item.id === chatId);
    const visualization = chat?.nodes[nodeId]?.visualizations?.find(
      (item) => item.id === visualizationId,
    );
    if (visualization?.status !== "generating" || !visualization.requestId) return;
    try {
      const response = await fetch(
        `/api/respond/${encodeURIComponent(visualization.requestId)}/abort`,
        { method: "POST" },
      );
      const data = (await response.json().catch(() => ({}))) as ApiError & {
        generation?: GenerationMetrics;
      };
      if (!response.ok) throw new Error(data.error ?? "Could not stop visualization generation");
      responseControllers.current.get(visualizationId)?.abort();
      updateVisualization(chatId, nodeId, visualizationId, (current) => ({
        ...current,
        status: "error",
        errorStage: "model",
        errorMessage: "Visualization generation stopped.",
        requestId: undefined,
        generation: data.generation,
        updatedAt: timestamp(),
      }));
    } catch (error) {
      window.alert(error instanceof Error ? error.message : "Could not stop visualization generation");
    }
  };

  const deleteVisualization = (chatId: string, nodeId: string, visualizationId: string) => {
    const chat = workspaceRef.current.chats.find((item) => item.id === chatId);
    const visualization = chat?.nodes[nodeId]?.visualizations?.find(
      (item) => item.id === visualizationId,
    );
    if (!chat || !visualization || visualization.status === "generating" || visualization.status === "compiling") return;
    if (!window.confirm("Delete this visualization?")) return;
    updateChat(chatId, (current) => {
      const currentNode = current.nodes[nodeId];
      if (!currentNode) return current;
      const updatedAt = timestamp();
      return {
        ...current,
        updatedAt,
        nodes: {
          ...current.nodes,
          [nodeId]: {
            ...currentNode,
            updatedAt,
            sourceEditUndo:
              currentNode.sourceEditUndo?.sourceMessageId ===
              visualization.anchor.sourceMessageId
                ? undefined
                : currentNode.sourceEditUndo,
            visualizations: (currentNode.visualizations ?? []).filter(
              (item) => item.id !== visualizationId,
            ),
          },
        },
      };
    });
  };

  const stopResponse = async (
    nodeId: string,
    assistantId: string,
    chatId = workspaceRef.current.activeChatId,
  ) => {
    const chat = workspaceRef.current.chats.find((item) => item.id === chatId);
    if (!chat) return;
    const node = chat.nodes[nodeId];
    const assistant = node ? assistantMessageById(node, assistantId) : undefined;
    if (!assistant?.requestId) {
      window.alert("This response predates resumable requests and cannot be stopped remotely.");
      return;
    }
    try {
      const response = await fetch(
        `/api/respond/${encodeURIComponent(assistant.requestId)}/abort`,
        { method: "POST" },
      );
      if (!response.ok) {
        const data = (await response.json().catch(() => ({}))) as ApiError;
        throw new Error(data.error ?? "The server could not stop this response");
      }
      const data = (await response.json()) as {
        stopped: boolean;
        generation: GenerationMetrics;
      };
      flushAssistantDeltas();
      responseControllers.current.get(assistantId)?.abort();
      markAssistantStopped(chat.id, nodeId, assistantId, data.generation);
    } catch (error) {
      window.alert(error instanceof Error ? error.message : "The response could not be stopped");
    }
  };

  const askMessageRevision = async (
    chat: ChatTree,
    nodeId: string,
    revisionGroupId: string,
    userMessage: Message,
    assistantMessage: Message,
    requestOptions?: {
      model?: string;
      reasoningEffort?: ReasoningEffort;
    },
  ) => {
    if (!assistantMessage.requestId) return;
    const controller = new AbortController();
    responseControllers.current.set(assistantMessage.id, controller);
    try {
      const result = await modelRequest(
        assistantMessage.requestId,
        {
          provider: workspace.settings.provider,
          localBaseUrl: workspace.settings.localBaseUrl,
          model: requestOptions?.model ?? workspace.settings.model,
          reasoningEffort:
            requestOptions?.reasoningEffort ?? workspace.settings.reasoningEffort,
          maxOutputTokens: workspace.settings.maxOutputTokens,
          customInstructions: instructionsForPurpose(workspace.settings, "chat"),
          context: contextBeforeMessage(chat, nodeId, revisionGroupId),
          message: userMessage.content,
          anchor: chat.nodes[nodeId]?.anchor,
        },
        (delta) => appendAssistantDelta(chat.id, nodeId, assistantMessage.id, delta),
        (content) => replaceAssistantContent(chat.id, nodeId, assistantMessage.id, content),
        controller.signal,
      );
      if (controller.signal.aborted) return;
      if (result.stopped) {
        markAssistantStopped(
          chat.id,
          nodeId,
          assistantMessage.id,
          result.generation,
          result.content,
        );
      } else {
        finishAssistant(
          chat.id,
          nodeId,
          assistantMessage.id,
          result.content,
          false,
          result.generation,
        );
      }
    } catch (error) {
      if (controller.signal.aborted) return;
      finishAssistant(
        chat.id,
        nodeId,
        assistantMessage.id,
        error instanceof Error ? error.message : "The request failed",
        true,
        error instanceof GenerationStreamError ? error.generation : undefined,
      );
    } finally {
      if (responseControllers.current.get(assistantMessage.id) === controller) {
        responseControllers.current.delete(assistantMessage.id);
      }
    }
  };

  const resumeGeneration = async (pending: PendingGeneration) => {
    const controller = new AbortController();
    responseControllers.current.set(pending.assistantId, controller);
    try {
      const result = await resumeModelRequest(
        pending.requestId,
        (delta) =>
          appendAssistantDelta(pending.chatId, pending.nodeId, pending.assistantId, delta),
        (content) =>
          replaceAssistantContent(pending.chatId, pending.nodeId, pending.assistantId, content),
        controller.signal,
      );
      if (controller.signal.aborted) return;
      if (result.stopped) {
        markAssistantStopped(
          pending.chatId,
          pending.nodeId,
          pending.assistantId,
          result.generation,
          result.content,
        );
      } else {
        finishAssistant(
          pending.chatId,
          pending.nodeId,
          pending.assistantId,
          result.content,
          false,
          result.generation,
        );
      }
    } catch (error) {
      if (controller.signal.aborted) return;
      finishAssistant(
        pending.chatId,
        pending.nodeId,
        pending.assistantId,
        error instanceof Error ? error.message : "The request failed",
        true,
        error instanceof GenerationStreamError ? error.generation : undefined,
      );
    } finally {
      if (responseControllers.current.get(pending.assistantId) === controller) {
        responseControllers.current.delete(pending.assistantId);
      }
    }
  };

  const resumeDefinition = async (pending: PendingGeneration) => {
    const controller = new AbortController();
    responseControllers.current.set(pending.assistantId, controller);
    try {
      const result = await resumeModelRequest(
        pending.requestId,
        () => undefined,
        () => undefined,
        controller.signal,
      );
      if (controller.signal.aborted) return;
      const content = oneParagraph(result.content);
      updateDefinition(
        pending.chatId,
        pending.nodeId,
        pending.assistantId,
        (current) => ({
          ...current,
          content: content || "No definition was returned.",
          pending: false,
          error: result.stopped || !content,
          generation: result.generation,
        }),
      );
    } catch (error) {
      if (controller.signal.aborted) return;
      updateDefinition(
        pending.chatId,
        pending.nodeId,
        pending.assistantId,
        (current) => ({
          ...current,
          content: error instanceof Error ? error.message : "The definition request failed",
          pending: false,
          error: true,
          generation:
            error instanceof GenerationStreamError ? error.generation : undefined,
        }),
      );
    } finally {
      if (responseControllers.current.get(pending.assistantId) === controller) {
        responseControllers.current.delete(pending.assistantId);
      }
    }
  };

  const resumeInlineElaboration = async (pending: PendingGeneration) => {
    const controller = new AbortController();
    responseControllers.current.set(pending.assistantId, controller);
    try {
      const result = await resumeModelRequest(
        pending.requestId,
        () => undefined,
        () => undefined,
        controller.signal,
      );
      if (controller.signal.aborted) return;
      const content = result.content.trim();
      updateInlineElaboration(
        pending.chatId,
        pending.nodeId,
        pending.assistantId,
        (current) => ({
          ...current,
          content: content || "No inline elaboration was returned.",
          pending: false,
          error: result.stopped || !content,
          requestId: undefined,
          generation: result.generation,
          updatedAt: timestamp(),
        }),
      );
    } catch (error) {
      if (controller.signal.aborted) return;
      updateInlineElaboration(
        pending.chatId,
        pending.nodeId,
        pending.assistantId,
        (current) => ({
          ...current,
          content: error instanceof Error ? error.message : "The inline elaboration failed.",
          pending: false,
          error: true,
          requestId: undefined,
          generation:
            error instanceof GenerationStreamError ? error.generation : undefined,
          updatedAt: timestamp(),
        }),
      );
    } finally {
      if (responseControllers.current.get(pending.assistantId) === controller) {
        responseControllers.current.delete(pending.assistantId);
      }
    }
  };

  const resumeVisualization = async (pending: PendingGeneration) => {
    const visualization = workspaceRef.current.chats
      .find((chat) => chat.id === pending.chatId)
      ?.nodes[pending.nodeId]?.visualizations?.find(
        (item) => item.id === pending.assistantId,
      );
    const engine = visualizationEngine(visualization ?? { engine: undefined });
    const controller = new AbortController();
    responseControllers.current.set(pending.assistantId, controller);
    try {
      const result = await resumeModelRequest(
        pending.requestId,
        () => undefined,
        () => undefined,
        controller.signal,
      );
      if (controller.signal.aborted) return;
      if (result.stopped) {
        updateVisualization(
          pending.chatId,
          pending.nodeId,
          pending.assistantId,
          (current) => ({
            ...current,
            status: "error",
            errorStage: "model",
            errorMessage: "Visualization generation stopped.",
            requestId: undefined,
            generation: result.generation,
            updatedAt: timestamp(),
          }),
        );
        return;
      }
      await compileVisualization(
        pending.chatId,
        pending.nodeId,
        pending.assistantId,
        extractVisualizationSource(result.content, engine),
        result.generation,
        engine,
      );
    } catch (error) {
      if (controller.signal.aborted) return;
      updateVisualization(
        pending.chatId,
        pending.nodeId,
        pending.assistantId,
        (current) => ({
          ...current,
          status: "error",
          errorStage: "model",
          errorMessage: error instanceof Error ? error.message : "Visualization generation failed",
          requestId: undefined,
          generation: error instanceof GenerationStreamError ? error.generation : current.generation,
          updatedAt: timestamp(),
        }),
      );
    } finally {
      if (responseControllers.current.get(pending.assistantId) === controller) {
        responseControllers.current.delete(pending.assistantId);
      }
    }
  };

  useEffect(() => {
    if (!loaded) return;
    pendingGenerations(workspace).forEach((pending) => {
      if (!responseControllers.current.has(pending.assistantId)) {
        if (pending.kind === "definition") void resumeDefinition(pending);
        else if (pending.kind === "inline-elaboration") void resumeInlineElaboration(pending);
        else if (pending.kind === "visualization") void resumeVisualization(pending);
        else void resumeGeneration(pending);
      }
    });
    workspace.chats.forEach((chat) => {
      Object.values(chat.nodes).forEach((node) => {
        (node.visualizations ?? []).forEach((visualization) => {
          const compileKey = `${chat.id}:${node.id}:${visualization.id}`;
          const source = visualizationSource(visualization);
          if (
            visualization.status === "compiling" &&
            source &&
            !visualizationCompiles.current.has(compileKey)
          ) {
            void compileVisualization(
              chat.id,
              node.id,
              visualization.id,
              source,
              visualization.generation,
              visualizationEngine(visualization),
            );
          }
        });
      });
    });
  }, [loaded, workspace.chats]);

  const openRewriteForSelection = (selected: SelectionDraft) => {
    const chat = workspaceRef.current.chats.find(
      (candidate) => candidate.id === workspaceRef.current.activeChatId,
    );
    const node = chat?.nodes[selected.sourceNodeId];
    const message = node && messagesForNode(node).find(
      (candidate) =>
        candidate.id === selected.sourceMessageId &&
        (candidate.role === "source" || candidate.role === "assistant"),
    );
    const inlineElaboration = node?.inlineElaborations?.find(
      (candidate) => candidate.id === selected.sourceMessageId,
    );
    const content = message?.content ?? (
      node && inlineElaboration
        ? activeEditContent(node, inlineElaboration.id, inlineElaboration.content)
        : null
    );
    if (!chat || !node || content === null || (!message && !inlineElaboration)) return;
    const section =
      Number.isSafeInteger(selected.sectionStart) &&
      Number.isSafeInteger(selected.sectionEnd) &&
      selected.sectionStart! >= 0 &&
      selected.sectionEnd! <= content.length
        ? {
            start: selected.sectionStart!,
            end: selected.sectionEnd!,
            content: content.slice(selected.sectionStart, selected.sectionEnd),
          }
        : containingMarkdownSection(
            content,
            selected.blockIndex,
            selected.endBlockIndex ?? selected.blockIndex,
          );
    setSourceRewrite({
      chatId: chat.id,
      nodeId: node.id,
      messageId: message?.id ?? inlineElaboration!.id,
      targetRole: inlineElaboration
        ? "inline-elaboration"
        : message!.role === "assistant"
          ? "assistant"
          : "source",
      start: section.start,
      end: section.end,
      documentContent: content,
      original: section.content,
      initialMode: "model",
      wholeDocument: false,
      proposed: null,
      markerRanges: {},
      generating: false,
      reviewCount: 0,
      error: "",
    });
    setSelection(null);
    window.getSelection()?.removeAllRanges();
  };

  const openSourceEditor = (nodeId: string, messageId: string) => {
    const chat = workspaceRef.current.chats.find(
      (candidate) => candidate.id === workspaceRef.current.activeChatId,
    );
    const node = chat?.nodes[nodeId];
    const message = node?.messages.find(
      (candidate) => candidate.id === messageId && candidate.role === "source",
    );
    if (!chat || !node || !message) return;
    setSourceRewrite({
      chatId: chat.id,
      nodeId,
      messageId,
      targetRole: "source",
      start: 0,
      end: message.content.length,
      documentContent: message.content,
      original: message.content,
      initialMode: "manual",
      wholeDocument: true,
      proposed: null,
      markerRanges: {},
      generating: false,
      reviewCount: 0,
      error: "",
    });
  };

  const openAssistantEditor = (nodeId: string, messageId: string) => {
    const chat = workspaceRef.current.chats.find(
      (candidate) => candidate.id === workspaceRef.current.activeChatId,
    );
    const node = chat?.nodes[nodeId];
    const message = node && messagesForNode(node).find(
      (candidate) =>
        candidate.id === messageId && candidate.role === "assistant" && !candidate.pending,
    );
    if (!chat || !node || !message) return;
    setSourceRewrite({
      chatId: chat.id,
      nodeId,
      messageId,
      targetRole: "assistant",
      start: 0,
      end: message.content.length,
      documentContent: message.content,
      original: message.content,
      initialMode: "manual",
      wholeDocument: true,
      proposed: null,
      markerRanges: {},
      generating: false,
      reviewCount: 0,
      error: "",
    });
  };

  const prospectiveSourceAnchors = (
    rewrite: SourceRewriteState,
    replacement: string,
    markerRanges: Record<string, SourceRange>,
  ) => {
    const chat = workspaceRef.current.chats.find((candidate) => candidate.id === rewrite.chatId);
    if (!chat) return { annotations: [] as SourceAnnotationRef[], anchors: new Map<string, HighlightAnchor>(), reviewCount: 0 };
    const newContent =
      rewrite.documentContent.slice(0, rewrite.start) +
      replacement +
      rewrite.documentContent.slice(rewrite.end);
    const annotations = sourceAnnotations(chat, rewrite.nodeId, rewrite.messageId);
    const mapper = createPositionMapper(rewrite.documentContent, newContent);
    const anchors = new Map<string, HighlightAnchor>();
    annotations.forEach((annotation) => {
      const markerRange = markerRanges[annotation.key];
      const anchor = markerRange
        ? anchorFromReplacementRange(newContent, annotation.anchor, {
            start: rewrite.start + markerRange.start,
            end: rewrite.start + markerRange.end,
          })
        : remapAnchor(
            rewrite.documentContent,
            newContent,
            annotation.anchor,
            mapper,
          );
      anchors.set(annotation.key, anchor);
    });
    return {
      annotations,
      anchors,
      reviewCount: [...anchors.values()].filter((anchor) => anchor.status === "needs-review").length,
    };
  };

  const prepareSourceRewritePreview = async (mode: SourceRewriteMode, value: string) => {
    const rewrite = sourceRewrite;
    if (!rewrite || rewrite.generating) return;
    if (mode === "manual") {
      const prospective = prospectiveSourceAnchors(rewrite, value, {});
      setSourceRewrite((current) =>
        current
          ? {
              ...current,
              proposed: value,
              markerRanges: {},
              reviewCount: prospective.reviewCount,
              error: "",
            }
          : current,
      );
      return;
    }

    const chat = workspaceRef.current.chats.find((candidate) => candidate.id === rewrite.chatId);
    const node = chat?.nodes[rewrite.nodeId];
    if (!chat || !node) return;
    const annotations = sourceAnnotations(chat, rewrite.nodeId, rewrite.messageId).filter(
      (annotation) => {
        const range = resolveAnchorRange(rewrite.documentContent, annotation.anchor);
        return range.start < rewrite.end && range.end > rewrite.start;
      },
    );
    const markerInstructions = annotations.length
      ? `\n\nThe following existing annotations must be re-anchored in the replacement. Include each token exactly once around the rewritten text that expresses the same idea:\n${annotations
          .map(
            (annotation) =>
              `- ${annotation.markerId}: <<<LOCUS_START_${annotation.markerId}>>> ... <<<LOCUS_END_${annotation.markerId}>>> currently annotates ${JSON.stringify(annotation.anchor.quote)}`,
          )
          .join("\n")}`
      : "";
    const rewriteContext = await tokenContextWindowForRange(
      rewrite.documentContent,
      { start: rewrite.start, end: rewrite.end },
    );
    const before = rewriteContext.before;
    const after = rewriteContext.after;
    const requestId = newId();
    const controller = new AbortController();
    sourceRewriteController.current = controller;
    setSourceRewrite((current) =>
      current
        ? { ...current, generating: true, requestId, proposed: null, error: "" }
        : current,
    );
    try {
      const settings = workspaceRef.current.settings;
      const rewriteProvider = providerKind(settings.rewriteProvider);
      const rewriteModel = settings.rewriteModels[settings.rewriteProvider] ||
        DEFAULT_PROVIDER_MODELS[rewriteProvider];
      const result = await modelRequest(
        requestId,
        {
          provider: settings.rewriteProvider,
          model: rewriteModel,
          reasoningEffort: compatibleReasoningEffort(
            rewriteProvider,
            rewriteModel,
            settings.rewriteReasoningEfforts[settings.rewriteProvider] || "high",
          ),
          maxOutputTokens: settings.maxOutputTokens,
          customInstructions: instructionsForPurpose(settings, "rewrite"),
          context: [
            {
              title: node.title,
              messages: [
                {
                  role: rewrite.targetRole === "source" ? "source" : "assistant",
                  content: `<context_before>\n${before}\n</context_before>\n\n<context_after>\n${after}\n</context_after>`,
                },
              ],
            },
          ],
          message: `<rewrite_instruction>\n${value}\n</rewrite_instruction>\n\n<section_to_replace>\n${rewrite.original}\n</section_to_replace>${markerInstructions}`,
          purpose: "rewrite",
        },
        () => undefined,
        () => undefined,
        controller.signal,
      );
      if (result.stopped) throw new Error("Rewrite generation stopped.");
      const parsed = parseMarkedRewrite(
        result.content,
        annotations.map((annotation) => ({
          key: annotation.key,
          markerId: annotation.markerId,
          quote: annotation.anchor.quote,
        })),
      );
      const prospective = prospectiveSourceAnchors(rewrite, parsed.content, parsed.ranges);
      setSourceRewrite((current) =>
        current?.requestId === requestId
          ? {
              ...current,
              proposed: parsed.content,
              markerRanges: parsed.ranges,
              generating: false,
              requestId: undefined,
              reviewCount: prospective.reviewCount,
              error: "",
            }
          : current,
      );
    } catch (error) {
      if (controller.signal.aborted) return;
      setSourceRewrite((current) =>
        current?.requestId === requestId
          ? {
              ...current,
              generating: false,
              requestId: undefined,
              error: error instanceof Error ? error.message : "The rewrite failed.",
            }
          : current,
      );
    } finally {
      if (sourceRewriteController.current === controller) {
        sourceRewriteController.current = null;
      }
    }
  };

  const stopSourceRewrite = async () => {
    const rewrite = sourceRewrite;
    if (!rewrite?.requestId) return;
    try {
      const response = await fetch(
        `/api/respond/${encodeURIComponent(rewrite.requestId)}/abort`,
        { method: "POST" },
      );
      const result = (await response.json().catch(() => ({}))) as ApiError;
      if (!response.ok) throw new Error(result.error ?? "Could not stop the rewrite");
      sourceRewriteController.current?.abort();
      sourceRewriteController.current = null;
      setSourceRewrite((current) =>
        current && current.requestId === rewrite.requestId
          ? {
              ...current,
              generating: false,
              requestId: undefined,
              error: "Rewrite generation stopped.",
            }
          : current,
      );
    } catch (error) {
      setSourceRewrite((current) =>
        current
          ? {
              ...current,
              error: error instanceof Error ? error.message : "Could not stop the rewrite",
            }
          : current,
      );
    }
  };

  const applySourceRewrite = () => {
    const rewrite = sourceRewrite;
    if (!rewrite || rewrite.proposed === null || rewrite.generating) return;
    const currentChat = workspaceRef.current.chats.find(
      (candidate) => candidate.id === rewrite.chatId,
    );
    const currentNode = currentChat?.nodes[rewrite.nodeId];
    const currentMessage = currentNode && (
      rewrite.targetRole === "source"
        ? currentNode.messages.find(
            (message) => message.id === rewrite.messageId && message.role === "source",
          )
        : rewrite.targetRole === "assistant"
          ? messagesForNode(currentNode).find(
              (message) => message.id === rewrite.messageId && message.role === "assistant",
            )
          : undefined
    );
    const currentInlineElaboration = rewrite.targetRole === "inline-elaboration"
      ? currentNode?.inlineElaborations?.find(
          (elaboration) => elaboration.id === rewrite.messageId,
        )
      : undefined;
    const currentContent = currentMessage?.content ?? (
      currentNode && currentInlineElaboration
        ? activeEditContent(
            currentNode,
            currentInlineElaboration.id,
            currentInlineElaboration.content,
          )
        : null
    );
    if (!currentChat || !currentNode || currentContent === null) return;
    if (currentContent !== rewrite.documentContent) {
      setSourceRewrite((current) =>
        current
          ? { ...current, error: "The content changed while this preview was open. Close it and try again." }
          : current,
      );
      return;
    }
    const nextContent =
      rewrite.documentContent.slice(0, rewrite.start) +
      rewrite.proposed +
      rewrite.documentContent.slice(rewrite.end);
    const prospective = prospectiveSourceAnchors(
      rewrite,
      rewrite.proposed,
      rewrite.markerRanges,
    );
    if (rewrite.targetRole !== "source") {
      const originalGeneration = rewrite.targetRole === "assistant"
        ? assistantMessageById(currentNode, rewrite.messageId)
        : currentInlineElaboration;
      if (!originalGeneration || !("content" in originalGeneration)) return;
      const currentSnapshots = annotationSnapshots(prospective.annotations);
      const nextSnapshots = annotationSnapshots(
        prospective.annotations,
        prospective.anchors,
      );
      const existingGroup = currentNode.assistantEdits?.[rewrite.messageId];
      const originalVariantId = newId();
      const existingVariants = existingGroup
        ? existingGroup.variants.map((variant) =>
            variant.id === existingGroup.activeVariantId
              ? { ...variant, anchors: currentSnapshots }
              : variant,
          )
        : [
            {
              id: originalVariantId,
              content: originalGeneration.content,
              anchors: currentSnapshots,
              kind: "original" as const,
              createdAt: originalGeneration.createdAt,
            },
          ];
      const rewriteVariantId = newId();
      const group: AssistantEditGroup = {
        assistantMessageId: rewrite.messageId,
        activeVariantId: rewriteVariantId,
        variants: [
          ...existingVariants,
          {
            id: rewriteVariantId,
            content: nextContent,
            anchors: nextSnapshots,
            kind: "rewrite",
            createdAt: timestamp(),
          },
        ],
      };
      const updatedAt = timestamp();
      updateChat(rewrite.chatId, (chat) => {
        const applied = applyAnnotationSnapshots(
          chat,
          rewrite.nodeId,
          nextSnapshots,
          updatedAt,
        );
        if (!applied) return chat;
        applied.nodes[rewrite.nodeId] = {
          ...applied.node,
          assistantEdits: {
            ...applied.node.assistantEdits,
            [rewrite.messageId]: group,
          },
        };
        return { ...chat, nodes: applied.nodes, updatedAt };
      });
      setSourceRewrite(null);
      return;
    }
    const undo: SourceEditUndo = {
      id: newId(),
      sourceMessageId: rewrite.messageId,
      previousContent: rewrite.documentContent,
      branches: prospective.annotations
        .filter((annotation) => annotation.kind === "branch")
        .map((annotation) => ({ id: annotation.id, anchor: annotation.anchor })),
      definitions: prospective.annotations
        .filter((annotation) => annotation.kind === "definition")
        .map((annotation) => ({ id: annotation.id, anchor: annotation.anchor })),
      visualizations: prospective.annotations
        .filter((annotation) => annotation.kind === "visualization")
        .map((annotation) => ({ id: annotation.id, anchor: annotation.anchor })),
      inlineElaborations: prospective.annotations
        .filter((annotation) => annotation.kind === "inline-elaboration")
        .map((annotation) => ({ id: annotation.id, anchor: annotation.anchor })),
      createdAt: timestamp(),
    };
    const updatedAt = timestamp();
    updateChat(rewrite.chatId, (chat) => {
      const node = chat.nodes[rewrite.nodeId];
      if (!node) return chat;
      const nodes = { ...chat.nodes };
      prospective.annotations
        .filter((annotation) => annotation.kind === "branch")
        .forEach((annotation) => {
          const branch = nodes[annotation.id];
          const anchor = prospective.anchors.get(annotation.key);
          if (branch && anchor) nodes[annotation.id] = { ...branch, anchor, updatedAt };
        });
      nodes[rewrite.nodeId] = {
        ...node,
        updatedAt,
        messages: node.messages.map((message) =>
          message.id === rewrite.messageId
            ? { ...message, content: nextContent }
            : message,
        ),
        definitions: node.definitions?.map((definition) => ({
          ...definition,
          anchor:
            prospective.anchors.get(`definition:${definition.id}`) ?? definition.anchor,
        })),
        visualizations: node.visualizations?.map((visualization) => ({
          ...visualization,
          anchor:
            prospective.anchors.get(`visualization:${visualization.id}`) ?? visualization.anchor,
        })),
        inlineElaborations: node.inlineElaborations?.map((elaboration) => ({
          ...elaboration,
          anchor:
            prospective.anchors.get(`inline-elaboration:${elaboration.id}`) ??
            elaboration.anchor,
        })),
        sourceEditUndo: undo,
      };
      return { ...chat, nodes, updatedAt };
    });
    setSourceRewrite(null);
  };

  const revertSourceEdit = (nodeId: string, messageId: string) => {
    if (!activeChat) return;
    updateChat(activeChat.id, (chat) => {
      const node = chat.nodes[nodeId];
      const undo = node?.sourceEditUndo;
      if (!node || !undo || undo.sourceMessageId !== messageId) return chat;
      const updatedAt = timestamp();
      const branchAnchors = new Map(undo.branches.map((item) => [item.id, item.anchor]));
      const definitionAnchors = new Map(undo.definitions.map((item) => [item.id, item.anchor]));
      const visualizationAnchors = new Map(
        undo.visualizations.map((item) => [item.id, item.anchor]),
      );
      const inlineElaborationAnchors = new Map(
        (undo.inlineElaborations ?? []).map((item) => [item.id, item.anchor]),
      );
      const nodes = Object.fromEntries(
        Object.entries(chat.nodes).map(([id, candidate]) => [
          id,
          branchAnchors.has(id)
            ? { ...candidate, anchor: branchAnchors.get(id), updatedAt }
            : candidate,
        ]),
      );
      nodes[nodeId] = {
        ...node,
        updatedAt,
        messages: node.messages.map((message) =>
          message.id === messageId
            ? { ...message, content: undo.previousContent }
            : message,
        ),
        definitions: node.definitions?.map((definition) => ({
          ...definition,
          anchor: definitionAnchors.get(definition.id) ?? definition.anchor,
        })),
        visualizations: node.visualizations?.map((visualization) => ({
          ...visualization,
          anchor: visualizationAnchors.get(visualization.id) ?? visualization.anchor,
        })),
        inlineElaborations: node.inlineElaborations?.map((elaboration) => ({
          ...elaboration,
          anchor:
            inlineElaborationAnchors.get(elaboration.id) ?? elaboration.anchor,
        })),
        sourceEditUndo: undefined,
      };
      return { ...chat, nodes, updatedAt };
    });
  };

  const editUserMessage = (nodeId: string, revisionGroupId: string, content: string) => {
    if (!activeChat) return;
    const node = activeChat.nodes[nodeId];
    if (!node) return;
    const userIndex = node.messages.findIndex(
      (message) => message.id === revisionGroupId && message.role === "user",
    );
    const originalUser = node.messages[userIndex];
    const originalAssistant = node.messages[userIndex + 1];
    if (!originalUser || originalAssistant?.role !== "assistant") return;

    const existingGroup = node.messageRevisions?.[revisionGroupId];
    const baseVariantId = newId();
    const baseVariants = existingGroup?.variants ?? [
      {
        id: baseVariantId,
        userMessage: { ...originalUser },
        assistantMessage: { ...originalAssistant },
      },
    ];
    const revisionId = newId();
    const userMessage = makeMessage("user", content);
    const assistantMessage = makePendingAssistant();
    const group: MessageRevisionGroup = {
      userMessageId: revisionGroupId,
      assistantMessageId: originalAssistant.id,
      activeVariantId: revisionId,
      variants: [
        ...baseVariants,
        { id: revisionId, userMessage, assistantMessage },
      ],
    };
    const updatedAt = timestamp();
    const nextChat: ChatTree = {
      ...activeChat,
      updatedAt,
      nodes: {
        ...activeChat.nodes,
        [nodeId]: {
          ...node,
          updatedAt,
          messageRevisions: {
            ...node.messageRevisions,
            [revisionGroupId]: group,
          },
        },
      },
    };
    setWorkspace((current) => ({
      ...current,
      chats: current.chats.map((chat) => (chat.id === nextChat.id ? nextChat : chat)),
    }));
    void askMessageRevision(
      nextChat,
      nodeId,
      revisionGroupId,
      userMessage,
      assistantMessage,
    );
  };

  const regenerateAssistantMessage = (
    nodeId: string,
    assistantId: string,
    modelOverride?: string,
    reasoningEffortOverride?: ReasoningEffort,
    chatId = workspaceRef.current.activeChatId,
  ) => {
    const chat = workspaceRef.current.chats.find((item) => item.id === chatId);
    if (!chat) return;
    const node = chat.nodes[nodeId];
    if (
      !node ||
      messagesForNode(node).some(
        (message) => message.role === "assistant" && message.pending,
      )
    ) {
      return;
    }

    const existingResponseEntry = Object.entries(node.responseRevisions ?? {}).find(
      ([, group]) => group.responses.some((response) => response.id === assistantId),
    );
    const existingResponseGroup = existingResponseEntry?.[1];
    const baseAssistantId = existingResponseGroup?.assistantMessageId ?? assistantId;
    const baseAssistant =
      existingResponseGroup?.responses.find(
        (response) => response.id === baseAssistantId,
      ) ?? assistantMessageById(node, baseAssistantId);
    if (!baseAssistant || baseAssistant.role !== "assistant") return;

    const messageRevisionEntry = Object.entries(node.messageRevisions ?? {}).find(
      ([, group]) =>
        group.variants.some(
          (variant) => variant.assistantMessage.id === baseAssistantId,
        ),
    );
    const messageVariant = messageRevisionEntry?.[1].variants.find(
      (variant) => variant.assistantMessage.id === baseAssistantId,
    );

    let revisionGroupId = messageRevisionEntry?.[0];
    let userMessage = messageVariant?.userMessage;
    if (!revisionGroupId || !userMessage) {
      const assistantIndex = node.messages.findIndex(
        (message) => message.id === baseAssistantId && message.role === "assistant",
      );
      const candidateUser = node.messages[assistantIndex - 1];
      if (
        assistantIndex < 1 ||
        candidateUser?.role !== "user"
      ) {
        return;
      }
      revisionGroupId = candidateUser.id;
      userMessage = candidateUser;
    }

    const assistantMessage = makePendingAssistant();
    const responseGroup: ResponseRevisionGroup = {
      assistantMessageId: baseAssistantId,
      activeResponseId: assistantMessage.id,
      responses: [
        ...(existingResponseGroup?.responses ?? [baseAssistant]),
        assistantMessage,
      ],
    };
    const updatedAt = timestamp();
    const nextChat: ChatTree = {
      ...chat,
      updatedAt,
      nodes: {
        ...chat.nodes,
        [nodeId]: {
          ...node,
          updatedAt,
          responseRevisions: {
            ...node.responseRevisions,
            [baseAssistantId]: responseGroup,
          },
        },
      },
    };
    setWorkspace((current) => ({
      ...current,
      chats: current.chats.map((chat) => (chat.id === nextChat.id ? nextChat : chat)),
    }));
    void askMessageRevision(
      nextChat,
      nodeId,
      revisionGroupId,
      userMessage,
      assistantMessage,
      modelOverride || reasoningEffortOverride
        ? {
            model: modelOverride ?? workspace.settings.model,
            reasoningEffort: compatibleReasoningEffort(
              providerKind(workspace.settings.provider),
              modelOverride ?? workspace.settings.model,
              reasoningEffortOverride ?? workspace.settings.reasoningEffort,
            ),
          }
        : undefined,
    );
  };

  const switchMessageRevision = (
    nodeId: string,
    revisionGroupId: string,
    variantId: string,
  ) => {
    if (!activeChat) return;
    updateChat(activeChat.id, (chat) => {
      const node = chat.nodes[nodeId];
      const group = node?.messageRevisions?.[revisionGroupId];
      if (!node || !group || !group.variants.some((variant) => variant.id === variantId)) {
        return chat;
      }
      return {
        ...chat,
        updatedAt: timestamp(),
        nodes: {
          ...chat.nodes,
          [nodeId]: {
            ...node,
            messageRevisions: {
              ...node.messageRevisions,
              [revisionGroupId]: { ...group, activeVariantId: variantId },
            },
          },
        },
      };
    });
  };

  const switchResponseRevision = (
    nodeId: string,
    responseGroupId: string,
    responseId: string,
  ) => {
    if (!activeChat) return;
    updateChat(activeChat.id, (chat) => {
      const node = chat.nodes[nodeId];
      const group = node?.responseRevisions?.[responseGroupId];
      if (!node || !group || !group.responses.some((response) => response.id === responseId)) {
        return chat;
      }
      return {
        ...chat,
        updatedAt: timestamp(),
        nodes: {
          ...chat.nodes,
          [nodeId]: {
            ...node,
            responseRevisions: {
              ...node.responseRevisions,
              [responseGroupId]: { ...group, activeResponseId: responseId },
            },
          },
        },
      };
    });
  };

  const switchAssistantEdit = (
    nodeId: string,
    assistantMessageId: string,
    variantId: string,
  ) => {
    if (!activeChat) return;
    setSelection(null);
    window.getSelection()?.removeAllRanges();
    updateChat(activeChat.id, (chat) => {
      const node = chat.nodes[nodeId];
      const group = node?.assistantEdits?.[assistantMessageId];
      const targetVariant = group?.variants.find((variant) => variant.id === variantId);
      const currentMessage = node && messagesForNode(node).find(
        (message) => message.id === assistantMessageId && message.role === "assistant",
      );
      const currentInlineElaboration = node?.inlineElaborations?.find(
        (elaboration) => elaboration.id === assistantMessageId,
      );
      const currentContent = currentMessage?.content ?? (
        node && currentInlineElaboration
          ? activeEditContent(
              node,
              currentInlineElaboration.id,
              currentInlineElaboration.content,
            )
          : null
      );
      if (
        !node ||
        !group ||
        !targetVariant ||
        currentContent === null ||
        group.activeVariantId === variantId
      ) {
        return chat;
      }

      const annotations = sourceAnnotations(chat, nodeId, assistantMessageId);
      const currentSnapshots = annotationSnapshots(annotations);
      const targetSnapshots = materializeAnnotationSnapshots(
        annotations,
        currentContent,
        targetVariant.content,
        targetVariant.anchors,
      );
      const variants = group.variants.map((variant) => {
        if (variant.id === group.activeVariantId) {
          return { ...variant, anchors: currentSnapshots };
        }
        if (variant.id === variantId) {
          return { ...variant, anchors: targetSnapshots };
        }
        return variant;
      });
      const updatedAt = timestamp();
      const applied = applyAnnotationSnapshots(chat, nodeId, targetSnapshots, updatedAt);
      if (!applied) return chat;
      applied.nodes[nodeId] = {
        ...applied.node,
        assistantEdits: {
          ...applied.node.assistantEdits,
          [assistantMessageId]: {
            ...group,
            activeVariantId: variantId,
            variants,
          },
        },
      };
      return { ...chat, nodes: applied.nodes, updatedAt };
    });
  };

  const createChat = (
    mode: "ask" | "import",
    content: string,
    suppliedTitle: string,
    categoryId: string | null,
  ) => {
    historyAction.current = "push";
    const createdAt = timestamp();
    const rootId = newId();
    const chatId = newId();
    const userMessage = makeMessage(mode === "import" ? "source" : "user", content);
    const assistantMessage =
      mode === "ask"
        ? makePendingAssistant()
        : null;
    const title = suppliedTitle || titleFrom(content, "New study");
    const root: ThreadNode = {
      id: rootId,
      parentId: null,
      title,
      messages: assistantMessage ? [userMessage, assistantMessage] : [userMessage],
      createdAt,
      updatedAt: createdAt,
    };
    const chat: ChatTree = {
      id: chatId,
      title,
      rootId,
      categoryId,
      nodes: { [rootId]: root },
      createdAt,
      updatedAt: createdAt,
    };
    setWorkspace((current) => ({
      ...current,
      activeChatId: chatId,
      chats: [chat, ...current.chats],
    }));
    setActiveNodeId(rootId);
    setDraft(null);
    if (assistantMessage) {
      void askModel(
        chat,
        rootId,
        userMessage,
        assistantMessage.id,
        assistantMessage.requestId,
      );
    }
  };

  const createPdfChat = (
    source: PdfChatSource,
    suppliedTitle: string,
    categoryId: string | null,
  ) => {
    historyAction.current = "push";
    const createdAt = timestamp();
    const rootId = newId();
    const chatId = newId();
    const filenameTitle = source.filename
      .replace(/\.pdf$/i, "")
      .replace(/[-_]+/g, " ")
      .trim();
    const title = suppliedTitle || filenameTitle || "Imported PDF";
    const pageSelection =
      source.pageStart &&
      source.pageEnd &&
      (source.pageStart !== 1 || source.pageEnd !== source.pageCount)
        ? ` pages ${source.pageStart}–${source.pageEnd}`
        : "";
    const sourceMessage = makeMessage(
      "source",
      `# Importing ${title}\n\nConverting${pageSelection} from **${source.filename}** to Markdown, then checking its formatting.`,
    );
    const root: ThreadNode = {
      id: rootId,
      parentId: null,
      title,
      messages: [sourceMessage],
      createdAt,
      updatedAt: createdAt,
    };
    const chat: ChatTree = {
      id: chatId,
      title,
      rootId,
      categoryId,
      source,
      nodes: { [rootId]: root },
      createdAt,
      updatedAt: createdAt,
    };
    setWorkspace((current) => ({
      ...current,
      activeChatId: chatId,
      chats: [chat, ...current.chats],
    }));
    setActiveNodeId(rootId);
    setDraft(null);
  };

  const sendToThread = (nodeId: string, content: string) => {
    if (!activeChat) return;
    const node = activeChat.nodes[nodeId];
    if (!node) return;
    const userMessage = makeMessage("user", content);
    const assistantMessage = makePendingAssistant();
    const updatedAt = timestamp();
    const nextChat: ChatTree = {
      ...activeChat,
      updatedAt,
      nodes: {
        ...activeChat.nodes,
        [nodeId]: {
          ...node,
          updatedAt,
          messages: [...node.messages, userMessage, assistantMessage],
        },
      },
    };
    setWorkspace((current) => ({
      ...current,
      chats: current.chats.map((chat) => (chat.id === nextChat.id ? nextChat : chat)),
    }));
    void askModel(
      nextChat,
      nodeId,
      userMessage,
      assistantMessage.id,
      assistantMessage.requestId,
      node.anchor,
    );
  };

  const beginElaboration = (request: string) => {
    if (!activeChat || !draft) return;
    historyAction.current = "push";
    const parent = activeChat.nodes[draft.sourceNodeId];
    if (!parent) return;
    const createdAt = timestamp();
    const childId = newId();
    const anchor = anchorFromDraft(draft);
    const userMessage = makeMessage("user", request);
    const assistantMessage = makePendingAssistant();
    const child: ThreadNode = {
      id: childId,
      parentId: parent.id,
      title: titleFrom(draft.quote, "Focused elaboration"),
      anchor,
      messages: [userMessage, assistantMessage],
      createdAt,
      updatedAt: createdAt,
    };
    const nextParent =
      parent.sourceEditUndo?.sourceMessageId === anchor.sourceMessageId
        ? { ...parent, sourceEditUndo: undefined, updatedAt: createdAt }
        : parent;
    const nextChat: ChatTree = {
      ...activeChat,
      updatedAt: createdAt,
      nodes: { ...activeChat.nodes, [parent.id]: nextParent, [childId]: child },
    };
    setWorkspace((current) => ({
      ...current,
      chats: current.chats.map((chat) => (chat.id === nextChat.id ? nextChat : chat)),
    }));
    setActiveNodeId(childId);
    draftReturnView.current = null;
    setDraft(null);
    setSelection(null);
    window.getSelection()?.removeAllRanges();
    void askModel(
      nextChat,
      childId,
      userMessage,
      assistantMessage.id,
      assistantMessage.requestId,
      anchor,
    );
  };

  const saveDrawerWidth = (width: number) => {
    const nextWidth = Math.min(720, Math.max(320, Math.round(width)));
    setDrawerWidth(nextWidth);
    setWorkspace((current) => ({
      ...current,
      settings: { ...current.settings, focusDrawerWidth: nextWidth },
    }));
  };

  const beginDrawerResize = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (event.button !== 0) return;
    event.preventDefault();

    const startX = event.clientX;
    const startWidth =
      event.currentTarget.parentElement?.getBoundingClientRect().width ?? drawerWidth;
    let nextWidth = startWidth;
    document.body.classList.add("resizing-drawer");

    const handleMove = (moveEvent: PointerEvent) => {
      nextWidth = Math.min(720, Math.max(320, startWidth + startX - moveEvent.clientX));
      setDrawerWidth(nextWidth);
    };

    const finishResize = () => {
      window.removeEventListener("pointermove", handleMove);
      window.removeEventListener("pointerup", finishResize);
      window.removeEventListener("pointercancel", finishResize);
      document.body.classList.remove("resizing-drawer");
      saveDrawerWidth(nextWidth);
    };

    window.addEventListener("pointermove", handleMove);
    window.addEventListener("pointerup", finishResize);
    window.addEventListener("pointercancel", finishResize);
  };

  const resizeDrawerWithKeyboard = (event: ReactKeyboardEvent<HTMLDivElement>) => {
    if (event.key !== "ArrowLeft" && event.key !== "ArrowRight") return;
    event.preventDefault();
    const currentWidth =
      event.currentTarget.parentElement?.getBoundingClientRect().width ?? drawerWidth;
    saveDrawerWidth(currentWidth + (event.key === "ArrowLeft" ? 24 : -24));
  };

  const openRenameNode = (nodeId: string, navigateToNode = true) => {
    if (!activeChat) return;
    const node = activeChat.nodes[nodeId];
    if (!node) return;
    setRenameDraft(node.title);
    setRenamingNodeId(nodeId);
    setChatMenuOpen(false);
    setBranchMenuOpen(null);
    if (navigateToNode && nodeId !== activeChat.rootId) {
      historyAction.current = "push";
      setActiveNodeId(nodeId);
      setFocusMaximized(false);
    }
  };

  const saveNodeName = () => {
    if (!activeChat || !renamingNodeId) return;
    const title = renameDraft.trim();
    if (!title) return;
    const updatedAt = timestamp();
    updateChat(activeChat.id, (chat) => ({
      ...chat,
      title: renamingNodeId === chat.rootId ? title : chat.title,
      updatedAt,
      nodes: {
        ...chat.nodes,
        [renamingNodeId]: { ...chat.nodes[renamingNodeId], title, updatedAt },
      },
    }));
    setRenamingNodeId(null);
    setChatMenuOpen(false);
  };

  const toggleChatPin = () => {
    if (!activeChat) return;
    updateChat(activeChat.id, (chat) => ({
      ...chat,
      pinned: !chat.pinned,
      updatedAt: timestamp(),
    }));
    setChatMenuOpen(false);
  };

  const saveCategory = () => {
    if (!categoryEditor) return;
    const name = categoryEditor.name.trim();
    if (!name) return;
    if (
      workspace.categories.some(
        (category) =>
          category.id !== categoryEditor.categoryId &&
          category.name.trim().toLowerCase() === name.toLowerCase(),
      )
    ) {
      return;
    }
    const updatedAt = timestamp();
    setWorkspace((current) => {
      const duplicate = current.categories.some(
        (category) =>
          category.id !== categoryEditor.categoryId &&
          category.name.trim().toLowerCase() === name.toLowerCase(),
      );
      if (duplicate) return current;
      if (categoryEditor.categoryId) {
        return {
          ...current,
          categories: current.categories.map((category) =>
            category.id === categoryEditor.categoryId
              ? { ...category, name, updatedAt }
              : category,
          ),
        };
      }
      const category: ChatCategory = {
        id: newId(),
        name,
        createdAt: updatedAt,
        updatedAt,
      };
      return { ...current, categories: [...current.categories, category] };
    });
    setCategoryEditor(null);
    setCategoryMenuId(null);
  };

  const moveCategory = (categoryId: string, direction: -1 | 1) => {
    setWorkspace((current) => {
      const index = current.categories.findIndex((category) => category.id === categoryId);
      const target = index + direction;
      if (index < 0 || target < 0 || target >= current.categories.length) return current;
      const categories = [...current.categories];
      [categories[index], categories[target]] = [categories[target], categories[index]];
      return { ...current, categories };
    });
    setCategoryMenuId(null);
  };

  const deleteCategory = (category: ChatCategory) => {
    const count = workspace.chats.filter((chat) => chat.categoryId === category.id).length;
    const detail = count
      ? ` ${count} ${count === 1 ? "chat" : "chats"} will become uncategorized.`
      : "";
    if (!window.confirm(`Delete the “${category.name}” category?${detail}`)) return;
    setWorkspace((current) => ({
      ...current,
      categories: current.categories.filter((candidate) => candidate.id !== category.id),
      chats: current.chats.map((chat) =>
        chat.categoryId === category.id ? { ...chat, categoryId: null } : chat,
      ),
      settings: {
        ...current.settings,
        collapsedCategoryIds: current.settings.collapsedCategoryIds.filter(
          (id) => id !== category.id,
        ),
      },
    }));
    setCategoryMenuId(null);
  };

  const moveActiveChat = (categoryId: string) => {
    if (!activeChat) return;
    updateChat(activeChat.id, (chat) => ({
      ...chat,
      categoryId: categoryId || null,
      updatedAt: timestamp(),
    }));
    setChatMenuOpen(false);
  };

  const loadChatsForExport = async (chatIds: string[]): Promise<WorkspaceState> => {
    await Promise.all(chatIds.map((chatId) => ensureChatLoaded(chatId)));
    return workspaceRef.current;
  };

  const exportAllChats = async () => {
    try {
      const completeWorkspace = await loadChatsForExport(
        workspaceRef.current.chats.map((chat) => chat.id),
      );
      downloadChatExport(
        makeChatExport(completeWorkspace, { type: "all" }),
        "locus-all-chats",
      );
    } catch (error) {
      window.alert(error instanceof Error ? error.message : "Could not load chats for export");
    }
  };

  const exportCategory = async (category: ChatCategory) => {
    try {
      const completeWorkspace = await loadChatsForExport(
        workspaceRef.current.chats
          .filter((chat) => chat.categoryId === category.id)
          .map((chat) => chat.id),
      );
      downloadChatExport(
        makeChatExport(completeWorkspace, {
          type: "category",
          categoryId: category.id,
          name: category.name,
        }),
        `locus-${category.name}`,
      );
      setCategoryMenuId(null);
    } catch (error) {
      window.alert(error instanceof Error ? error.message : "Could not load chats for export");
    }
  };

  const exportUncategorized = async () => {
    try {
      const completeWorkspace = await loadChatsForExport(
        workspaceRef.current.chats
          .filter((chat) => !chat.categoryId)
          .map((chat) => chat.id),
      );
      downloadChatExport(
        makeChatExport(completeWorkspace, {
          type: "category",
          categoryId: null,
          name: "Uncategorized",
        }),
        "locus-uncategorized",
      );
      setCategoryMenuId(null);
    } catch (error) {
      window.alert(error instanceof Error ? error.message : "Could not load chats for export");
    }
  };

  const toggleCategoryCollapse = (categoryId: string) => {
    setWorkspace((current) => {
      const collapsed = current.settings.collapsedCategoryIds.includes(categoryId);
      return {
        ...current,
        settings: {
          ...current.settings,
          collapsedCategoryIds: collapsed
            ? current.settings.collapsedCategoryIds.filter((id) => id !== categoryId)
            : [...current.settings.collapsedCategoryIds, categoryId],
        },
      };
    });
    setCategoryMenuId(null);
  };

  const exportActiveChat = () => {
    if (!activeChat) return;
    downloadChatExport(
      makeChatExport(workspace, {
        type: "chat",
        chatId: activeChat.id,
        title: activeChat.title,
      }),
      `locus-${activeChat.title}`,
    );
    setChatMenuOpen(false);
  };

  const resetJsonImport = () => {
    setJsonImportOpen(false);
    setJsonImport(null);
    setJsonImportFilename("");
    setJsonImportError("");
    setJsonImportTarget("uncategorized");
    setJsonImportNewCategory("");
  };

  const readJsonImportFile = async (file: File | undefined) => {
    setJsonImport(null);
    setJsonImportFilename(file?.name ?? "");
    setJsonImportError("");
    if (!file) return;
    try {
      const parsed = parseChatImport(await file.text());
      setJsonImport(parsed);
      setJsonImportTarget(parsed.categories.length ? "preserve" : "uncategorized");
    } catch (error) {
      setJsonImportError(
        error instanceof Error ? error.message : "The JSON file could not be read.",
      );
    }
  };

  const importJsonChats = () => {
    if (!jsonImport) return;
    if (jsonImportTarget === "new" && !jsonImportNewCategory.trim()) return;
    const importedChats = jsonImport.chats.map((chat) => cloneChatForImport(chat, newId()));
    const firstChat = importedChats[0] ?? null;
    setWorkspace((current) => {
      let categories = [...current.categories];
      let commonCategoryId: string | null = null;
      const categoryMap = new Map<string, string>();

      if (jsonImportTarget === "new") {
        const name = jsonImportNewCategory.trim();
        const existing = categories.find(
          (category) => category.name.trim().toLowerCase() === name.toLowerCase(),
        );
        if (existing) {
          commonCategoryId = existing.id;
        } else {
          const createdAt = timestamp();
          const category: ChatCategory = {
            id: newId(),
            name,
            createdAt,
            updatedAt: createdAt,
          };
          categories.push(category);
          commonCategoryId = category.id;
        }
      } else if (jsonImportTarget === "uncategorized") {
        commonCategoryId = null;
      } else if (jsonImportTarget === "preserve") {
        jsonImport.categories.forEach((importedCategory) => {
          const existing = categories.find(
            (category) =>
              category.name.trim().toLowerCase() ===
              importedCategory.name.trim().toLowerCase(),
          );
          if (existing) {
            categoryMap.set(importedCategory.id, existing.id);
            return;
          }
          const category = { ...importedCategory, id: newId() };
          categories.push(category);
          categoryMap.set(importedCategory.id, category.id);
        });
      } else if (categories.some((category) => category.id === jsonImportTarget)) {
        commonCategoryId = jsonImportTarget;
      }

      const chats = importedChats.map((chat, index) => ({
        ...chat,
        categoryId:
          jsonImportTarget === "preserve"
            ? chat.categoryId
              ? categoryMap.get(chat.categoryId) ?? null
              : null
            : commonCategoryId,
        // Preserve export ordering while making equal timestamps deterministic in the sidebar.
        updatedAt: chat.updatedAt || new Date(Date.now() - index).toISOString(),
      }));
      return {
        ...current,
        categories,
        activeChatId: firstChat?.id ?? current.activeChatId,
        chats: [...chats, ...current.chats],
      };
    });

    if (firstChat) {
      historyAction.current = "push";
      setActiveNodeId(firstChat.rootId);
      setDraft(null);
      setSelection(null);
      setFocusMaximized(false);
      setSidebarOpen(false);
    }
    setSearch("");
    resetJsonImport();
  };

  const deleteActiveChat = () => {
    if (!activeChat || !window.confirm(`Delete “${activeChat.title}”?`)) return;
    historyAction.current = "push";
    setWorkspace((current) => ({
      ...current,
      activeChatId: null,
      chats: current.chats.filter((chat) => chat.id !== activeChat.id),
    }));
    setActiveNodeId(null);
    setDraft(null);
    setSelection(null);
    setChatMenuOpen(false);
    setBranchMenuOpen(null);
    setRenamingNodeId(null);
    setFocusMaximized(false);
  };

  const stopWorkspaceJob = (job: WorkspaceJob) => {
    if (job.kind === "response") {
      void stopResponse(job.nodeId, job.subjectId, job.chatId);
      return;
    }
    if (job.kind === "definition") {
      void stopDefinition(job.chatId, job.nodeId, job.subjectId);
      return;
    }
    if (job.kind === "visualization") {
      void stopVisualization(job.chatId, job.nodeId, job.subjectId);
      return;
    }
    if (job.kind === "inline-elaboration") {
      void stopInlineElaboration(job.chatId, job.nodeId, job.subjectId);
    }
  };

  const retryWorkspaceJob = (job: WorkspaceJob) => {
    const chat = workspaceRef.current.chats.find((item) => item.id === job.chatId);
    const node = chat?.nodes[job.nodeId];
    if (!chat || !node) return;
    if (job.kind === "response") {
      regenerateAssistantMessage(
        job.nodeId,
        job.subjectId,
        undefined,
        undefined,
        job.chatId,
      );
      return;
    }
    if (job.kind === "definition") {
      const definition = node.definitions?.find((item) => item.id === job.subjectId);
      if (definition) {
        regenerateDefinition(
          job.chatId,
          job.nodeId,
          job.subjectId,
          definition.hint ?? "",
        );
      }
      return;
    }
    if (job.kind === "visualization") {
      const visualization = node.visualizations?.find(
        (item) => item.id === job.subjectId,
      );
      if (visualization) {
        void generateVisualization(
          job.chatId,
          job.nodeId,
          job.subjectId,
          visualization.hint,
          visualizationEngine(visualization),
          undefined,
          visualization.contextScope,
        );
      }
      return;
    }
    if (job.kind === "inline-elaboration") {
      const elaboration = node.inlineElaborations?.find(
        (item) => item.id === job.subjectId,
      );
      if (elaboration) {
        generateInlineElaboration(
          job.chatId,
          job.nodeId,
          job.subjectId,
          elaboration.hint,
        );
      }
    }
  };

  const filteredChats = useMemo(() => {
    const matchingChatIds = new Set(workspaceSearchResults.map((result) => result.chatId));
    return workspace.chats
      .filter((chat) => !search.trim() || matchingChatIds.has(chat.id))
      .sort((left, right) => Number(Boolean(right.pinned)) - Number(Boolean(left.pinned)));
  }, [search, workspace.chats, workspaceSearchResults]);

  const chatsByCategory = useMemo(() => {
    const grouped = new Map<string, ChatTree[]>();
    workspace.categories.forEach((category) => grouped.set(category.id, []));
    const uncategorized: ChatTree[] = [];
    filteredChats.forEach((chat) => {
      const group = chat.categoryId ? grouped.get(chat.categoryId) : null;
      if (group) group.push(chat);
      else uncategorized.push(chat);
    });
    return { grouped, uncategorized };
  }, [filteredChats, workspace.categories]);

  const openChat = async (chat: ChatTree) => {
    try {
      chat = await ensureChatLoaded(chat.id);
    } catch (error) {
      window.alert(error instanceof Error ? error.message : "Could not load this chat");
      return;
    }
    historyAction.current = "push";
    setWorkspace((current) => ({ ...current, activeChatId: chat.id }));
    setActiveNodeId(chat.rootId);
    setDraft(null);
    setSelection(null);
    setSidebarOpen(false);
    setChatMenuOpen(false);
    setBranchMenuOpen(null);
    setRenamingNodeId(null);
    setCategoryMenuId(null);
    setFocusMaximized(false);
  };

  const startNew = (mode: "ask" | "import") => {
    historyAction.current = "push";
    setNewMode(mode);
    setWorkspace((current) => ({ ...current, activeChatId: null }));
    setActiveNodeId(null);
    setDraft(null);
    setSidebarOpen(false);
    setChatMenuOpen(false);
    setBranchMenuOpen(null);
    setRenamingNodeId(null);
    setCategoryMenuId(null);
    setFocusMaximized(false);
  };

  const openSidebar = () => {
    if (window.matchMedia("(min-width: 1021px)").matches) {
      setWorkspace((current) => ({
        ...current,
        settings: { ...current.settings, sidebarCollapsed: false },
      }));
      return;
    }
    setSidebarOpen(true);
  };

  const collapseSidebar = () => {
    setSidebarOpen(false);
    setWorkspace((current) => ({
      ...current,
      settings: { ...current.settings, sidebarCollapsed: true },
    }));
  };

  const selectModel = (model: string) => {
    setWorkspace((current) => {
      const reasoningEffort = compatibleReasoningEffort(
        providerKind(current.settings.provider), model, current.settings.reasoningEffort,
      );
      return {
        ...current,
        settings: {
          ...current.settings,
          model,
          reasoningEffort,
          providerModels: {
            ...current.settings.providerModels,
            [current.settings.provider]: model,
          },
        },
      };
    });
  };

  const selectReasoningEffort = (reasoningEffort: ReasoningEffort) => {
    setWorkspace((current) => ({
      ...current,
      settings: { ...current.settings, reasoningEffort },
    }));
  };

  const toggleTheme = () => {
    setWorkspace((current) => ({
      ...current,
      settings: {
        ...current.settings,
        theme: current.settings.theme === "dark" ? "light" : "dark",
      },
    }));
  };

  const setMobileSelectionAction = (
    index: number,
    action: WorkspaceState["settings"]["mobileSelectionActions"][number],
  ) => {
    setWorkspace((current) => {
      const actions = [...current.settings.mobileSelectionActions];
      const existingIndex = actions.indexOf(action);
      if (existingIndex >= 0 && existingIndex !== index) {
        [actions[index], actions[existingIndex]] = [actions[existingIndex], actions[index]];
      } else {
        actions[index] = action;
      }
      return {
        ...current,
        settings: {
          ...current.settings,
          mobileSelectionActions: actions,
        },
      };
    });
  };

  const applyComposerInsertion = (id: string) => {
    setComposerInsertion((current) => (current?.id === id ? null : current));
  };

  const quoteSelectionInThread = () => {
    if (!selection) return;
    setComposerInsertion({
      id: newId(),
      nodeId: selection.sourceNodeId,
      value: markdownBlockquote(selection.quote),
    });
    window.getSelection()?.removeAllRanges();
    setSelection(null);
  };

  const visualizeSelection = () => {
    if (!activeChat || !selection) return;
    const node = activeChat.nodes[selection.sourceNodeId];
    if (!node) return;
    const matchesSelection = (visualization: InlineVisualization) =>
      visualization.anchor.sourceMessageId === selection.sourceMessageId &&
      visualization.anchor.blockIndex === selection.blockIndex &&
      visualization.anchor.quote === selection.quote;
    const existing = (node.visualizations ?? []).find(matchesSelection);
    window.getSelection()?.removeAllRanges();
    setSelection(null);
    if (existing) {
      window.requestAnimationFrame(() => {
        document
          .querySelector<HTMLElement>(`[data-visualization-id="${CSS.escape(existing.id)}"]`)
          ?.scrollIntoView({ behavior: "smooth", block: "center" });
      });
      return;
    }

    const createdAt = timestamp();
    const visualization: InlineVisualization = {
      id: newId(),
      anchor: anchorFromDraft(selection),
      hint: "",
      status: "draft",
      engine: "metapost",
      contextScope: "selection",
      createdAt,
      updatedAt: createdAt,
    };
    setWorkspace((current) => ({
      ...current,
      chats: current.chats.map((chat) =>
        chat.id !== activeChat.id
          ? chat
          : (() => {
              const currentNode = chat.nodes[node.id] ?? node;
              return {
              ...chat,
              updatedAt: createdAt,
              nodes: {
                ...chat.nodes,
                [node.id]: {
                  ...currentNode,
                  updatedAt: createdAt,
                  sourceEditUndo:
                    currentNode.sourceEditUndo?.sourceMessageId === selection.sourceMessageId
                      ? undefined
                      : currentNode.sourceEditUndo,
                  visualizations: [...(currentNode.visualizations ?? []), visualization],
                },
              },
            };
          })(),
      ),
    }));
  };

  const elaborateInlineSelection = () => {
    if (!activeChat || !selection) return;
    const node = activeChat.nodes[selection.sourceNodeId];
    if (!node) return;
    const matchesSelection = (elaboration: InlineElaboration) =>
      elaboration.anchor.sourceMessageId === selection.sourceMessageId &&
      elaboration.anchor.blockIndex === selection.blockIndex &&
      elaboration.anchor.quote === selection.quote;
    const existing = (node.inlineElaborations ?? []).find(matchesSelection);
    window.getSelection()?.removeAllRanges();
    setSelection(null);
    if (existing) {
      window.requestAnimationFrame(() => {
        const target = document.querySelector<HTMLElement>(
          `[data-inline-elaboration-id="${CSS.escape(existing.id)}"]`,
        );
        target?.dispatchEvent(new CustomEvent("locus:expand-inline-elaboration"));
        target?.scrollIntoView({ behavior: "smooth", block: "center" });
      });
      return;
    }

    const createdAt = timestamp();
    const elaboration: InlineElaboration = {
      id: newId(),
      anchor: anchorFromDraft(selection),
      hint: "",
      content: "",
      createdAt,
      updatedAt: createdAt,
    };
    setWorkspace((current) => ({
      ...current,
      chats: current.chats.map((chat) => {
        if (chat.id !== activeChat.id) return chat;
        const currentNode = chat.nodes[node.id] ?? node;
        return {
          ...chat,
          updatedAt: createdAt,
          nodes: {
            ...chat.nodes,
            [node.id]: {
              ...currentNode,
              updatedAt: createdAt,
              sourceEditUndo:
                currentNode.sourceEditUndo?.sourceMessageId === selection.sourceMessageId
                  ? undefined
                  : currentNode.sourceEditUndo,
              inlineElaborations: [
                ...(currentNode.inlineElaborations ?? []),
                elaboration,
              ],
            },
          },
        };
      }),
    }));
  };

  const defineSelection = () => {
    if (!activeChat || !selection) return;
    const node = activeChat.nodes[selection.sourceNodeId];
    if (!node) return;
    const liveSelection = window.getSelection();
    const selectedRange =
      liveSelection?.rangeCount && !liveSelection.isCollapsed
        ? liveSelection.getRangeAt(0).cloneRange()
        : null;
    const getAnchorRect = selectedRange
      ? () => selectedRange.getBoundingClientRect()
      : undefined;
    const clearNativeSelectionAfterHighlight = () => {
      if (!selectedRange) return;
      window.requestAnimationFrame(() => {
        const current = window.getSelection();
        if (!current?.rangeCount) return;
        const range = current.getRangeAt(0);
        if (
          range.startContainer === selectedRange.startContainer &&
          range.startOffset === selectedRange.startOffset &&
          range.endContainer === selectedRange.endContainer &&
          range.endOffset === selectedRange.endOffset
        ) {
          current.removeAllRanges();
        }
      });
    };
    const matchesSelection = (definition: InlineDefinition) =>
        definition.anchor.sourceMessageId === selection.sourceMessageId &&
        definition.anchor.blockIndex === selection.blockIndex &&
        definition.anchor.quote === selection.quote;
    const existing = (node.definitions ?? []).find(
      (definition) => !definition.error && matchesSelection(definition),
    );
    if (existing) {
      setDefinitionPopover({
        chatId: activeChat.id,
        nodeId: node.id,
        definitionId: existing.id,
        rect: selection.rect,
        getAnchorRect,
      });
      setSelection(null);
      clearNativeSelectionAfterHighlight();
      return;
    }

    const createdAt = timestamp();
    const definition: InlineDefinition = {
      id: newId(),
      anchor: anchorFromDraft(selection),
      content: "",
      createdAt,
      hint: "",
      draft: true,
      pending: false,
    };
    const nextChat: ChatTree = {
      ...activeChat,
      updatedAt: createdAt,
      nodes: {
        ...activeChat.nodes,
        [node.id]: {
          ...node,
          updatedAt: createdAt,
          sourceEditUndo:
            node.sourceEditUndo?.sourceMessageId === selection.sourceMessageId
              ? undefined
              : node.sourceEditUndo,
          definitions: [
            ...(node.definitions ?? []).filter(
              (current) => !current.error || !matchesSelection(current),
            ),
            definition,
          ],
        },
      },
    };
    setWorkspace((current) => ({
      ...current,
      chats: current.chats.map((chat) =>
        chat.id === nextChat.id ? nextChat : chat,
      ),
    }));
    setDefinitionPopover({
      chatId: activeChat.id,
      nodeId: node.id,
      definitionId: definition.id,
      rect: selection.rect,
      getAnchorRect,
    });
    setSelection(null);
    clearNativeSelectionAfterHighlight();
  };

  if (!loaded) {
    return (
      <div className="loading-screen">
        <div className="brand-mark"><GitBranch size={20} /></div>
        <span>Opening your workspace…</span>
      </div>
    );
  }

  if (loadError) {
    return (
      <div className="loading-screen loading-screen--error">
        <div className="brand-mark"><GitBranch size={20} /></div>
        <strong>Could not open your workspace</strong>
        <span>{loadError}</span>
        <button type="button" onClick={() => window.location.reload()}>Retry</button>
      </div>
    );
  }

  const drawerOpen = Boolean(activeChat && (draft || sideNode));
  const chatProviderKind = providerKind(workspace.settings.provider);
  const activeBranchCount = activeChat ? Object.keys(activeChat.nodes).length - 1 : 0;
  const activePath = activeChat && sideNode ? threadPath(activeChat, sideNode.id) : [];
  const draftPath = activeChat && draft ? threadPath(activeChat, draft.sourceNodeId) : [];
  const leftPanePath = activeChat && leftPaneNode ? threadPath(activeChat, leftPaneNode.id) : [];
  const leftPaneIsRoot = Boolean(
    activeChat && leftPaneNode && leftPaneNode.id === activeChat.rootId,
  );
  const displayedDefinition =
    definitionPopover && activeChat?.id === definitionPopover.chatId
      ? activeChat.nodes[definitionPopover.nodeId]?.definitions?.find(
          (definition) => definition.id === definitionPopover.definitionId,
        ) ?? null
      : null;
  const drawerResizeHandle = (
    <div
      className="drawer-resize-handle"
      role="separator"
      aria-label="Resize elaboration sidebar"
      aria-orientation="vertical"
      aria-valuemin={320}
      aria-valuemax={720}
      aria-valuenow={drawerWidth}
      tabIndex={0}
      onPointerDown={beginDrawerResize}
      onKeyDown={resizeDrawerWithKeyboard}
    />
  );
  const renderBranchMenuControl = (placement: "main" | "focus") => {
    if (!activeChat) return null;
    const open = branchMenuOpen === placement;
    return (
      <div className="header-popover-anchor">
        <button
          className="branch-stat branch-stat--button"
          type="button"
          aria-label="Show branches"
          aria-haspopup="true"
          aria-expanded={open}
          onClick={() => {
            setBranchMenuOpen((current) => current === placement ? null : placement);
            setChatMenuOpen(false);
            setRenamingNodeId(null);
          }}
        >
          <GitBranch size={14} /> {activeBranchCount}
        </button>
        {open && (
          <section className="branch-menu" aria-label="Branch tree">
            <header>
              <span>Branches</span>
              <strong>{activeBranchCount}</strong>
            </header>
            <div className="branch-menu__body">
              {activeBranchCount ? (
                <BranchTree
                  chat={activeChat}
                  parentId={activeChat.rootId}
                  activeNodeId={activeNodeId}
                  root
                  onRename={openRenameNode}
                  onDelete={deleteBranchSubtree}
                  onOpen={(nodeId) => {
                    historyAction.current = "push";
                    setActiveNodeId(nodeId);
                    setDraft(null);
                    setSelection(null);
                    setFocusMaximized(
                      placement === "focus" && focusMaximized && nodeId !== activeChat.rootId,
                    );
                    setBranchMenuOpen(null);
                  }}
                />
              ) : (
                <p>No branches yet.</p>
              )}
            </div>
          </section>
        )}
      </div>
    );
  };
  const renderChatRow = (chat: ChatTree) => {
    const branchCount = isChatLoaded(chat)
      ? Math.max(0, Object.keys(chat.nodes).length - 1)
      : Math.max(0, chat.branchCount ?? 0);
    return (
      <button
        type="button"
        className={`chat-row ${chat.id === activeChat?.id ? "active" : ""} ${chat.pinned ? "chat-row--pinned" : ""}`}
        key={chat.id}
        disabled={loadingChatIds.has(chat.id)}
        onClick={() => void openChat(chat)}
      >
        {loadingChatIds.has(chat.id) ? (
          <LoaderCircle className="spin" size={15} />
        ) : chat.pinned ? (
          <Pin size={15} />
        ) : (
          <BookOpenText size={15} />
        )}
        <span>
          <strong><InlineMath source={chat.title} /></strong>
          <small>
            {branchCount
              ? `${branchCount} elaboration${branchCount === 1 ? "" : "s"}`
              : "Main thread only"}
          </small>
        </span>
        {branchCount > 0 && isChatLoaded(chat) && <em>{treeDepth(chat)}</em>}
      </button>
    );
  };
  const uncategorizedCollapsed =
    !search &&
    workspace.settings.collapsedCategoryIds.includes(UNCATEGORIZED_CATEGORY_ID);

  return (
    <div
      className={`app-shell ${workspace.settings.sidebarCollapsed ? "app-shell--sidebar-collapsed" : ""} ${drawerOpen ? "app-shell--drawer" : ""} ${focusMaximized && sideNode ? "app-shell--focus-maximized" : ""}`}
      data-theme={workspace.settings.theme}
      style={
        {
          "--focus-drawer-width": `${drawerWidth}px`,
          "--text-scale": workspace.settings.textScale / 100,
        } as CSSProperties
      }
    >
      <aside className={`sidebar ${sidebarOpen ? "sidebar--open" : ""}`}>
        {categoryMenuId && (
          <button
            className="category-menu-scrim"
            type="button"
            aria-label="Close category menu"
            onClick={() => setCategoryMenuId(null)}
          />
        )}
        <div className="sidebar__top">
          <div className="brand">
            <div className="brand-mark"><GitBranch size={18} /></div>
            <span>Locus</span>
            <small>{runtime.mode === "hosted" ? "CLOUD" : "LOCAL"}</small>
            <button
              className="sidebar-collapse-button"
              type="button"
              title="Collapse sidebar"
              aria-label="Collapse studies sidebar"
              onClick={collapseSidebar}
            >
              <PanelLeftClose size={15} />
            </button>
          </div>
          <button className="mobile-close" type="button" aria-label="Close menu" onClick={() => setSidebarOpen(false)}>
            <X size={18} />
          </button>
          <button className="new-button" type="button" onClick={() => startNew("ask")}>
            <Plus size={16} /> New study
            <span>⌘ N</span>
          </button>
          <SidebarSearchBox
            committedValue={search}
            onCommittedValueChange={setSearch}
          />
        </div>

        <div className="chat-list">
          <div className="list-heading">
            <p className="list-label">Studies</p>
            <button
              type="button"
              aria-label="Create category"
              title="Create category"
              onClick={() => setCategoryEditor({ categoryId: null, name: "" })}
            >
              <Plus size={13} /> Category
            </button>
          </div>
          {search ? (
            workspaceSearchPending ? (
              <p className="empty-list">Searching all studies…</p>
            ) : workspaceSearchError ? (
              <p className="empty-list">{workspaceSearchError}</p>
            ) : workspaceSearchResults.length ? (
              <div className="workspace-search-results" role="list" aria-label="Search results">
                {workspaceSearchResults.map((result) => (
                  <button
                    type="button"
                    role="listitem"
                    key={result.id}
                    onClick={() => navigateToStudyLocation(result)}
                  >
                    {result.kind === "thread" ? (
                      <GitBranch size={14} />
                    ) : result.kind === "definition" ? (
                      <BookOpen size={14} />
                    ) : result.kind === "visualization" ? (
                      <ChartNoAxesCombined size={14} />
                    ) : result.kind === "inline-elaboration" ? (
                      <Sparkles size={14} />
                    ) : (
                      <Search size={14} />
                    )}
                    <span>
                      <strong><InlineMath source={result.title} /></strong>
                      <small>{result.context}</small>
                      <em>{result.snippet}</em>
                    </span>
                    <ChevronRight size={12} />
                  </button>
                ))}
              </div>
            ) : (
              <p className="empty-list">No matching titles, messages, equations, or annotations</p>
            )
          ) : (
            <>
              {workspace.categories.map((category, categoryIndex) => {
                const chats = chatsByCategory.grouped.get(category.id) ?? [];
                if (search && !chats.length) return null;
                const collapsed =
                  !search && workspace.settings.collapsedCategoryIds.includes(category.id);
                return (
                  <section
                    className={`category-group ${collapsed ? "category-group--collapsed" : ""}`}
                    key={category.id}
                  >
                    <header className="category-header">
                      <button
                        className="category-toggle"
                        type="button"
                        aria-expanded={!collapsed}
                        aria-label={`${collapsed ? "Expand" : "Collapse"} ${category.name}`}
                        onClick={() => toggleCategoryCollapse(category.id)}
                      >
                        <ChevronRight
                          className={`category-chevron ${collapsed ? "" : "category-chevron--open"}`}
                          size={12}
                        />
                        <Folder size={13} />
                        <strong>{category.name}</strong>
                        <span>{chats.length}</span>
                      </button>
                      <button
                        className="category-options-button"
                        type="button"
                        aria-label={`Options for ${category.name}`}
                        aria-haspopup="true"
                        aria-expanded={categoryMenuId === category.id}
                        onClick={() =>
                          setCategoryMenuId((open) =>
                            open === category.id ? null : category.id,
                          )
                        }
                      >
                        <MoreHorizontal size={14} />
                      </button>
                    </header>
                    {categoryMenuId === category.id && (
                      <div className="category-menu" aria-label={`${category.name} options`}>
                        <button
                          type="button"
                          onClick={() =>
                            setCategoryEditor({
                              categoryId: category.id,
                              name: category.name,
                            })
                          }
                        >
                          <Pencil size={14} /> Rename
                        </button>
                        <button
                          type="button"
                          disabled={categoryIndex === 0}
                          onClick={() => moveCategory(category.id, -1)}
                        >
                          <ArrowUp size={14} /> Move up
                        </button>
                        <button
                          type="button"
                          disabled={categoryIndex === workspace.categories.length - 1}
                          onClick={() => moveCategory(category.id, 1)}
                        >
                          <ArrowDown size={14} /> Move down
                        </button>
                        <button type="button" onClick={() => exportCategory(category)}>
                          <Download size={14} /> Export category
                        </button>
                        <div />
                        <button
                          className="category-menu__danger"
                          type="button"
                          onClick={() => deleteCategory(category)}
                        >
                          <Trash2 size={14} /> Delete category
                        </button>
                      </div>
                    )}
                    {!collapsed && (
                      <div className="category-chats">
                        {chats.length ? (
                          chats.map(renderChatRow)
                        ) : (
                          <p className="category-empty">No chats</p>
                        )}
                      </div>
                    )}
                  </section>
                );
              })}
              {(!search || chatsByCategory.uncategorized.length > 0) && (
                <section
                  className={`category-group category-group--uncategorized ${uncategorizedCollapsed ? "category-group--collapsed" : ""}`}
                >
                  <header className="category-header">
                    <button
                      className="category-toggle"
                      type="button"
                      aria-expanded={!uncategorizedCollapsed}
                      aria-label={`${uncategorizedCollapsed ? "Expand" : "Collapse"} Uncategorized`}
                      onClick={() => toggleCategoryCollapse(UNCATEGORIZED_CATEGORY_ID)}
                    >
                      <ChevronRight
                        className={`category-chevron ${uncategorizedCollapsed ? "" : "category-chevron--open"}`}
                        size={12}
                      />
                      <Folder size={13} />
                      <strong>Uncategorized</strong>
                      <span>{chatsByCategory.uncategorized.length}</span>
                    </button>
                    <button
                      className="category-options-button"
                      type="button"
                      aria-label="Options for Uncategorized"
                      aria-haspopup="true"
                      aria-expanded={categoryMenuId === UNCATEGORIZED_CATEGORY_ID}
                      onClick={() =>
                        setCategoryMenuId((open) =>
                          open === UNCATEGORIZED_CATEGORY_ID
                            ? null
                            : UNCATEGORIZED_CATEGORY_ID,
                        )
                      }
                    >
                      <MoreHorizontal size={14} />
                    </button>
                  </header>
                  {categoryMenuId === UNCATEGORIZED_CATEGORY_ID && (
                    <div className="category-menu" aria-label="Uncategorized options">
                      <button
                        type="button"
                        disabled={!chatsByCategory.uncategorized.length}
                        onClick={exportUncategorized}
                      >
                        <Download size={14} /> Export category
                      </button>
                    </div>
                  )}
                  {!uncategorizedCollapsed && (
                    <div className="category-chats">
                      {chatsByCategory.uncategorized.length ? (
                        chatsByCategory.uncategorized.map(renderChatRow)
                      ) : (
                        <p className="category-empty">Your uncategorized chats will appear here.</p>
                      )}
                    </div>
                  )}
                </section>
              )}
            </>
          )}
        </div>

        <div className="sidebar__footer">
          {onOpenDeviceLibrary && (
            <button className="settings-launcher" type="button" onClick={() => { setSidebarOpen(false); onOpenDeviceLibrary(); }}>
              <Download size={16} />
              <span><strong>Device library</strong><small>Read downloaded studies offline</small></span>
              <ChevronRight size={14} />
            </button>
          )}
          <button
            className="settings-launcher study-tools-launcher"
            type="button"
            onClick={() => {
              setStudyToolsOpen(activeChat ? "map" : "jobs");
              setSidebarOpen(false);
            }}
          >
            <MapIcon size={16} />
            <span>
              <strong>Study tools</strong>
              <small>
                {allWorkspaceJobs.some((job) => job.status === "running")
                  ? `${allWorkspaceJobs.filter((job) => job.status === "running").length} running`
                  : activeChat
                    ? "Map, anchors, and jobs"
                    : "Workspace jobs"}
              </small>
            </span>
            {allWorkspaceJobs.some((job) => job.status === "running") ? (
              <em className="study-tools-launcher__badge">
                {allWorkspaceJobs.filter((job) => job.status === "running").length}
              </em>
            ) : (
              <ChevronRight size={14} />
            )}
          </button>
          <button
            className="settings-launcher"
            type="button"
            onClick={() => {
              setSettingsOpen(true);
              setSidebarOpen(false);
            }}
          >
            <Settings2 size={16} />
            <span>
              <strong>Settings</strong>
              <small>Workspace preferences</small>
            </span>
            <ChevronRight size={14} />
          </button>
          <button
            className="theme-toggle-button sidebar-theme-toggle"
            type="button"
            aria-label={
              workspace.settings.theme === "dark" ? "Use light mode" : "Use dark mode"
            }
            aria-pressed={workspace.settings.theme === "dark"}
            onClick={toggleTheme}
          >
            {workspace.settings.theme === "dark" ? <Sun size={15} /> : <Moon size={15} />}
            <span>
              <small>Appearance</small>
              <strong>
                {workspace.settings.theme === "dark" ? "Dark mode" : "Light mode"}
              </strong>
            </span>
            <i className="theme-switch" aria-hidden="true"><span /></i>
          </button>
          <div className={`save-status save-status--${saveState}`}>
            <i />
            {saveState === "saved"
              ? runtime.mode === "hosted" ? "Saved securely" : "Saved locally"
              : saveState === "saving"
                ? "Saving…"
                : "Save failed"}
          </div>
        </div>
      </aside>

      {sidebarOpen && <button className="sidebar-scrim" type="button" aria-label="Close menu" onClick={() => setSidebarOpen(false)} />}

      {(chatMenuOpen || branchMenuOpen) && (
        <button
          className="chat-menu-scrim"
          type="button"
          aria-label="Close header menu"
          onClick={() => {
            setChatMenuOpen(false);
            setBranchMenuOpen(null);
            setRenamingNodeId(null);
          }}
        />
      )}

      {!activeChat || !rootNode || !leftPaneNode ? (
        <NewChatScreen
          initialMode={newMode}
          onCreate={createChat}
          onPdfQueued={createPdfChat}
          onOpenSidebar={openSidebar}
          categories={workspace.categories}
          provider={chatProviderKind}
          providerRef={workspace.settings.provider}
          modelOptions={providerModels}
          model={workspace.settings.model}
          onModelChange={selectModel}
          reasoningEffort={workspace.settings.reasoningEffort}
          onReasoningEffortChange={selectReasoningEffort}
          maxOutputTokens={workspace.settings.maxOutputTokens}
          sendShortcut={workspace.settings.sendShortcut}
        />
      ) : (
        <main className={`main-pane ${leftPaneIsRoot ? "" : "main-pane--stacked"}`}>
          <header className="pane-header">
            <button className="menu-button" type="button" aria-label="Open studies" onClick={openSidebar}>
              <Menu size={19} />
            </button>
            <div className="pane-header__title">
              <span>
                {leftPaneIsRoot ? "Main thread" : `Focus · depth ${leftPanePath.length - 1}`}
              </span>
              {renamingNodeId === leftPaneNode.id ? (
                <form
                  className="inline-title-editor"
                  onSubmit={(event) => {
                    event.preventDefault();
                    saveNodeName();
                  }}
                >
                  <input
                    autoFocus
                    aria-label={leftPaneIsRoot ? "Rename main thread" : "Rename branch"}
                    value={renameDraft}
                    onChange={(event) => setRenameDraft(event.target.value)}
                    onKeyDown={(event) => {
                      if (event.key === "Escape") {
                        event.stopPropagation();
                        setRenamingNodeId(null);
                      }
                    }}
                  />
                  <button type="submit" disabled={!renameDraft.trim()}>Save</button>
                </form>
              ) : (
                <div className="inline-title-row">
                  <h1>
                    <InlineMath
                      source={leftPaneIsRoot ? activeChat.title : leftPaneNode.title}
                    />
                  </h1>
                  <button
                    className="inline-rename-button"
                    type="button"
                    aria-label={leftPaneIsRoot ? "Rename main thread" : "Rename branch"}
                    onClick={() => openRenameNode(leftPaneNode.id, false)}
                  >
                    <Pencil size={11} />
                  </button>
                </div>
              )}
            </div>
            <div className="pane-header__actions">
              <span className="thread-search-host" ref={setMainSearchHost} />
              <button
                className="icon-button"
                type="button"
                aria-label="Open study map"
                title="Open study map"
                onClick={() => setStudyToolsOpen("map")}
              >
                <MapIcon size={16} />
              </button>
              {runtime.mode === "hosted" && (
                <button
                  className="share-chat-button"
                  type="button"
                  aria-label="Create a public read-only snapshot"
                  title="Create a public read-only snapshot"
                  disabled={shareCreating}
                  onClick={() => void shareActiveChat()}
                >
                  {shareCreating ? <LoaderCircle className="spin" size={14} /> : <Share2 size={14} />}
                  <span>{shareCreating ? "Sharing…" : "Share"}</span>
                </button>
              )}
              {renderBranchMenuControl("main")}
              <button
                className="icon-button"
                type="button"
                aria-label="Chat options"
                aria-haspopup="true"
                aria-expanded={chatMenuOpen}
                onClick={() => {
                  setChatMenuOpen((open) => !open);
                  setBranchMenuOpen(null);
                  setRenamingNodeId(null);
                }}
              >
                <MoreHorizontal size={17} />
              </button>
              {chatMenuOpen && (
                <div className="chat-menu" aria-label="Chat options">
                  <button type="button" onClick={() => openRenameNode(rootNode.id)}>
                    <Pencil size={15} /> Rename chat
                  </button>
                  <button type="button" onClick={toggleChatPin}>
                    <Pin size={15} /> {activeChat.pinned ? "Unpin from top" : "Pin to top"}
                  </button>
                  <label className="chat-menu__move">
                    <FolderInput size={15} />
                    <span>Move to</span>
                    <select
                      aria-label="Move chat to category"
                      value={activeChat.categoryId ?? ""}
                      onChange={(event) => moveActiveChat(event.target.value)}
                    >
                      <option value="">Uncategorized</option>
                      {workspace.categories.map((category) => (
                        <option value={category.id} key={category.id}>
                          {category.name}
                        </option>
                      ))}
                    </select>
                  </label>
                  <button type="button" onClick={exportActiveChat}>
                    <Download size={15} /> Export chat as JSON
                  </button>
                  {onSaveToDevice && activeChat.source?.status !== "importing" && (
                    <button type="button" onClick={() => { setChatMenuOpen(false); onSaveToDevice(activeChat); }}>
                      <Download size={15} /> Save to device
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => {
                      setChatMenuOpen(false);
                      setStudyExportOpen(true);
                    }}
                  >
                    <FileInput size={15} /> Export readable study
                  </button>
                  <div className="chat-menu__divider" />
                  <button className="chat-menu__danger" type="button" onClick={deleteActiveChat}>
                    <Trash2 size={15} /> Delete chat
                  </button>
                </div>
              )}
            </div>
          </header>
          <ThreadView
            chat={activeChat}
            node={leftPaneNode}
            searchButtonHost={mainSearchHost}
            onOpenOriginalPdf={onOpenOriginalPdf}
            pdfImportProgress={
              leftPaneIsRoot && activeChat.source?.kind === "pdf"
                ? pdfImportProgressByJob[activeChat.source.jobId]
                : undefined
            }
            initialPdfPage={leftPaneIsRoot ? readPdfPageAnchor() ?? undefined : undefined}
            onPdfPageChange={leftPaneIsRoot ? replacePdfPageAnchor : undefined}
            provider={chatProviderKind}
            modelOptions={providerModels}
            onSelect={handlePassageSelection}
            onAnnotationContextMenu={openAnnotationContextMenu}
            onOpenElaboration={(id) => {
              historyAction.current = "push";
              setActiveNodeId(id);
              setDraft(null);
              setFocusMaximized(false);
            }}
            onOpenDefinition={(definitionId, rect, getAnchorRect) =>
              setDefinitionPopover({
                chatId: activeChat.id,
                nodeId: leftPaneNode.id,
                definitionId,
                rect,
                getAnchorRect,
              })
            }
            onGenerateVisualization={(visualizationId, hint, engine, contextScope) =>
              void generateVisualization(
                activeChat.id,
                leftPaneNode.id,
                visualizationId,
                hint,
                engine,
                undefined,
                contextScope,
              )
            }
            onFixVisualization={(visualizationId, instruction) =>
              void reviseVisualization(activeChat.id, leftPaneNode.id, visualizationId, instruction)
            }
            onCompileVisualization={(visualizationId, source) =>
              void compileVisualization(activeChat.id, leftPaneNode.id, visualizationId, source)
            }
            onStopVisualization={(visualizationId) =>
              void stopVisualization(activeChat.id, leftPaneNode.id, visualizationId)
            }
            onDeleteVisualization={(visualizationId) =>
              deleteVisualization(activeChat.id, leftPaneNode.id, visualizationId)
            }
            onGenerateInlineElaboration={(elaborationId, hint) =>
              generateInlineElaboration(
                activeChat.id,
                leftPaneNode.id,
                elaborationId,
                hint,
              )
            }
            onStopInlineElaboration={(elaborationId) =>
              void stopInlineElaboration(activeChat.id, leftPaneNode.id, elaborationId)
            }
            onDeleteInlineElaboration={(elaborationId) =>
              deleteInlineElaboration(activeChat.id, leftPaneNode.id, elaborationId)
            }
            onElaborateFurther={(elaborationId) =>
              elaborateFurtherFromInline(activeChat.id, leftPaneNode.id, elaborationId)
            }
            onSend={(message) => sendToThread(leftPaneNode.id, message)}
            onStop={(assistantId) => stopResponse(leftPaneNode.id, assistantId)}
            onEditMessage={(revisionGroupId, content) =>
              editUserMessage(leftPaneNode.id, revisionGroupId, content)
            }
            onEditSource={(messageId) => openSourceEditor(leftPaneNode.id, messageId)}
            onEditAssistant={(messageId) =>
              openAssistantEditor(leftPaneNode.id, messageId)
            }
            onRevertSourceEdit={(messageId) =>
              revertSourceEdit(leftPaneNode.id, messageId)
            }
            onRegenerateResponse={(assistantId, modelOverride, reasoningOverride) =>
              regenerateAssistantMessage(
                leftPaneNode.id,
                assistantId,
                modelOverride,
                reasoningOverride,
              )
            }
            onSwitchMessageRevision={(revisionGroupId, variantId) =>
              switchMessageRevision(leftPaneNode.id, revisionGroupId, variantId)
            }
            onSwitchResponseRevision={(responseGroupId, responseId) =>
              switchResponseRevision(leftPaneNode.id, responseGroupId, responseId)
            }
            onSwitchAssistantEdit={(assistantMessageId, variantId) =>
              switchAssistantEdit(leftPaneNode.id, assistantMessageId, variantId)
            }
            model={workspace.settings.model}
            onModelChange={selectModel}
            reasoningEffort={workspace.settings.reasoningEffort}
            onReasoningEffortChange={selectReasoningEffort}
            sendShortcut={workspace.settings.sendShortcut}
            draftNamespace={recoveryOwnerKey}
            composerInsertion={
              composerInsertion?.nodeId === leftPaneNode.id ? composerInsertion : undefined
            }
            onComposerInsertionApplied={applyComposerInsertion}
            scrollRequest={
              threadScrollRequest?.nodeId === leftPaneNode.id
                ? threadScrollRequest
                : undefined
            }
            onScrollRequestHandled={(id) =>
              setThreadScrollRequest((current) =>
                current?.id === id ? null : current,
              )
            }
          />
        </main>
      )}

      {activeChat && draft && (
        <aside className="focus-drawer">
          {drawerResizeHandle}
          <header className="focus-header">
            <button
              className="menu-button focus-menu-button"
              type="button"
              aria-label="Open studies"
              onClick={openSidebar}
            >
              <Menu size={19} />
            </button>
            <div className="focus-header__title">
              <span className="focus-kicker"><CornerUpRight size={13} /> New elaboration</span>
              <h2>Open a focused thread</h2>
            </div>
            <div className="focus-header__actions">
              <button className="icon-button" type="button" aria-label="Close elaboration" onClick={closeElaborationDraft}>
                <X size={17} />
              </button>
            </div>
          </header>
          <nav className="breadcrumbs" aria-label="Thread path">
            {draftPath.map((node, index) => (
              <span key={node.id}>
                {index > 0 && <ChevronRight size={12} />}
                <button type="button" onClick={() => {
                  historyAction.current = "push";
                  draftReturnView.current = null;
                  setActiveNodeId(node.id);
                  setDraft(null);
                  setFocusMaximized(false);
                }}>
                  {index === 0 ? "Main" : <InlineMath source={node.title} />}
                </button>
              </span>
            ))}
            <span><ChevronRight size={12} /><strong>New</strong></span>
          </nav>
          <div className="draft-body">
            <div className="quoted-passage">
              <span>Selected passage</span>
              <blockquote><MathBlock source={draft.quote} /></blockquote>
            </div>
            <div className="draft-prompt">
              <h3>What should Locus unpack?</h3>
              <p>Your request and the exact selection are sent with the complete path above.</p>
              <Composer
                compact
                initialValue=""
                placeholder="e.g. Show every algebraic step between these two lines…"
                submitLabel="Start elaboration"
                onSend={beginElaboration}
                provider={chatProviderKind}
                modelOptions={providerModels}
                model={workspace.settings.model}
                onModelChange={selectModel}
                reasoningEffort={workspace.settings.reasoningEffort}
                onReasoningEffortChange={selectReasoningEffort}
                sendShortcut={workspace.settings.sendShortcut}
                draftKey={`${recoveryOwnerKey}:${activeChat.id}:new-branch:${draft.sourceNodeId}:${draft.sourceMessageId}:${draft.blockIndex}`}
              />
              <div className="prompt-suggestions">
                <button type="button" onClick={() => beginElaboration("Show every missing algebraic step in this passage.")}>Missing algebra</button>
                <button type="button" onClick={() => beginElaboration("Give me an intuitive geometric explanation of this passage.")}>Geometric intuition</button>
                <button type="button" onClick={() => beginElaboration("Work through a small concrete example of this.")}>Concrete example</button>
              </div>
            </div>
          </div>
        </aside>
      )}

      {activeChat && sideNode && !draft && (
        <aside className="focus-drawer">
          {drawerResizeHandle}
          <header className="focus-header">
            <button
              className="menu-button focus-menu-button"
              type="button"
              aria-label="Open studies"
              onClick={openSidebar}
            >
              <Menu size={19} />
            </button>
            <div className="focus-header__title">
              <span className="focus-kicker"><GitBranch size={13} /> Focus · depth {activePath.length - 1}</span>
              {renamingNodeId === sideNode.id ? (
                <form
                  className="inline-title-editor"
                  onSubmit={(event) => {
                    event.preventDefault();
                    saveNodeName();
                  }}
                >
                  <input
                    autoFocus
                    aria-label="Rename branch"
                    value={renameDraft}
                    onChange={(event) => setRenameDraft(event.target.value)}
                    onKeyDown={(event) => {
                      if (event.key === "Escape") {
                        event.stopPropagation();
                        setRenamingNodeId(null);
                      }
                    }}
                  />
                  <button type="submit" disabled={!renameDraft.trim()}>Save</button>
                </form>
              ) : (
                <div className="inline-title-row">
                  <h2><InlineMath source={sideNode.title} /></h2>
                  <button
                    className="inline-rename-button"
                    type="button"
                    aria-label="Rename branch"
                    onClick={() => openRenameNode(sideNode.id)}
                  >
                    <Pencil size={11} />
                  </button>
                </div>
              )}
            </div>
            <div className="focus-header__actions">
              <span className="thread-search-host" ref={setBranchSearchHost} />
              <button
                className="icon-button"
                type="button"
                aria-label="Open study map"
                title="Open study map"
                onClick={() => setStudyToolsOpen("map")}
              >
                <MapIcon size={16} />
              </button>
              {runtime.mode === "hosted" && (
                <button
                  className="share-chat-button focus-share-button"
                  type="button"
                  aria-label="Create a public read-only snapshot"
                  title="Create a public read-only snapshot"
                  disabled={shareCreating}
                  onClick={() => void shareActiveChat()}
                >
                  {shareCreating ? <LoaderCircle className="spin" size={14} /> : <Share2 size={14} />}
                  <span>{shareCreating ? "Sharing…" : "Share"}</span>
                </button>
              )}
              {renderBranchMenuControl("focus")}
              <button
                className="icon-button danger"
                type="button"
                title="Delete this branch"
                aria-label="Delete this branch"
                onClick={() => deleteBranchSubtree(sideNode.id)}
              >
                <Trash2 size={16} />
              </button>
              <button
                className="icon-button focus-maximize-button"
                type="button"
                title={focusMaximized ? "Restore split view" : "Maximize focused thread"}
                aria-label={focusMaximized ? "Restore split view" : "Maximize focused thread"}
                onClick={() => {
                  historyAction.current = "push";
                  setFocusMaximized((maximized) => !maximized);
                }}
              >
                {focusMaximized ? <Minimize2 size={16} /> : <Maximize2 size={16} />}
              </button>
              <button
                className="icon-button"
                type="button"
                aria-label="Close focused thread"
                onClick={closeFocusedThread}
              >
                <X size={17} />
              </button>
            </div>
          </header>
          <nav className="breadcrumbs" aria-label="Thread path">
            {activePath.map((node, index) => (
              <span key={node.id}>
                {index > 0 && <ChevronRight size={12} />}
                {node.id === sideNode.id ? (
                  <strong><InlineMath source={node.title} /></strong>
                ) : (
                  <button type="button" onClick={() => {
                    historyAction.current = "push";
                    setActiveNodeId(node.id);
                    setFocusMaximized(false);
                  }}>
                    {index === 0 ? "Main" : <InlineMath source={node.title} />}
                  </button>
                )}
              </span>
            ))}
          </nav>
          {sideNode.anchor && (
            <div className="focus-quote">
              <span>Elaborating on</span>
              <MathBlock source={sideNode.anchor.quote} />
            </div>
          )}
          <ThreadView
            chat={activeChat}
            node={sideNode}
            searchButtonHost={branchSearchHost}
            side
            provider={chatProviderKind}
            modelOptions={providerModels}
            onSelect={handlePassageSelection}
            onAnnotationContextMenu={openAnnotationContextMenu}
            onOpenElaboration={(id) => {
              historyAction.current = "push";
              setActiveNodeId(id);
              setFocusMaximized(false);
            }}
            onOpenDefinition={(definitionId, rect, getAnchorRect) =>
              setDefinitionPopover({
                chatId: activeChat.id,
                nodeId: sideNode.id,
                definitionId,
                rect,
                getAnchorRect,
              })
            }
            onGenerateVisualization={(visualizationId, hint, engine, contextScope) =>
              void generateVisualization(
                activeChat.id,
                sideNode.id,
                visualizationId,
                hint,
                engine,
                undefined,
                contextScope,
              )
            }
            onFixVisualization={(visualizationId, instruction) =>
              void reviseVisualization(activeChat.id, sideNode.id, visualizationId, instruction)
            }
            onCompileVisualization={(visualizationId, source) =>
              void compileVisualization(activeChat.id, sideNode.id, visualizationId, source)
            }
            onStopVisualization={(visualizationId) =>
              void stopVisualization(activeChat.id, sideNode.id, visualizationId)
            }
            onDeleteVisualization={(visualizationId) =>
              deleteVisualization(activeChat.id, sideNode.id, visualizationId)
            }
            onGenerateInlineElaboration={(elaborationId, hint) =>
              generateInlineElaboration(
                activeChat.id,
                sideNode.id,
                elaborationId,
                hint,
              )
            }
            onStopInlineElaboration={(elaborationId) =>
              void stopInlineElaboration(activeChat.id, sideNode.id, elaborationId)
            }
            onDeleteInlineElaboration={(elaborationId) =>
              deleteInlineElaboration(activeChat.id, sideNode.id, elaborationId)
            }
            onElaborateFurther={(elaborationId) =>
              elaborateFurtherFromInline(activeChat.id, sideNode.id, elaborationId)
            }
            onSend={(message) => sendToThread(sideNode.id, message)}
            onStop={(assistantId) => stopResponse(sideNode.id, assistantId)}
            onEditMessage={(revisionGroupId, content) =>
              editUserMessage(sideNode.id, revisionGroupId, content)
            }
            onEditSource={(messageId) => openSourceEditor(sideNode.id, messageId)}
            onEditAssistant={(messageId) =>
              openAssistantEditor(sideNode.id, messageId)
            }
            onRevertSourceEdit={(messageId) =>
              revertSourceEdit(sideNode.id, messageId)
            }
            onRegenerateResponse={(assistantId, modelOverride, reasoningOverride) =>
              regenerateAssistantMessage(
                sideNode.id,
                assistantId,
                modelOverride,
                reasoningOverride,
              )
            }
            onSwitchMessageRevision={(revisionGroupId, variantId) =>
              switchMessageRevision(sideNode.id, revisionGroupId, variantId)
            }
            onSwitchResponseRevision={(responseGroupId, responseId) =>
              switchResponseRevision(sideNode.id, responseGroupId, responseId)
            }
            onSwitchAssistantEdit={(assistantMessageId, variantId) =>
              switchAssistantEdit(sideNode.id, assistantMessageId, variantId)
            }
            model={workspace.settings.model}
            onModelChange={selectModel}
            reasoningEffort={workspace.settings.reasoningEffort}
            onReasoningEffortChange={selectReasoningEffort}
            sendShortcut={workspace.settings.sendShortcut}
            draftNamespace={recoveryOwnerKey}
            composerInsertion={
              composerInsertion?.nodeId === sideNode.id ? composerInsertion : undefined
            }
            onComposerInsertionApplied={applyComposerInsertion}
            scrollRequest={
              threadScrollRequest?.nodeId === sideNode.id
                ? threadScrollRequest
                : undefined
            }
            onScrollRequestHandled={(id) =>
              setThreadScrollRequest((current) =>
                current?.id === id ? null : current,
              )
            }
          />
        </aside>
      )}

      {studyToolsOpen && (
        <StudyToolsPanel
          key={studyToolsOpen}
          chat={activeChat}
          jobs={allWorkspaceJobs}
          integrity={activeAnnotationIntegrity}
          initialTab={studyToolsOpen}
          onClose={() => setStudyToolsOpen(null)}
          onNavigate={navigateToStudyLocation}
          onRepair={repairAnnotationManually}
          onAutoRepair={autoRepairAnnotations}
          onStopJob={stopWorkspaceJob}
          onRetryJob={retryWorkspaceJob}
        />
      )}

      {settingsOpen && (
        <div
          className="settings-modal-backdrop"
          role="presentation"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget) setSettingsOpen(false);
          }}
        >
          <section
            className="settings-modal settings-modal--workspace"
            role="dialog"
            aria-modal="true"
            aria-labelledby="workspace-settings-title"
          >
            <header>
              <div>
                <span>Workspace</span>
                <h2 id="workspace-settings-title">Settings</h2>
              </div>
              <button
                className="icon-button"
                type="button"
                aria-label="Close settings"
                onClick={() => setSettingsOpen(false)}
              >
                <X size={17} />
              </button>
            </header>

            <div className="settings-view">
              {runtime.mode === "hosted" && runtime.user && (
                <section className="settings-view__section">
                  <header>
                    <h3>Account</h3>
                    <p>Your chats, settings, usage, and provider keys are private to this account.</p>
                  </header>
                  <div className="settings-view__actions">
                    <button
                      className="custom-instructions-button account-summary"
                      type="button"
                      aria-label={`Open account settings for ${runtime.user.name}`}
                      onClick={() => {
                        setSettingsOpen(false);
                        setAccountSettingsOpen(true);
                      }}
                    >
                      <UserRound size={15} />
                      <span>
                        <strong>{runtime.user.name}</strong>
                        <small>{runtime.user.email}</small>
                        <em className="account-summary__hint">
                          Change name, email, or password
                        </em>
                      </span>
                      <div className="account-summary__action">
                        <span>Manage</span>
                        <ChevronRight size={13} />
                      </div>
                    </button>
                    <button
                      className="custom-instructions-button"
                      type="button"
                      onClick={() => {
                        setSettingsOpen(false);
                        setUsageOpen(true);
                      }}
                    >
                      <ChartNoAxesCombined size={15} />
                      <span>
                        <small>Model usage</small>
                        <strong>Spending and tokens</strong>
                      </span>
                      <ChevronRight size={13} />
                    </button>
                    <button
                      className="custom-instructions-button"
                      type="button"
                      onClick={() => {
                        setSettingsOpen(false);
                        void onSignOut();
                      }}
                    >
                      <LogOut size={15} />
                      <span>
                        <small>Account session</small>
                        <strong>Sign out</strong>
                      </span>
                      <ChevronRight size={13} />
                    </button>
                    {isAdministrator && (
                      <button
                        className="custom-instructions-button"
                        type="button"
                        onClick={() => {
                          setSettingsOpen(false);
                          setAdminAccountsOpen(true);
                        }}
                      >
                        <ShieldCheck size={15} />
                        <span>
                          <small>Administration</small>
                          <strong>Manage access and accounts</strong>
                        </span>
                        <ChevronRight size={13} />
                      </button>
                    )}
                    <button
                      className="custom-instructions-button"
                      type="button"
                      onClick={() => {
                        setSettingsOpen(false);
                        setSharedChatsOpen(true);
                      }}
                    >
                      <Link2 size={15} />
                      <span>
                        <small>Public snapshots</small>
                        <strong>Manage shared chats</strong>
                      </span>
                      <ChevronRight size={13} />
                    </button>
                  </div>
                </section>
              )}
              <section className="settings-view__section">
                <header>
                  <h3>Generation</h3>
                  <p>Providers and feature-specific models are managed in the dedicated Providers view.</p>
                </header>
                <div className="settings-view__grid">
                  <label className="model-select">
                    <Hash size={15} />
                    <span>
                      <small>Output-token limit · 0 = model maximum</small>
                      <input
                        type="number"
                        min={0}
                        step={1_000}
                        inputMode="numeric"
                        aria-label="Maximum output tokens"
                        title="Includes reasoning and visible output tokens; 0 removes Locus's limit"
                        value={workspace.settings.maxOutputTokens}
                        onChange={(event) => {
                          const maxOutputTokens = event.currentTarget.valueAsNumber;
                          if (
                            !Number.isSafeInteger(maxOutputTokens) ||
                            maxOutputTokens < 0
                          ) {
                            return;
                          }
                          setWorkspace((current) => ({
                            ...current,
                            settings: { ...current.settings, maxOutputTokens },
                          }));
                        }}
                      />
                    </span>
                  </label>
                </div>
              </section>

              <section className="settings-view__section">
                <header>
                  <h3>Behavior and connection</h3>
                </header>
                <div className="settings-view__actions">
                  <button
                    className="custom-instructions-button"
                    type="button"
                    onClick={() => {
                      setSettingsOpen(false);
                      setProvidersOpen(true);
                    }}
                  >
                    <ServerCog size={15} />
                    <span>
                      <small>Model access</small>
                      <strong>Providers and feature routing</strong>
                    </span>
                    <ChevronRight size={13} />
                  </button>
                  <button
                    className="custom-instructions-button"
                    type="button"
                    onClick={() => {
                      setSettingsOpen(false);
                      setCustomInstructionsDraft(workspace.settings.customInstructions);
                      setCustomInstructionsOpen(true);
                    }}
                  >
                    <SlidersHorizontal size={15} />
                    <span>
                      <small>Custom instructions</small>
                      <strong>
                        {workspace.settings.customInstructions.trim()
                          ? `${workspace.settings.customInstructions.trim().length} characters`
                          : "Not set"}
                      </strong>
                    </span>
                    <ChevronRight size={13} />
                  </button>
                  <button
                    className="custom-instructions-button"
                    type="button"
                    onClick={() => {
                      setSettingsOpen(false);
                      setPromptProfilesOpen(true);
                    }}
                  >
                    <Sparkles size={15} />
                    <span>
                      <small>Reusable behavior</small>
                      <strong>
                        {workspace.settings.promptProfiles.length
                          ? `${workspace.settings.promptProfiles.length} prompt profile${
                              workspace.settings.promptProfiles.length === 1 ? "" : "s"
                            }`
                          : "Prompt profiles"}
                      </strong>
                    </span>
                    <ChevronRight size={13} />
                  </button>
                  <label className="settings-select-control">
                    <CornerDownLeft size={15} />
                    <span>
                      <small>Send messages with</small>
                      <select
                        aria-label="Keyboard shortcut for sending messages"
                        value={workspace.settings.sendShortcut}
                        onChange={(event) =>
                          setWorkspace((current) => ({
                            ...current,
                            settings: {
                              ...current.settings,
                              sendShortcut:
                                event.target.value === "mod-enter"
                                  ? "mod-enter"
                                  : "enter",
                            },
                          }))
                        }
                      >
                        <option value="enter">Enter</option>
                        <option value="mod-enter">⌘/Ctrl + Enter</option>
                      </select>
                    </span>
                  </label>
                </div>
                <div className="mobile-selection-settings">
                  <header>
                    <strong>Mobile selection sheet</strong>
                    <span>Choose the three actions shown first after highlighting text.</span>
                  </header>
                  <div>
                    {workspace.settings.mobileSelectionActions.map((action, index) => (
                      <label key={index}>
                        <span>{index + 1}</span>
                        <select
                          aria-label={`Mobile selection action ${index + 1}`}
                          value={action}
                          onChange={(event) =>
                            setMobileSelectionAction(
                              index,
                              event.target.value as WorkspaceState["settings"]["mobileSelectionActions"][number],
                            )
                          }
                        >
                          {SELECTION_ACTION_OPTIONS.map((option) => (
                            <option value={option.id} key={option.id}>
                              {option.label}
                            </option>
                          ))}
                        </select>
                      </label>
                    ))}
                  </div>
                </div>
              </section>

              <section className="settings-view__section">
                <header>
                  <h3>Appearance</h3>
                </header>
                <button
                  className="theme-toggle-button"
                  type="button"
                  aria-label={
                    workspace.settings.theme === "dark"
                      ? "Use light mode"
                      : "Use dark mode"
                  }
                  aria-pressed={workspace.settings.theme === "dark"}
                  onClick={toggleTheme}
                >
                  {workspace.settings.theme === "dark" ? (
                    <Sun size={15} />
                  ) : (
                    <Moon size={15} />
                  )}
                  <span>
                    <small>Color theme</small>
                    <strong>
                      {workspace.settings.theme === "dark" ? "Dark mode" : "Light mode"}
                    </strong>
                  </span>
                  <i className="theme-switch" aria-hidden="true"><span /></i>
                </button>
                <label className="text-size-control">
                  <SlidersHorizontal size={15} />
                  <span>
                    <small>Chat text size</small>
                    <strong>{workspace.settings.textScale}%</strong>
                  </span>
                  <input
                    type="range"
                    min={80}
                    max={140}
                    step={5}
                    value={workspace.settings.textScale}
                    aria-label="Chat text size"
                    onChange={(event) => {
                      const textScale = Number(event.target.value);
                      setWorkspace((current) => ({
                        ...current,
                        settings: { ...current.settings, textScale },
                      }));
                    }}
                  />
                </label>
              </section>

              <section className="settings-view__section">
                <header>
                  <h3>Data</h3>
                  <p>Transfer chats without changing the local originals.</p>
                </header>
                <div className="settings-view__data-actions">
                  <button
                    type="button"
                    disabled={!workspace.chats.length && !workspace.categories.length}
                    onClick={exportAllChats}
                  >
                    <Download size={15} />
                    <span>
                      <strong>Export all</strong>
                      <small>Download the full library as JSON</small>
                    </span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setSettingsOpen(false);
                      setJsonImportOpen(true);
                    }}
                  >
                    <Upload size={15} />
                    <span>
                      <strong>Import JSON</strong>
                      <small>Add a Locus export to this workspace</small>
                    </span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setSettingsOpen(false);
                      refreshRecoveryRecords();
                      setRecoveryCenterOpen(true);
                    }}
                  >
                    <Archive size={15} />
                    <span>
                      <strong>Recovery history</strong>
                      <small>Browser journal, retries, and saved snapshots</small>
                    </span>
                  </button>
                  <button
                    type="button"
                    disabled={!activeChat}
                    onClick={() => {
                      setSettingsOpen(false);
                      setStudyExportOpen(true);
                    }}
                  >
                    <FileInput size={15} />
                    <span>
                      <strong>Export current study</strong>
                      <small>Portable HTML or print-ready PDF</small>
                    </span>
                  </button>
                </div>
              </section>
            </div>

            <footer className="settings-view__footer">
              <div className={`save-status save-status--${saveState}`}>
                <i />
                {saveState === "saved"
                  ? runtime.mode === "hosted" ? "Saved securely" : "Saved locally"
                  : saveState === "saving"
                    ? "Saving…"
                    : "Save failed"}
              </div>
              <button
                className="primary-button"
                type="button"
                onClick={() => setSettingsOpen(false)}
              >
                Done
              </button>
            </footer>
          </section>
        </div>
      )}

      {promptProfilesOpen && (
        <PromptProfilesModal
          settings={workspace.settings}
          providers={providerConnections}
          onChange={(settings) =>
            setWorkspace((current) => ({ ...current, settings }))
          }
          onBack={() => {
            setPromptProfilesOpen(false);
            setSettingsOpen(true);
          }}
          onClose={() => setPromptProfilesOpen(false)}
        />
      )}

      {recoveryCenterOpen && (
        <RecoveryCenterModal
          records={recoveryRecords}
          onBack={() => {
            setRecoveryCenterOpen(false);
            setSettingsOpen(true);
          }}
          onClose={() => setRecoveryCenterOpen(false)}
          onCreate={createManualRecoverySnapshot}
          onRestore={restoreRecoveryRecord}
          onDownload={(record) => downloadWorkspaceRecovery(record.workspace)}
          onDelete={(record) => {
            if (!window.confirm("Delete this browser-side recovery snapshot?")) return;
            void deleteRecoverySnapshot(record.id)
              .then(() => listRecoverySnapshots(recoveryOwnerKey))
              .then(setRecoveryRecords)
              .catch(() => undefined);
          }}
        />
      )}

      {studyExportOpen && activeChat && (
        <StudyExportModal
          chat={activeChat}
          onBack={() => {
            setStudyExportOpen(false);
            setSettingsOpen(true);
          }}
          onClose={() => setStudyExportOpen(false)}
        />
      )}

      {adminAccountsOpen && isAdministrator && runtime.user && (
        <AdminAccountsModal
          currentUserId={runtime.user.id}
          onBack={() => {
            setAdminAccountsOpen(false);
            setSettingsOpen(true);
          }}
          onClose={() => setAdminAccountsOpen(false)}
        />
      )}

      {accountSettingsOpen && runtime.mode === "hosted" && runtime.user && (
        <AccountSettingsModal
          user={runtime.user}
          onRefresh={onRefreshRuntime}
          onBack={() => {
            setAccountSettingsOpen(false);
            setSettingsOpen(true);
          }}
          onClose={() => setAccountSettingsOpen(false)}
        />
      )}

      {usageOpen && runtime.mode === "hosted" && runtime.user && (
        <UsageSettingsModal
          onBack={() => {
            setUsageOpen(false);
            setSettingsOpen(true);
          }}
          onClose={() => setUsageOpen(false)}
        />
      )}

      {sharedChatsOpen && runtime.mode === "hosted" && (
        <SharedChatsModal
          onBack={() => {
            setSharedChatsOpen(false);
            setSettingsOpen(true);
          }}
          onClose={() => setSharedChatsOpen(false)}
        />
      )}

      {shareResult && runtime.mode === "hosted" && (
        <ShareCreatedModal share={shareResult} onClose={() => setShareResult(null)} />
      )}

      {shareError && (
        <div className="share-error-toast" role="alert">
          <span>{shareError}</span>
          <button type="button" aria-label="Dismiss share error" onClick={() => setShareError("")}>
            <X size={13} />
          </button>
        </div>
      )}

      {jobCompletionNotice && (
        <div
          className={`job-completion-toast job-completion-toast--${jobCompletionNotice.status}`}
          role="status"
        >
          <Activity size={15} />
          <span>
            <strong>
              {jobCompletionNotice.status === "completed"
                ? "Job completed"
                : jobCompletionNotice.status === "stopped"
                  ? "Job stopped"
                  : "Job failed"}
            </strong>
            <small>{jobCompletionNotice.title}</small>
          </span>
          <button
            type="button"
            onClick={() => {
              setJobCompletionNotice(null);
              setStudyToolsOpen("jobs");
            }}
          >
            View
          </button>
          <button
            type="button"
            aria-label="Dismiss job notification"
            onClick={() => setJobCompletionNotice(null)}
          >
            <X size={13} />
          </button>
        </div>
      )}

      {recoveryFound && (
        <RecoveryFoundModal
          record={recoveryFound}
          onRestore={() => restoreRecoveryRecord(recoveryFound)}
          onDownload={() => downloadWorkspaceRecovery(recoveryFound.workspace)}
          onDiscard={discardRecoveryDraft}
        />
      )}

      {workspaceConflict && (
        <WorkspaceConflictModal
          localChat={workspaceConflict.localChat}
          serverChat={
            workspaceConflict.remoteState.chats.find(
              (chat) => chat.id === workspaceConflict.chatId,
            ) ?? null
          }
          onKeepLocal={() => resolveWorkspaceConflict("local")}
          onUseServer={() => resolveWorkspaceConflict("remote")}
          onKeepBoth={() => resolveWorkspaceConflict("both")}
          onDownload={() => downloadWorkspaceRecovery(workspaceRef.current)}
        />
      )}

      {saveFailure && (
        <SaveFailureModal
          error={saveFailure}
          retrying={saveState === "saving"}
          storageLabel={runtime.mode === "hosted" ? "to your account" : "on disk"}
          onRetry={() => {
            setSaveState("saving");
            setSaveAttempt((attempt) => attempt + 1);
          }}
          onDownload={() => downloadWorkspaceRecovery(workspaceRef.current)}
          onDismiss={() => setSaveFailure(null)}
        />
      )}

      {categoryEditor && (
        <div
          className="settings-modal-backdrop"
          role="presentation"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget) setCategoryEditor(null);
          }}
        >
          <section
            className="settings-modal settings-modal--compact"
            role="dialog"
            aria-modal="true"
            aria-labelledby="category-editor-title"
          >
            <header>
              <div>
                <span>Library</span>
                <h2 id="category-editor-title">
                  {categoryEditor.categoryId ? "Rename category" : "Create category"}
                </h2>
              </div>
              <button
                className="icon-button"
                type="button"
                aria-label="Close category editor"
                onClick={() => setCategoryEditor(null)}
              >
                <X size={17} />
              </button>
            </header>
            <label className="settings-field">
              <span>Category name</span>
              <input
                autoFocus
                value={categoryEditor.name}
                onChange={(event) =>
                  setCategoryEditor((current) =>
                    current ? { ...current, name: event.target.value } : current,
                  )
                }
                onKeyDown={(event) => {
                  if (event.key === "Enter") saveCategory();
                }}
                placeholder="e.g. Linear algebra"
              />
            </label>
            {workspace.categories.some(
              (category) =>
                category.id !== categoryEditor.categoryId &&
                category.name.trim().toLowerCase() ===
                  categoryEditor.name.trim().toLowerCase(),
            ) && <p className="settings-field-error">A category with this name already exists.</p>}
            <footer>
              <button
                className="secondary-button"
                type="button"
                onClick={() => setCategoryEditor(null)}
              >
                Cancel
              </button>
              <button
                className="primary-button"
                type="button"
                disabled={
                  !categoryEditor.name.trim() ||
                  workspace.categories.some(
                    (category) =>
                      category.id !== categoryEditor.categoryId &&
                      category.name.trim().toLowerCase() ===
                        categoryEditor.name.trim().toLowerCase(),
                  )
                }
                onClick={saveCategory}
              >
                {categoryEditor.categoryId ? "Save name" : "Create category"}
              </button>
            </footer>
          </section>
        </div>
      )}

      {jsonImportOpen && (
        <div
          className="settings-modal-backdrop"
          role="presentation"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget) resetJsonImport();
          }}
        >
          <section
            className="settings-modal settings-modal--json-import"
            role="dialog"
            aria-modal="true"
            aria-labelledby="json-import-title"
          >
            <header>
              <button
                className="settings-back-button"
                type="button"
                aria-label="Back to settings"
                title="Back to settings"
                onClick={() => {
                  resetJsonImport();
                  setSettingsOpen(true);
                }}
              >
                <ChevronLeft size={17} />
              </button>
              <div>
                <span>Data transfer</span>
                <h2 id="json-import-title">Import chats from JSON</h2>
              </div>
              <button
                className="icon-button"
                type="button"
                aria-label="Close JSON import"
                onClick={resetJsonImport}
              >
                <X size={17} />
              </button>
            </header>
            <p>
              Choose a Locus export. Imported chats receive new IDs, so importing a file
              never overwrites the chats already here.
            </p>
            <label className="json-file-picker">
              <Upload size={18} />
              <span>
                <strong>{jsonImportFilename || "Choose a JSON file"}</strong>
                <small>Locus exports and workspace data files are supported.</small>
              </span>
              <input
                type="file"
                accept="application/json,.json"
                onChange={(event) => void readJsonImportFile(event.target.files?.[0])}
              />
            </label>
            {jsonImportError && (
              <p className="json-import-error" role="alert">{jsonImportError}</p>
            )}
            {jsonImport && (
              <>
                <div className="json-import-summary">
                  <span>{jsonImport.scopeLabel}</span>
                  <strong>
                    {jsonImport.chats.length} {jsonImport.chats.length === 1 ? "chat" : "chats"}
                    {" · "}
                    {jsonImport.categories.length}{" "}
                    {jsonImport.categories.length === 1 ? "category" : "categories"}
                  </strong>
                </div>
                {jsonImport.chats.length > 0 ? (
                  <label className="settings-field">
                    <span>Import chats into</span>
                    <select
                      value={jsonImportTarget}
                      onChange={(event) => setJsonImportTarget(event.target.value)}
                    >
                      {jsonImport.categories.length > 0 && (
                        <option value="preserve">Keep exported categories</option>
                      )}
                      <option value="uncategorized">Uncategorized</option>
                      {workspace.categories.map((category) => (
                        <option value={category.id} key={category.id}>
                          {category.name}
                        </option>
                      ))}
                      <option value="new">New category…</option>
                    </select>
                  </label>
                ) : (
                  <p className="json-category-only-note">
                    The exported categories will be recreated and merged with matching names.
                  </p>
                )}
                {jsonImportTarget === "new" && jsonImport.chats.length > 0 && (
                  <label className="settings-field">
                    <span>New category name</span>
                    <input
                      autoFocus
                      value={jsonImportNewCategory}
                      onChange={(event) => setJsonImportNewCategory(event.target.value)}
                      placeholder="Category name"
                    />
                  </label>
                )}
              </>
            )}
            <footer>
              <button className="secondary-button" type="button" onClick={resetJsonImport}>
                Cancel
              </button>
              <button
                className="primary-button"
                type="button"
                disabled={
                  !jsonImport ||
                  (jsonImportTarget === "new" && !jsonImportNewCategory.trim())
                }
                onClick={importJsonChats}
              >
                Import
              </button>
            </footer>
          </section>
        </div>
      )}

      {providersOpen && (
        <ProviderManagementView
          mode={runtime.mode}
          connections={providerConnections}
          settings={workspace.settings}
          onConnectionsChange={setProviderConnections}
          updateSettings={(update) =>
            setWorkspace((current) => ({
              ...current,
              settings: update(current.settings),
            }))
          }
          onBack={() => {
            setProvidersOpen(false);
            setSettingsOpen(true);
          }}
          onClose={() => setProvidersOpen(false)}
        />
      )}

      {customInstructionsOpen && (
        <div
          className="settings-modal-backdrop"
          role="presentation"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget) setCustomInstructionsOpen(false);
          }}
        >
          <section
            className="settings-modal"
            role="dialog"
            aria-modal="true"
            aria-labelledby="custom-instructions-title"
          >
            <header>
              <button
                className="settings-back-button"
                type="button"
                aria-label="Back to settings"
                title="Back to settings"
                onClick={() => {
                  setCustomInstructionsOpen(false);
                  setSettingsOpen(true);
                }}
              >
                <ChevronLeft size={17} />
              </button>
              <div>
                <span>Behavior</span>
                <h2 id="custom-instructions-title">Custom instructions</h2>
              </div>
              <button
                className="icon-button"
                type="button"
                aria-label="Close custom instructions"
                onClick={() => setCustomInstructionsOpen(false)}
              >
                <X size={17} />
              </button>
            </header>
            <p>
              These are added to Locus’s built-in tutoring instructions for every model call.
              They do not replace the tutoring prompt.
            </p>
            <textarea
              autoFocus
              rows={13}
              value={customInstructionsDraft}
              onChange={(event) => setCustomInstructionsDraft(event.target.value)}
              onKeyDown={(event) => {
                applyMarkdownShortcut(
                  event,
                  customInstructionsDraft,
                  setCustomInstructionsDraft,
                );
              }}
              placeholder="Paste your ChatGPT custom instructions here…"
              aria-label="Custom instructions"
            />
            <footer>
              <span>{customInstructionsDraft.length.toLocaleString()} / 30,000</span>
              <button
                className="secondary-button"
                type="button"
                onClick={() => setCustomInstructionsOpen(false)}
              >
                Cancel
              </button>
              <button
                className="primary-button"
                type="button"
                disabled={customInstructionsDraft.length > 30_000}
                onClick={() => {
                  setWorkspace((current) => ({
                    ...current,
                    settings: {
                      ...current.settings,
                      customInstructions: customInstructionsDraft,
                    },
                  }));
                  setCustomInstructionsOpen(false);
                }}
              >
                Save instructions
              </button>
            </footer>
          </section>
        </div>
      )}

      {annotationMenu && (
        <div
          className="annotation-context-backdrop"
          onPointerDown={() => setAnnotationMenu(null)}
          onContextMenu={(event) => event.preventDefault()}
        >
          <div
            className="annotation-context-menu"
            role="menu"
            aria-label={`${annotationLabel(annotationMenu.target.kind)} annotation options`}
            style={{
              left: Math.max(
                8,
                Math.min(annotationMenu.left, window.innerWidth - 220),
              ),
              top: Math.max(
                8,
                Math.min(annotationMenu.top, window.innerHeight - 110),
              ),
            }}
            onPointerDown={(event) => event.stopPropagation()}
          >
            <span>{annotationLabel(annotationMenu.target.kind)}</span>
            <button type="button" role="menuitem" onClick={beginAnnotationMove}>
              <CornerUpRight size={14} /> Move annotation
            </button>
          </div>
        </div>
      )}

      {annotationMove && (
        <aside
          className={`annotation-move-prompt ${annotationMove.candidate ? "annotation-move-prompt--confirm" : ""}`}
          role={annotationMove.candidate ? "dialog" : "status"}
          aria-label={`Move ${annotationLabel(annotationMove.target.kind)} annotation`}
        >
          <header>
            <div>
              <strong>Move {annotationLabel(annotationMove.target.kind)}</strong>
              <span>
                {annotationMove.candidate
                  ? "Confirm the new highlighted passage."
                  : "Highlight the new passage in the same message."}
              </span>
            </div>
            <button type="button" aria-label="Cancel annotation move" onClick={cancelAnnotationMove}>
              <X size={14} />
            </button>
          </header>
          {annotationMove.error && <p className="annotation-move-prompt__error">{annotationMove.error}</p>}
          {annotationMove.candidate ? (
            <>
              <div className="annotation-move-prompt__comparison">
                <div>
                  <span>Current</span>
                  <MathBlock source={annotationMove.originalAnchor.quote} />
                </div>
                <CornerUpRight size={15} />
                <div>
                  <span>Move to</span>
                  <MathBlock source={annotationMove.candidate.quote} />
                </div>
              </div>
              <footer>
                <button type="button" onClick={cancelAnnotationMove}>Cancel</button>
                <button className="primary" type="button" onClick={confirmAnnotationMove}>
                  Confirm move
                </button>
              </footer>
            </>
          ) : (
            <footer>
              <button type="button" onClick={cancelAnnotationMove}>Cancel</button>
            </footer>
          )}
        </aside>
      )}

      {selection && !draft && !annotationMove && (
        <SelectionToolbar
          selection={selection}
          mobileActions={workspace.settings.mobileSelectionActions}
          onDismiss={() => setSelection(null)}
          onDefine={defineSelection}
          onVisualize={visualizeSelection}
          onElaborateInline={elaborateInlineSelection}
          onCopy={() =>
            writeTextToClipboard(selection.rawMarkdown ?? selection.quote)
          }
          onQuote={quoteSelectionInThread}
          onRewrite={
            selectionIsRewritable
              ? () => openRewriteForSelection(selection)
              : undefined
          }
          onElaborate={() => {
            if (activeChat && activeNode) {
              draftReturnView.current = {
                chatId: activeChat.id,
                nodeId: activeNode.id,
                maximized: focusMaximized,
              };
            }
            setThreadScrollRequest({
              id: newId(),
              nodeId: selection.sourceNodeId,
              anchor: anchorFromDraft(selection),
            });
            setDraft(selection);
            setSelection(null);
            setFocusMaximized(false);
          }}
        />
      )}

      {sourceRewrite && (
        <SourceRewriteModal
          original={sourceRewrite.original}
          proposed={sourceRewrite.proposed}
          initialMode={sourceRewrite.initialMode}
          wholeDocument={sourceRewrite.wholeDocument}
          targetRole={sourceRewrite.targetRole}
          model={
            workspace.settings.rewriteModels[workspace.settings.rewriteProvider] ||
            DEFAULT_PROVIDER_MODELS[providerKind(workspace.settings.rewriteProvider)]
          }
          generating={sourceRewrite.generating}
          error={sourceRewrite.error}
          reviewCount={sourceRewrite.reviewCount}
          onGenerate={(mode, value) => void prepareSourceRewritePreview(mode, value)}
          onStop={() => void stopSourceRewrite()}
          onApprove={applySourceRewrite}
          onDismiss={() => {
            if (!sourceRewrite.generating) setSourceRewrite(null);
          }}
        />
      )}

      {definitionPopover && displayedDefinition && (
        <DefinitionPopover
          definition={displayedDefinition}
          rect={definitionPopover.rect}
          getAnchorRect={definitionPopover.getAnchorRect}
          onStop={() =>
            void stopDefinition(
              definitionPopover.chatId,
              definitionPopover.nodeId,
              definitionPopover.definitionId,
            )
          }
          onGenerate={(hint) =>
            regenerateDefinition(
              definitionPopover.chatId,
              definitionPopover.nodeId,
              definitionPopover.definitionId,
              hint,
            )
          }
          onRegenerate={(hint) =>
            regenerateDefinition(
              definitionPopover.chatId,
              definitionPopover.nodeId,
              definitionPopover.definitionId,
              hint,
            )
          }
          onDelete={() =>
            deleteDefinition(
              definitionPopover.chatId,
              definitionPopover.nodeId,
              definitionPopover.definitionId,
            )
          }
          onDismiss={() => setDefinitionPopover(null)}
        />
      )}
    </div>
  );
}
