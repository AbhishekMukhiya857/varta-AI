import { useEffect, useRef, useState } from "react";
import {
  Blocks,
  Check,
  CheckCircle2,
  Clock,
  Code2,
  Copy,
  Download,
  Eye,
  FileText,
  FolderOpen,
  Maximize2,
  Minimize2,
  Play,
  RefreshCw,
  RotateCcw,
  Send,
  Terminal,
  Trash2,
  X,
} from "lucide-react";
import type {
  UnityDocsResult,
  UnityDocsScope,
  UnitySceneNode,
  UnitySelectedObjectDetails,
  UnityVec3,
  WorkspaceFileInfo,
} from "../types";
import { UnityDocsSearch } from "./UnityDocsSearch";
import UnityInspector from "./UnityInspector";
import UnitySceneTree from "./UnitySceneTree";

export interface TerminalEntry {
  id: string;
  command: string;
  output: string;
  exitCode: number;
  timestamp: number;
}

export interface UnitySessionReport {
  id: string;
  timestamp: number;
  summary: string;
  logs: string[];
  ok: boolean;
}

export interface UnityBridgeState {
  sessionId: string;
  bridgeToken: string;
  connected: boolean;
  lastPollAt: number | null;
  pendingCount: number;
  sceneName: string;
  selectedObjectId: number;
  selectedObjectDetails: UnitySelectedObjectDetails | null;
  sceneHierarchy: string;
  sceneNodes: UnitySceneNode[];
  reports: UnitySessionReport[];
  loadingSession: boolean;
}

export type PanelTab = "preview" | "files" | "terminal" | "unity";

interface AgentWorkspacePanelProps {
  files: WorkspaceFileInfo[];
  previewEntry: string | null;
  previewNonce: number;
  terminalLogs: TerminalEntry[];
  activeTab: PanelTab;
  onChangeTab: (tab: PanelTab) => void;
  unityState: UnityBridgeState;
  onCreateUnitySession: () => Promise<void>;
  onSendUnityCommand: (
    prompt: string
  ) => Promise<{ summary: string; actionCount: number; planJson?: string }>;
  onSelectUnityObject: (node: UnitySceneNode) => Promise<void>;
  onRefreshUnityScene: () => Promise<void>;
  onToggleUnityActive: (node: UnitySceneNode, nextActive: boolean) => Promise<void>;
  onUpdateUnityTransform: (
    node: UnitySceneNode,
    position: UnityVec3,
    rotation: UnityVec3,
    scale: UnityVec3
  ) => Promise<void>;
  onAddUnityComponent: (node: UnitySceneNode, componentName: string) => Promise<void>;
  onSearchUnityDocs: (query: string, scope: UnityDocsScope) => Promise<UnityDocsResult>;
  onClearUnityLogs: () => Promise<void>;
  onSelectPreviewEntry: (filePath: string) => void;
  onRefreshPreview: () => void;
  onRefreshFiles: () => void;
  onDeleteFile: (filePath: string) => void;
  onResetWorkspace: () => void;
  onRunCommand: (command: string) => Promise<void>;
  onClearTerminalLogs: () => void;
  onCloseMobile?: () => void;
}

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  return `${(bytes / 1024).toFixed(1)} KB`;
}

const UNITY_QUICK_COMMANDS = [
  {
    label: "3D Player + Arena",
    prompt:
      "Create a green ground plane named ArenaFloor (scale 4,1,4), a blue glowing capsule Player with Rigidbody and CharacterController, directional sun light, and write Assets/Scripts/PlayerMover.cs with WASD movement attached to Player.",
  },
  {
    label: "Neon VFX + Lights",
    prompt:
      "Add a cyan Point light named EnergyCoreLight (intensity 3) and a ParticleSystem VFX named PortalSparks at (0,1.5,0) with cyan color, startSpeed 5, rateOverTime 45.",
  },
  {
    label: "Save & Play Scene",
    prompt: "Save the active scene to Assets/Scenes/VartaArena.unity and enter Play mode.",
  },
];

export default function AgentWorkspacePanel({
  files,
  previewEntry,
  previewNonce,
  terminalLogs,
  activeTab,
  onChangeTab,
  unityState,
  onCreateUnitySession,
  onSendUnityCommand,
  onSelectUnityObject,
  onRefreshUnityScene,
  onToggleUnityActive,
  onUpdateUnityTransform,
  onAddUnityComponent,
  onSearchUnityDocs,
  onClearUnityLogs,
  onSelectPreviewEntry,
  onRefreshPreview,
  onRefreshFiles,
  onDeleteFile,
  onResetWorkspace,
  onRunCommand,
  onClearTerminalLogs,
  onCloseMobile,
}: AgentWorkspacePanelProps) {
  const [selectedFile, setSelectedFile] = useState<string | null>(null);
  const [fileContent, setFileContent] = useState<string>("");
  const [loadingFile, setLoadingFile] = useState(false);
  const [copiedFile, setCopiedFile] = useState(false);
  const [cmdInput, setCmdInput] = useState("");
  const [runningCmd, setRunningCmd] = useState(false);
  const [isFullscreen, setIsFullscreen] = useState(false);

  const [unityPrompt, setUnityPrompt] = useState("");
  const unityCmdRef = useRef<HTMLTextAreaElement>(null);
  const [sendingUnity, setSendingUnity] = useState(false);
  const [selectingNodeId, setSelectingNodeId] = useState<number | null>(null);
  const [refreshingScene, setRefreshingScene] = useState(false);
  const [clearingUnityLogs, setClearingUnityLogs] = useState(false);
  const [downloadingScript, setDownloadingScript] = useState(false);
  const [copyingScript, setCopyingScript] = useState(false);
  const [copiedScript, setCopiedScript] = useState(false);
  const [latestPlanJson, setLatestPlanJson] = useState<string | null>(null);
  const [copiedPlanJson, setCopiedPlanJson] = useState(false);
  const [unityNotice, setUnityNotice] = useState<{ ok: boolean; text: string } | null>(null);
  const [copiedField, setCopiedField] = useState<"session" | "token" | null>(null);

  const htmlFiles = files.filter((f) => /\.html?$/i.test(f.path));
  const resolvedPreviewEntry =
    previewEntry && files.some((f) => f.path === previewEntry)
      ? previewEntry
      : htmlFiles[0]?.path ?? null;

  useEffect(() => {
    if (selectedFile && !files.some((f) => f.path === selectedFile)) {
      setSelectedFile(null);
      setFileContent("");
    }
  }, [files, selectedFile]);

  const openFile = async (filePath: string) => {
    setSelectedFile(filePath);
    setLoadingFile(true);
    try {
      const res = await fetch(`/api/workspace/file?path=${encodeURIComponent(filePath)}`);
      const data = (await res.json()) as { content?: string; error?: string };
      if (!res.ok) {
        setFileContent(data.error || "Could not load file.");
      } else {
        setFileContent(data.content ?? "");
      }
    } catch {
      setFileContent("Failed to read file.");
    } finally {
      setLoadingFile(false);
    }
  };

  const handleCopyFile = async () => {
    if (!fileContent) return;
    try {
      await navigator.clipboard.writeText(fileContent);
      setCopiedFile(true);
      window.setTimeout(() => setCopiedFile(false), 1800);
    } catch {
      // Ignore
    }
  };

  const handleCopyCredential = async (field: "session" | "token", value: string) => {
    if (!value) return;
    try {
      await navigator.clipboard.writeText(value);
      setCopiedField(field);
      window.setTimeout(() => setCopiedField(null), 1600);
    } catch {
      // Ignore
    }
  };

  const handleExecSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const cmd = cmdInput.trim();
    if (!cmd || runningCmd) return;
    setRunningCmd(true);
    setCmdInput("");
    try {
      await onRunCommand(cmd);
    } finally {
      setRunningCmd(false);
    }
  };

  const handleUnitySubmit = async (overridePrompt?: string) => {
    const promptToSend = (overridePrompt ?? unityPrompt).trim();
    if (!promptToSend || sendingUnity) return;
    setSendingUnity(true);
    setUnityNotice(null);
    if (!overridePrompt) setUnityPrompt("");

    try {
      const result = await onSendUnityCommand(promptToSend);
      if (result.planJson) {
        setLatestPlanJson(result.planJson);
      }
      setUnityNotice({
        ok: true,
        text: `Queued ${result.actionCount} Unity action(s): ${result.summary}`,
      });
    } catch (err) {
      setUnityNotice({
        ok: false,
        text: err instanceof Error ? err.message : "Failed to send command to Unity.",
      });
    } finally {
      setSendingUnity(false);
    }
  };

  const handleCopyPlanJson = async () => {
    if (!latestPlanJson) return;
    try {
      await navigator.clipboard.writeText(latestPlanJson);
      setCopiedPlanJson(true);
      window.setTimeout(() => setCopiedPlanJson(false), 2000);
    } catch {
      // Ignore clipboard failures
    }
  };

  const handleSelectNode = async (node: UnitySceneNode) => {
    if (!unityState.sessionId) return;
    setSelectingNodeId(node.id);
    setUnityNotice(null);
    try {
      await onSelectUnityObject(node);
      setUnityNotice({
        ok: true,
        text: unityState.connected
          ? `Selecting "${node.name}" in Unity Editor...`
          : `Selected "${node.name}" locally. Start Web Live Link in Unity to focus it in the engine.`,
      });
    } catch (err) {
      setUnityNotice({
        ok: false,
        text: err instanceof Error ? err.message : "Failed to select object in Unity.",
      });
    } finally {
      setSelectingNodeId(null);
    }
  };

  const handleRefreshScene = async () => {
    if (!unityState.sessionId || refreshingScene) return;
    setRefreshingScene(true);
    try {
      await onRefreshUnityScene();
    } catch (err) {
      setUnityNotice({
        ok: false,
        text: err instanceof Error ? err.message : "Failed to request scene sync.",
      });
    } finally {
      setRefreshingScene(false);
    }
  };

  const downloadUrl =
    unityState.sessionId && unityState.bridgeToken
      ? `/api/unity/script?sessionId=${encodeURIComponent(unityState.sessionId)}&token=${encodeURIComponent(unityState.bridgeToken)}`
      : "/api/unity/script";

  const fetchUnityPluginScript = async (): Promise<string> => {
    const res = await fetch(downloadUrl, { credentials: "include" });
    const text = await res.text();
    const trimmed = text.trimStart();
    if (!res.ok || trimmed.startsWith("<") || !trimmed.includes("namespace VartaUnityBridge")) {
      throw new Error(
        "Could not fetch valid C# script (server returned HTML or invalid content)."
      );
    }
    return text;
  };

  const handleDownloadUnityScript = async () => {
    if (downloadingScript) return;
    setDownloadingScript(true);
    setUnityNotice(null);
    try {
      const code = await fetchUnityPluginScript();
      const blob = new Blob([code], { type: "text/plain;charset=utf-8" });
      const blobUrl = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = blobUrl;
      a.download = "VartaUnityAgent.cs";
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      window.setTimeout(() => URL.revokeObjectURL(blobUrl), 1500);
      setUnityNotice({
        ok: true,
        text: "Downloaded valid C# script VartaUnityAgent.cs — place it in Assets/Editor/ in Unity 2022.3.",
      });
    } catch (err) {
      setUnityNotice({
        ok: false,
        text: err instanceof Error ? err.message : "Failed to download VartaUnityAgent.cs.",
      });
    } finally {
      setDownloadingScript(false);
    }
  };

  const handleCopyUnityScript = async () => {
    if (copyingScript) return;
    setCopyingScript(true);
    setUnityNotice(null);
    try {
      const code = await fetchUnityPluginScript();
      await navigator.clipboard.writeText(code);
      setCopiedScript(true);
      window.setTimeout(() => setCopiedScript(false), 2000);
      setUnityNotice({
        ok: true,
        text: "Copied full C# code for VartaUnityAgent.cs to clipboard. Paste it into Assets/Editor/VartaUnityAgent.cs.",
      });
    } catch (err) {
      setUnityNotice({
        ok: false,
        text: err instanceof Error ? err.message : "Failed to copy C# code.",
      });
    } finally {
      setCopyingScript(false);
    }
  };

  return (
    <div
      className={
        isFullscreen
          ? "fixed inset-0 z-50 flex flex-col bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100"
          : "flex flex-col h-full bg-white dark:bg-slate-900 border-l border-slate-200 dark:border-slate-800 text-slate-900 dark:text-slate-100"
      }
    >
      <div className="px-3 py-2.5 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-2">
        <div
          className="inline-flex items-center p-0.5 rounded-lg bg-slate-100 dark:bg-slate-950 border border-slate-200/80 dark:border-slate-800 overflow-x-auto"
          role="tablist"
          aria-label="Workspace views"
        >
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === "preview"}
            onClick={() => onChangeTab("preview")}
            className={`inline-flex items-center gap-1 px-2 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              activeTab === "preview"
                ? "bg-white dark:bg-slate-800 text-slate-900 dark:text-white shadow-xs"
                : "text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white"
            }`}
          >
            <Eye className="w-3.5 h-3.5" />
            <span>Preview</span>
          </button>

          <button
            type="button"
            role="tab"
            aria-selected={activeTab === "files"}
            onClick={() => {
              onChangeTab("files");
              onRefreshFiles();
            }}
            className={`inline-flex items-center gap-1 px-2 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              activeTab === "files"
                ? "bg-white dark:bg-slate-800 text-slate-900 dark:text-white shadow-xs"
                : "text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white"
            }`}
          >
            <Code2 className="w-3.5 h-3.5" />
            <span>Files ({files.length})</span>
          </button>

          <button
            type="button"
            role="tab"
            aria-selected={activeTab === "terminal"}
            onClick={() => onChangeTab("terminal")}
            className={`inline-flex items-center gap-1 px-2 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              activeTab === "terminal"
                ? "bg-white dark:bg-slate-800 text-slate-900 dark:text-white shadow-xs"
                : "text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white"
            }`}
          >
            <Terminal className="w-3.5 h-3.5" />
            <span>Terminal</span>
          </button>

          <button
            type="button"
            role="tab"
            aria-selected={activeTab === "unity"}
            onClick={() => onChangeTab("unity")}
            className={`inline-flex items-center gap-1 px-2 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              activeTab === "unity"
                ? "bg-white dark:bg-slate-800 text-slate-900 dark:text-white shadow-xs"
                : "text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white"
            }`}
          >
            <Blocks className="w-3.5 h-3.5" />
            <span>Unity 2022.3</span>
          </button>
        </div>

        <div className="flex items-center gap-1 shrink-0">
          <button
            type="button"
            onClick={() => setIsFullscreen((v) => !v)}
            title={isFullscreen ? "Exit fullscreen" : "Expand panel"}
            aria-label={isFullscreen ? "Exit fullscreen" : "Expand panel"}
            className="p-1.5 rounded-md text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer"
          >
            {isFullscreen ? (
              <Minimize2 className="w-3.5 h-3.5" />
            ) : (
              <Maximize2 className="w-3.5 h-3.5" />
            )}
          </button>
          {files.length > 0 && activeTab !== "unity" && (
            <button
              type="button"
              onClick={onResetWorkspace}
              title="Clear workspace files"
              aria-label="Clear workspace"
              className="p-1.5 rounded-md text-slate-500 hover:text-red-600 dark:text-slate-400 dark:hover:text-red-400 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer"
            >
              <RotateCcw className="w-3.5 h-3.5" />
            </button>
          )}
          {onCloseMobile && !isFullscreen && (
            <button
              type="button"
              onClick={onCloseMobile}
              aria-label="Close workspace panel"
              className="p-1.5 rounded-md text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          )}
        </div>
      </div>

      {activeTab === "preview" && (
        <div className="flex-1 min-h-0 flex flex-col">
          {resolvedPreviewEntry ? (
            <>
              <div className="px-3.5 py-2 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-2 bg-slate-50 dark:bg-slate-950/60">
                <div className="flex items-center gap-2 min-w-0">
                  <span className="text-xs text-slate-500 dark:text-slate-400 shrink-0">
                    Entry
                  </span>
                  <select
                    value={resolvedPreviewEntry}
                    onChange={(e) => onSelectPreviewEntry(e.target.value)}
                    aria-label="Select preview HTML entry"
                    className="px-2 py-1 text-xs font-mono rounded bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-slate-800 dark:text-slate-200 truncate max-w-[200px]"
                  >
                    {htmlFiles.map((hf) => (
                      <option key={hf.path} value={hf.path}>
                        {hf.path}
                      </option>
                    ))}
                  </select>
                </div>
                <button
                  type="button"
                  onClick={onRefreshPreview}
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded text-xs font-medium text-slate-600 dark:text-slate-300 hover:bg-slate-200/70 dark:hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <RefreshCw className="w-3 h-3" />
                  <span>Reload</span>
                </button>
              </div>
              <iframe
                key={`${resolvedPreviewEntry}-${previewNonce}`}
                title="Agent Workspace Live Preview"
                src={`/workspace-preview/${encodeURI(resolvedPreviewEntry)}?v=${previewNonce}`}
                sandbox="allow-scripts allow-downloads"
                className="flex-1 w-full bg-white border-0"
              />
            </>
          ) : (
            <div className="flex-1 flex flex-col items-center justify-center p-6 text-center space-y-3">
              <div className="p-3 rounded-xl bg-slate-100 dark:bg-slate-800 text-slate-500 dark:text-slate-400">
                <FolderOpen className="w-6 h-6" />
              </div>
              <div className="space-y-1 max-w-xs">
                <p className="text-sm font-medium text-slate-900 dark:text-white">
                  No Live Preview Yet
                </p>
                <p className="text-xs leading-relaxed text-slate-500 dark:text-slate-400">
                  Ask Varta CLI Agent to create a 2D/3D game, 3D clay sculpture studio, skeletal
                  animation, or shader VFX scene—it will build and launch live right here.
                </p>
              </div>
            </div>
          )}
        </div>
      )}

      {activeTab === "files" && (
        <div className="flex-1 min-h-0 flex flex-col">
          {files.length === 0 ? (
            <div className="flex-1 flex flex-col items-center justify-center p-6 text-center space-y-2">
              <FileText className="w-6 h-6 text-slate-400" />
              <p className="text-sm font-medium text-slate-800 dark:text-slate-200">
                Workspace is empty
              </p>
              <p className="text-xs text-slate-500 dark:text-slate-400 max-w-xs">
                Files created by the CLI Agent will appear here so you can inspect or copy any code.
              </p>
            </div>
          ) : (
            <div className="flex-1 min-h-0 flex flex-col">
              <div className="max-h-52 overflow-y-auto border-b border-slate-200 dark:border-slate-800 divide-y divide-slate-100 dark:divide-slate-800/80">
                {files.map((f) => {
                  const active = selectedFile === f.path;
                  return (
                    <div
                      key={f.path}
                      className={`flex items-center justify-between gap-2 px-3.5 py-2 text-xs ${
                        active
                          ? "bg-blue-50 dark:bg-blue-950/40 text-blue-800 dark:text-blue-200"
                          : "hover:bg-slate-50 dark:hover:bg-slate-800/50"
                      }`}
                    >
                      <button
                        type="button"
                        onClick={() => void openFile(f.path)}
                        className="flex-1 min-w-0 text-left flex items-center gap-2 cursor-pointer"
                      >
                        <FileText className="w-3.5 h-3.5 shrink-0 text-slate-400" />
                        <span className="font-mono truncate">{f.path}</span>
                      </button>
                      <div className="flex items-center gap-2 shrink-0">
                        <span className="text-[11px] text-slate-400 tabular-nums">
                          {formatBytes(f.size)}
                        </span>
                        <button
                          type="button"
                          onClick={() => onDeleteFile(f.path)}
                          aria-label={`Delete ${f.path}`}
                          className="p-1 text-slate-400 hover:text-red-600 dark:hover:text-red-400 cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>

              <div className="flex-1 min-h-0 flex flex-col bg-slate-950 text-slate-100">
                {selectedFile ? (
                  <>
                    <div className="px-3.5 py-2 border-b border-slate-800 flex items-center justify-between gap-2 text-xs bg-slate-900">
                      <span className="font-mono text-slate-300 truncate">{selectedFile}</span>
                      <button
                        type="button"
                        onClick={() => void handleCopyFile()}
                        className="inline-flex items-center gap-1 text-slate-300 hover:text-white whitespace-nowrap shrink-0 cursor-pointer"
                      >
                        {copiedFile ? (
                          <Check className="w-3.5 h-3.5 text-emerald-400" />
                        ) : (
                          <Copy className="w-3.5 h-3.5" />
                        )}
                        <span>{copiedFile ? "Copied" : "Copy"}</span>
                      </button>
                    </div>
                    <pre className="flex-1 overflow-auto p-3.5 text-xs leading-relaxed font-mono text-slate-200">
                      {loadingFile ? "Loading file..." : fileContent}
                    </pre>
                  </>
                ) : (
                  <div className="flex-1 flex items-center justify-center p-6 text-xs text-slate-400">
                    Select any file above to inspect its source code.
                  </div>
                )}
              </div>
            </div>
          )}
        </div>
      )}

      {activeTab === "terminal" && (
        <div className="flex-1 min-h-0 flex flex-col bg-slate-950 text-slate-100">
          <div className="px-3.5 py-2 border-b border-slate-800 bg-slate-900 flex items-center justify-between gap-2">
            <span className="text-xs font-medium text-slate-300">Terminal Output</span>
            <button
              type="button"
              disabled={terminalLogs.length === 0}
              onClick={onClearTerminalLogs}
              aria-label="Clear terminal logs"
              className="inline-flex items-center gap-1 px-2 py-1 rounded border border-slate-700 bg-slate-950 hover:bg-slate-800 disabled:opacity-40 text-[11px] font-medium text-slate-300 whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Trash2 className="w-3 h-3" />
              <span>Clear Logs</span>
            </button>
          </div>
          <div className="flex-1 overflow-y-auto p-3.5 space-y-3 font-mono text-xs">
            {terminalLogs.length === 0 ? (
              <p className="text-slate-500">
                Command logs will appear here. Try running &quot;ls&quot;, &quot;node file.js&quot;,
                or &quot;python3 app.py&quot; below.
              </p>
            ) : (
              terminalLogs.map((entry) => (
                <div
                  key={entry.id}
                  className="space-y-1 pb-2.5 border-b border-slate-800/80 last:border-0"
                >
                  <div className="flex items-center justify-between gap-2 text-slate-300">
                    <span className="font-medium truncate">$ {entry.command}</span>
                    <span
                      className={`text-[11px] tabular-nums shrink-0 ${
                        entry.exitCode === 0 ? "text-emerald-400" : "text-red-400"
                      }`}
                    >
                      exit {entry.exitCode}
                    </span>
                  </div>
                  {entry.output && (
                    <pre className="whitespace-pre-wrap break-words text-[11px] leading-relaxed text-slate-400">
                      {entry.output}
                    </pre>
                  )}
                </div>
              ))
            )}
          </div>

          <form
            onSubmit={(e) => void handleExecSubmit(e)}
            className="p-2.5 border-t border-slate-800 bg-slate-900 flex items-center gap-2"
          >
            <input
              type="text"
              value={cmdInput}
              onChange={(e) => setCmdInput(e.target.value)}
              placeholder="Run command (ls, node app.js, python3 main.py)..."
              aria-label="Run workspace command"
              className="flex-1 px-3 py-1.5 rounded-md bg-slate-950 border border-slate-800 text-xs font-mono text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-blue-500"
            />
            <button
              type="submit"
              disabled={!cmdInput.trim() || runningCmd}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md bg-blue-700 hover:bg-blue-800 disabled:opacity-50 text-white text-xs font-medium whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Play className="w-3 h-3" />
              <span>Run</span>
            </button>
          </form>
        </div>
      )}

      {activeTab === "unity" && (
        <div className="flex-1 min-h-0 overflow-y-auto p-3.5 space-y-4">
          <div className="p-3.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950/60 space-y-3">
            <div className="flex items-start justify-between gap-3">
              <div className="space-y-1">
                <h3 className="text-sm font-semibold text-slate-900 dark:text-white font-display">
                  Unity 2022.3 LTS Live Bridge
                </h3>
                <p className="text-xs leading-relaxed text-slate-600 dark:text-slate-400">
                  Control your local Unity 2022.3 Editor autonomously—create objects, C# scripts,
                  URP/Standard materials, lights, particle VFX, prefabs, and trigger Play mode.
                </p>
              </div>
              <div
                className={`inline-flex items-center gap-1.5 text-xs font-medium whitespace-nowrap shrink-0 ${
                  unityState.connected
                    ? "text-emerald-600 dark:text-emerald-400"
                    : "text-slate-500 dark:text-slate-400"
                }`}
              >
                {unityState.connected ? (
                  <CheckCircle2 className="w-3.5 h-3.5" />
                ) : (
                  <Clock className="w-3.5 h-3.5" />
                )}
                <span>{unityState.connected ? "Connected" : "Waiting for Unity"}</span>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                disabled={downloadingScript || !unityState.sessionId}
                onClick={() => void handleDownloadUnityScript()}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-blue-700 hover:bg-blue-800 disabled:opacity-50 text-white text-xs font-medium whitespace-nowrap shrink-0 cursor-pointer transition-colors"
              >
                <Download className="w-3.5 h-3.5" />
                <span>{downloadingScript ? "Downloading..." : "Download VartaUnityAgent.cs"}</span>
              </button>

              <button
                type="button"
                disabled={copyingScript || !unityState.sessionId}
                onClick={() => void handleCopyUnityScript()}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 hover:bg-slate-100 dark:hover:bg-slate-800 text-xs font-medium text-slate-700 dark:text-slate-300 whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-50"
              >
                {copiedScript ? (
                  <Check className="w-3.5 h-3.5 text-emerald-500" />
                ) : (
                  <Copy className="w-3.5 h-3.5" />
                )}
                <span>{copiedScript ? "Copied C#" : copyingScript ? "Copying..." : "Copy C# Code"}</span>
              </button>

              <button
                type="button"
                disabled={unityState.loadingSession}
                onClick={() => void onCreateUnitySession()}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 hover:bg-slate-100 dark:hover:bg-slate-800 text-xs font-medium text-slate-700 dark:text-slate-300 whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-50"
              >
                <RefreshCw className="w-3.5 h-3.5" />
                <span>Rotate Session</span>
              </button>
            </div>

            <ol className="text-xs text-slate-600 dark:text-slate-400 space-y-1 list-decimal list-inside">
              <li>
                Put <span className="font-mono text-slate-900 dark:text-slate-200">VartaUnityAgent.cs</span> inside{" "}
                <span className="font-mono text-slate-900 dark:text-slate-200">Assets/Editor/</span> in Unity 2022.3.
              </li>
              <li>
                Open <span className="font-medium text-slate-900 dark:text-slate-200">Window &rarr; Varta AI Agent</span> in Unity.
              </li>
              <li>
                Click <span className="font-medium text-slate-900 dark:text-slate-200">Start Web Live Link</span> or send prompts right inside Unity.
              </li>
            </ol>
          </div>

          <div className="p-3 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 space-y-2">
            <div className="flex items-center justify-between gap-2 text-xs">
              <span className="text-slate-500 dark:text-slate-400">Session ID</span>
              <div className="flex items-center gap-1.5 min-w-0">
                <code className="font-mono text-slate-800 dark:text-slate-200 truncate">
                  {unityState.sessionId || "Generating..."}
                </code>
                <button
                  type="button"
                  onClick={() => void handleCopyCredential("session", unityState.sessionId)}
                  aria-label="Copy Session ID"
                  className="p-1 text-slate-400 hover:text-slate-700 dark:hover:text-white cursor-pointer shrink-0"
                >
                  {copiedField === "session" ? (
                    <Check className="w-3.5 h-3.5 text-emerald-500" />
                  ) : (
                    <Copy className="w-3.5 h-3.5" />
                  )}
                </button>
              </div>
            </div>

            <div className="flex items-center justify-between gap-2 text-xs">
              <span className="text-slate-500 dark:text-slate-400">Bridge Token</span>
              <div className="flex items-center gap-1.5 min-w-0">
                <code className="font-mono text-slate-800 dark:text-slate-200 truncate">
                  {unityState.bridgeToken
                    ? `${unityState.bridgeToken.slice(0, 6)}••••••${unityState.bridgeToken.slice(-4)}`
                    : "Generating..."}
                </code>
                <button
                  type="button"
                  onClick={() => void handleCopyCredential("token", unityState.bridgeToken)}
                  aria-label="Copy Bridge Token"
                  className="p-1 text-slate-400 hover:text-slate-700 dark:hover:text-white cursor-pointer shrink-0"
                >
                  {copiedField === "token" ? (
                    <Check className="w-3.5 h-3.5 text-emerald-500" />
                  ) : (
                    <Copy className="w-3.5 h-3.5" />
                  )}
                </button>
              </div>
            </div>

            <div className="flex items-center justify-between gap-2 text-xs">
              <span className="text-slate-500 dark:text-slate-400">Queued Actions</span>
              <span className="font-mono text-slate-800 dark:text-slate-200 tabular-nums">
                {unityState.pendingCount} pending
              </span>
            </div>
          </div>

          <UnitySceneTree
            sceneName={unityState.sceneName}
            nodes={unityState.sceneNodes}
            selectedObjectId={unityState.selectedObjectId}
            connected={unityState.connected}
            selectingId={selectingNodeId}
            refreshingScene={refreshingScene}
            onSelectNode={(node) => void handleSelectNode(node)}
            onRefreshScene={() => void handleRefreshScene()}
            onDownloadPlugin={() => void handleDownloadUnityScript()}
          />

          <UnityInspector
            selectedObjectId={unityState.selectedObjectId}
            sceneNodes={unityState.sceneNodes}
            selectedDetails={unityState.selectedObjectDetails}
            connected={unityState.connected}
            onFocusObject={handleSelectNode}
            onToggleActive={onToggleUnityActive}
            onUpdateTransform={onUpdateUnityTransform}
            onAddComponent={onAddUnityComponent}
          />

          <UnityDocsSearch
            hasSession={Boolean(unityState.sessionId && unityState.bridgeToken)}
            onSearchDocs={onSearchUnityDocs}
            onUseInCommand={(promptText) => {
              setUnityPrompt(promptText);
              window.requestAnimationFrame(() => {
                unityCmdRef.current?.focus();
              });
            }}
          />

          <div className="space-y-2">
            <label
              htmlFor="unity-cmd-input"
              className="block text-xs font-semibold text-slate-800 dark:text-slate-200"
            >
              Send Command to Unity 2022.3
            </label>
            <textarea
              ref={unityCmdRef}
              id="unity-cmd-input"
              rows={3}
              value={unityPrompt}
              onChange={(e) => setUnityPrompt(e.target.value)}
              placeholder="e.g. Player ke liye 3D arena banao, red enemy cubes lagao, aur EnemyPatrol.cs script likh ke attach karo..."
              className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-950 text-xs text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:border-blue-500 resize-none"
            />
            <div className="flex items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-1.5">
                {UNITY_QUICK_COMMANDS.map((preset) => (
                  <button
                    key={preset.label}
                    type="button"
                    disabled={sendingUnity || !unityState.sessionId}
                    onClick={() => void handleUnitySubmit(preset.prompt)}
                    className="px-2 py-1 rounded-md border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 hover:bg-slate-100 dark:hover:bg-slate-800 text-[11px] font-medium text-slate-700 dark:text-slate-300 whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-50"
                  >
                    {preset.label}
                  </button>
                ))}
              </div>
              <button
                type="button"
                disabled={!unityPrompt.trim() || sendingUnity || !unityState.sessionId}
                onClick={() => void handleUnitySubmit()}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-blue-700 hover:bg-blue-800 disabled:opacity-50 text-white text-xs font-medium whitespace-nowrap shrink-0 cursor-pointer"
              >
                <Send className="w-3.5 h-3.5" />
                <span>{sendingUnity ? "Planning..." : "Send"}</span>
              </button>
            </div>

            {unityNotice && (
              <div
                className={`text-xs leading-relaxed p-2.5 rounded-lg border space-y-2 ${
                  unityNotice.ok
                    ? "bg-emerald-50 dark:bg-emerald-950/30 border-emerald-200 dark:border-emerald-900 text-emerald-800 dark:text-emerald-300"
                    : "bg-red-50 dark:bg-red-950/30 border-red-200 dark:border-red-900 text-red-700 dark:text-red-300"
                }`}
              >
                <p>{unityNotice.text}</p>
                {unityNotice.ok && latestPlanJson && (
                  <div className="flex flex-wrap items-center justify-between gap-2 pt-1.5 border-t border-emerald-200/70 dark:border-emerald-800/60">
                    <span className="text-[11px] text-emerald-700 dark:text-emerald-400">
                      Live Link blocked by preview auth? Copy JSON &rarr; click &quot;Paste &amp; Run Plan JSON&quot; in Unity.
                    </span>
                    <button
                      type="button"
                      onClick={() => void handleCopyPlanJson()}
                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md border border-emerald-300 dark:border-emerald-700 bg-white dark:bg-slate-900 hover:bg-emerald-100/70 dark:hover:bg-emerald-950 text-[11px] font-medium text-emerald-900 dark:text-emerald-200 whitespace-nowrap shrink-0 cursor-pointer"
                    >
                      {copiedPlanJson ? (
                        <Check className="w-3 h-3 text-emerald-600" />
                      ) : (
                        <Copy className="w-3 h-3" />
                      )}
                      <span>{copiedPlanJson ? "Copied Plan JSON" : "Copy Plan JSON"}</span>
                    </button>
                  </div>
                )}
              </div>
            )}
          </div>

          {unityState.sceneNodes.length === 0 && unityState.sceneHierarchy && (
            <div className="space-y-1.5">
              <h4 className="text-xs font-semibold text-slate-800 dark:text-slate-200">
                Scene Hierarchy Summary
              </h4>
              <pre className="p-2.5 rounded-lg bg-slate-950 text-slate-200 font-mono text-[11px] leading-relaxed overflow-x-auto max-h-40">
                {unityState.sceneHierarchy}
              </pre>
            </div>
          )}

          <div className="space-y-2">
            <div className="flex items-center justify-between gap-2">
              <h4 className="text-xs font-semibold text-slate-800 dark:text-slate-200">
                Unity Execution Feed
              </h4>
              <button
                type="button"
                disabled={unityState.reports.length === 0 || clearingUnityLogs}
                onClick={() => {
                  if (clearingUnityLogs) return;
                  void (async () => {
                    setClearingUnityLogs(true);
                    try {
                      await onClearUnityLogs();
                    } catch (err) {
                      setUnityNotice({
                        ok: false,
                        text: err instanceof Error ? err.message : "Failed to clear Unity logs.",
                      });
                    } finally {
                      setClearingUnityLogs(false);
                    }
                  })();
                }}
                aria-label="Clear Unity logs"
                className="inline-flex items-center gap-1 px-2 py-1 rounded-md border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-45 text-[11px] font-medium text-slate-700 dark:text-slate-300 whitespace-nowrap shrink-0 cursor-pointer"
              >
                <Trash2 className="w-3 h-3" />
                <span>Clear Logs</span>
              </button>
            </div>
            {unityState.reports.length === 0 ? (
              <p className="text-xs text-slate-500 dark:text-slate-400">
                No reports from Unity yet. Start Live Link in Unity and send any command above.
              </p>
            ) : (
              <div className="space-y-2">
                {unityState.reports.map((rep) => (
                  <div
                    key={rep.id}
                    className="p-2.5 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950/60 space-y-1.5"
                  >
                    <div className="flex items-center justify-between gap-2 text-xs">
                      <span className="font-medium text-slate-900 dark:text-white truncate">
                        {rep.summary}
                      </span>
                      <span className="text-[11px] text-slate-400 tabular-nums shrink-0">
                        {new Date(rep.timestamp).toLocaleTimeString()}
                      </span>
                    </div>
                    {rep.logs.length > 0 && (
                      <pre className="text-[11px] font-mono text-slate-600 dark:text-slate-400 whitespace-pre-wrap break-words leading-relaxed">
                        {rep.logs.join("\n")}
                      </pre>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
