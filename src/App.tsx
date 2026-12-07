import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Menu, Plus } from "lucide-react";
import AgentWorkspacePanel, {
  type PanelTab,
  type TerminalEntry,
  type UnityBridgeState,
  type UnitySessionReport,
} from "./components/AgentWorkspacePanel";
import CapabilitiesDialog from "./components/CapabilitiesDialog";
import Composer from "./components/Composer";
import EmptyWorkspace from "./components/EmptyWorkspace";
import MessageList from "./components/MessageList";
import Sidebar from "./components/Sidebar";
import type {
  AgentStep,
  AssistantMode,
  ChatMessage,
  Conversation,
  GroundingSource,
  ImageAttachment,
  ThinkingDepth,
  UnityDocsResult,
  UnityDocsScope,
  UnitySceneNode,
  UnitySelectedObjectDetails,
  UnityVec3,
  VoiceName,
  WorkspaceFileInfo,
} from "./types";

const STORAGE_KEY = "varta_conversations_v1";
const THEME_KEY = "varta_theme_v1";
const VOICE_KEY = "varta_voice_v1";

function createId(): string {
  return typeof crypto !== "undefined" && crypto.randomUUID
    ? crypto.randomUUID()
    : `${Date.now()}-${Math.random().toString(36).slice(2, 9)}`;
}

function createEmptyConversation(mode: AssistantMode = "chat"): Conversation {
  return {
    id: createId(),
    title: "New conversation",
    updatedAt: Date.now(),
    mode,
    messages: [],
  };
}

function deriveTitle(text: string, hasImage: boolean): string {
  const clean = text.replace(/\s+/g, " ").trim();
  if (!clean) return hasImage ? "Image problem analysis" : "New conversation";
  return clean.length > 42 ? `${clean.slice(0, 42)}...` : clean;
}

function loadInitialConversations(): Conversation[] {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as Conversation[];
      if (Array.isArray(parsed) && parsed.length > 0) {
        return parsed;
      }
    }
  } catch {
    // Ignore storage read errors
  }
  return [createEmptyConversation()];
}

export default function App() {
  const [conversations, setConversations] = useState<Conversation[]>(loadInitialConversations);
  const [activeId, setActiveId] = useState<string>(() => conversations[0]?.id ?? "");
  const [input, setInput] = useState("");
  const [depth, setDepth] = useState<ThinkingDepth>("medium");
  const [attachment, setAttachment] = useState<ImageAttachment | null>(null);
  const [isStreaming, setIsStreaming] = useState(false);
  const [mobileSidebarOpen, setMobileSidebarOpen] = useState(false);
  const [capabilitiesOpen, setCapabilitiesOpen] = useState(false);

  const [autoSpeak, setAutoSpeak] = useState(false);
  const [voice, setVoice] = useState<VoiceName>(() => {
    try {
      const saved = localStorage.getItem(VOICE_KEY) as VoiceName | null;
      return saved || "Kore";
    } catch {
      return "Kore";
    }
  });
  const [darkMode, setDarkMode] = useState<boolean>(() => {
    try {
      return localStorage.getItem(THEME_KEY) === "dark";
    } catch {
      return false;
    }
  });

  const [speakingMessageId, setSpeakingMessageId] = useState<string | null>(null);
  const [loadingAudioId, setLoadingAudioId] = useState<string | null>(null);

  const [workspaceOpen, setWorkspaceOpen] = useState(false);
  const [workspaceTab, setWorkspaceTab] = useState<PanelTab>("preview");
  const [workspaceFiles, setWorkspaceFiles] = useState<WorkspaceFileInfo[]>([]);
  const [previewEntry, setPreviewEntry] = useState<string | null>(null);
  const [previewNonce, setPreviewNonce] = useState(0);
  const [terminalLogs, setTerminalLogs] = useState<TerminalEntry[]>([]);
  const [unityState, setUnityState] = useState<UnityBridgeState>({
    sessionId: "",
    bridgeToken: "",
    connected: false,
    lastPollAt: null,
    pendingCount: 0,
    sceneName: "",
    selectedObjectId: 0,
    selectedObjectDetails: null,
    sceneHierarchy: "",
    sceneNodes: [],
    reports: [],
    loadingSession: false,
  });

  const abortControllerRef = useRef<AbortController | null>(null);
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const scrollBottomRef = useRef<HTMLDivElement | null>(null);

  const activeConversation = useMemo(
    () => conversations.find((c) => c.id === activeId) ?? conversations[0],
    [conversations, activeId]
  );

  const activeMode: AssistantMode = activeConversation?.mode ?? "chat";

  const refreshWorkspaceFiles = useCallback(async () => {
    try {
      const res = await fetch("/api/workspace/files");
      if (!res.ok) return;
      const data = (await res.json()) as { files?: WorkspaceFileInfo[] };
      if (Array.isArray(data.files)) {
        setWorkspaceFiles(data.files);
      }
    } catch {
      // Ignore transient fetch errors
    }
  }, []);

  useEffect(() => {
    void refreshWorkspaceFiles();
  }, [refreshWorkspaceFiles]);

  const handleCreateUnitySession = useCallback(async () => {
    setUnityState((prev) => ({ ...prev, loadingSession: true }));
    try {
      const res = await fetch("/api/unity/session", { method: "POST" });
      if (!res.ok) return;
      const data = (await res.json()) as { sessionId?: string; bridgeToken?: string };
      if (data.sessionId && data.bridgeToken) {
        setUnityState({
          sessionId: data.sessionId,
          bridgeToken: data.bridgeToken,
          connected: false,
          lastPollAt: null,
          pendingCount: 0,
          sceneName: "",
          selectedObjectId: 0,
          selectedObjectDetails: null,
          sceneHierarchy: "",
          sceneNodes: [],
          reports: [],
          loadingSession: false,
        });
        return;
      }
    } catch {
      // Ignore transient session creation errors
    }
    setUnityState((prev) => ({ ...prev, loadingSession: false }));
  }, []);

  const refreshUnityStatus = useCallback(async (sessionId: string, bridgeToken: string) => {
    if (!sessionId || !bridgeToken) return;
    try {
      const res = await fetch(`/api/unity/status?sessionId=${encodeURIComponent(sessionId)}`, {
        headers: { "X-Varta-Bridge-Token": bridgeToken },
      });
      if (!res.ok) return;
      const data = (await res.json()) as {
        connected?: boolean;
        lastPollAt?: number | null;
        pendingCount?: number;
        sceneName?: string;
        selectedObjectId?: number;
        selectedObjectDetails?: UnitySelectedObjectDetails | null;
        sceneHierarchy?: string;
        sceneNodes?: UnitySceneNode[];
        reports?: UnitySessionReport[];
      };
      setUnityState((prev) => {
        if (prev.sessionId !== sessionId) return prev;
        return {
          ...prev,
          connected: Boolean(data.connected),
          lastPollAt: data.lastPollAt ?? null,
          pendingCount: data.pendingCount ?? 0,
          sceneName: data.sceneName ?? prev.sceneName,
          selectedObjectId:
            typeof data.selectedObjectId === "number"
              ? data.selectedObjectId
              : prev.selectedObjectId,
          selectedObjectDetails:
            data.selectedObjectDetails !== undefined
              ? data.selectedObjectDetails
              : prev.selectedObjectDetails,
          sceneHierarchy: data.sceneHierarchy ?? prev.sceneHierarchy,
          sceneNodes: Array.isArray(data.sceneNodes) ? data.sceneNodes : prev.sceneNodes,
          reports: Array.isArray(data.reports) ? data.reports : prev.reports,
        };
      });
    } catch {
      // Ignore transient poll errors
    }
  }, []);

  useEffect(() => {
    if (workspaceOpen && workspaceTab === "unity" && !unityState.sessionId && !unityState.loadingSession) {
      void handleCreateUnitySession();
    }
  }, [
    handleCreateUnitySession,
    unityState.loadingSession,
    unityState.sessionId,
    workspaceOpen,
    workspaceTab,
  ]);

  useEffect(() => {
    if (!workspaceOpen || workspaceTab !== "unity" || !unityState.sessionId || !unityState.bridgeToken) {
      return;
    }
    void refreshUnityStatus(unityState.sessionId, unityState.bridgeToken);
    const timer = window.setInterval(() => {
      void refreshUnityStatus(unityState.sessionId, unityState.bridgeToken);
    }, 2000);
    return () => window.clearInterval(timer);
  }, [refreshUnityStatus, unityState.bridgeToken, unityState.sessionId, workspaceOpen, workspaceTab]);

  const handleSendUnityCommand = useCallback(
    async (
      prompt: string
    ): Promise<{ summary: string; actionCount: number; planJson?: string }> => {
      if (!unityState.sessionId || !unityState.bridgeToken) {
        throw new Error("Unity Bridge session is not initialized yet.");
      }
      const res = await fetch("/api/unity/enqueue", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "X-Varta-Bridge-Token": unityState.bridgeToken,
        },
        body: JSON.stringify({
          sessionId: unityState.sessionId,
          prompt,
        }),
      });
      const data = (await res.json()) as {
        plan?: { summary?: string; actions?: unknown[] };
        error?: string;
      };
      if (!res.ok) {
        throw new Error(data.error || "Failed to enqueue Unity command.");
      }
      void refreshUnityStatus(unityState.sessionId, unityState.bridgeToken);
      return {
        summary: data.plan?.summary || "Command queued for Unity",
        actionCount: Array.isArray(data.plan?.actions) ? data.plan.actions.length : 0,
        planJson: data.plan ? JSON.stringify(data.plan) : undefined,
      };
    },
    [refreshUnityStatus, unityState.bridgeToken, unityState.sessionId]
  );

  const handleSelectUnityObject = useCallback(
    async (node: UnitySceneNode) => {
      if (!unityState.sessionId || !unityState.bridgeToken) {
        throw new Error("Unity Bridge session is not initialized yet.");
      }
      setUnityState((prev) => ({ ...prev, selectedObjectId: node.id }));
      const res = await fetch("/api/unity/select", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "X-Varta-Bridge-Token": unityState.bridgeToken,
        },
        body: JSON.stringify({
          sessionId: unityState.sessionId,
          instanceId: node.id,
          objectPath: node.path,
          targetName: node.name,
        }),
      });
      const data = (await res.json()) as { error?: string };
      if (!res.ok) {
        throw new Error(data.error || "Failed to select object in Unity.");
      }
      void refreshUnityStatus(unityState.sessionId, unityState.bridgeToken);
    },
    [refreshUnityStatus, unityState.bridgeToken, unityState.sessionId]
  );

  const handleRefreshUnityScene = useCallback(async () => {
    if (!unityState.sessionId || !unityState.bridgeToken) {
      throw new Error("Unity Bridge session is not initialized yet.");
    }
    const res = await fetch("/api/unity/refresh-scene", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "X-Varta-Bridge-Token": unityState.bridgeToken,
      },
      body: JSON.stringify({ sessionId: unityState.sessionId }),
    });
    const data = (await res.json()) as { error?: string };
    if (!res.ok) {
      throw new Error(data.error || "Failed to request scene sync.");
    }
    void refreshUnityStatus(unityState.sessionId, unityState.bridgeToken);
  }, [refreshUnityStatus, unityState.bridgeToken, unityState.sessionId]);

  const handleToggleUnityActive = useCallback(
    async (node: UnitySceneNode, nextActive: boolean) => {
      if (!unityState.sessionId || !unityState.bridgeToken) {
        throw new Error("Unity Bridge session is not initialized yet.");
      }
      const res = await fetch("/api/unity/toggle-active", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "X-Varta-Bridge-Token": unityState.bridgeToken,
        },
        body: JSON.stringify({
          sessionId: unityState.sessionId,
          instanceId: node.id,
          objectPath: node.path,
          targetName: node.name,
          active: nextActive,
        }),
      });
      const data = (await res.json()) as { error?: string };
      if (!res.ok) {
        throw new Error(data.error || "Failed to toggle active state in Unity.");
      }
      void refreshUnityStatus(unityState.sessionId, unityState.bridgeToken);
    },
    [refreshUnityStatus, unityState.bridgeToken, unityState.sessionId]
  );

  const handleUpdateUnityTransform = useCallback(
    async (
      node: UnitySceneNode,
      position: UnityVec3,
      rotation: UnityVec3,
      scale: UnityVec3
    ) => {
      if (!unityState.sessionId || !unityState.bridgeToken) {
        throw new Error("Unity Bridge session is not initialized yet.");
      }
      const res = await fetch("/api/unity/update-transform", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "X-Varta-Bridge-Token": unityState.bridgeToken,
        },
        body: JSON.stringify({
          sessionId: unityState.sessionId,
          instanceId: node.id,
          objectPath: node.path,
          targetName: node.name,
          position,
          rotation,
          scale,
        }),
      });
      const data = (await res.json()) as { error?: string };
      if (!res.ok) {
        throw new Error(data.error || "Failed to update transform in Unity.");
      }
      void refreshUnityStatus(unityState.sessionId, unityState.bridgeToken);
    },
    [refreshUnityStatus, unityState.bridgeToken, unityState.sessionId]
  );

  const handleAddUnityComponent = useCallback(
    async (node: UnitySceneNode, componentName: string) => {
      if (!unityState.sessionId || !unityState.bridgeToken) {
        throw new Error("Unity Bridge session is not initialized yet.");
      }
      const res = await fetch("/api/unity/add-component", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "X-Varta-Bridge-Token": unityState.bridgeToken,
        },
        body: JSON.stringify({
          sessionId: unityState.sessionId,
          instanceId: node.id,
          objectPath: node.path,
          targetName: node.name,
          componentName,
        }),
      });
      const data = (await res.json()) as { error?: string };
      if (!res.ok) {
        throw new Error(data.error || "Failed to add component in Unity.");
      }
      void refreshUnityStatus(unityState.sessionId, unityState.bridgeToken);
    },
    [refreshUnityStatus, unityState.bridgeToken, unityState.sessionId]
  );

  const handleClearUnityLogs = useCallback(async () => {
    if (!unityState.sessionId || !unityState.bridgeToken) {
      setUnityState((prev) => ({ ...prev, reports: [] }));
      return;
    }
    const res = await fetch("/api/unity/clear-logs", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "X-Varta-Bridge-Token": unityState.bridgeToken,
      },
      body: JSON.stringify({
        sessionId: unityState.sessionId,
      }),
    });
    if (!res.ok) {
      const data = (await res.json().catch(() => ({}))) as { error?: string };
      throw new Error(data.error || "Failed to clear Unity logs.");
    }
    setUnityState((prev) => ({ ...prev, reports: [] }));
    void refreshUnityStatus(unityState.sessionId, unityState.bridgeToken);
  }, [refreshUnityStatus, unityState.bridgeToken, unityState.sessionId]);

  const handleClearTerminalLogs = useCallback(() => {
    setTerminalLogs([]);
  }, []);

  const handleSearchUnityDocs = useCallback(
    async (query: string, scope: UnityDocsScope): Promise<UnityDocsResult> => {
      if (!unityState.sessionId || !unityState.bridgeToken) {
        throw new Error("Unity Bridge session is not initialized yet.");
      }
      const res = await fetch("/api/unity/docs-search", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "X-Varta-Bridge-Token": unityState.bridgeToken,
        },
        body: JSON.stringify({
          sessionId: unityState.sessionId,
          query,
          scope,
        }),
      });
      const data = (await res.json().catch(() => ({}))) as Partial<UnityDocsResult> & {
        error?: string;
      };
      if (!res.ok) {
        throw new Error(data.error || "Failed to search official Unity documentation.");
      }
      return {
        query: data.query ?? query,
        scope: data.scope === "all" ? "all" : "2022.3",
        answer: data.answer ?? "",
        sources: Array.isArray(data.sources) ? data.sources : [],
        searchedAt: typeof data.searchedAt === "number" ? data.searchedAt : Date.now(),
      };
    },
    [unityState.bridgeToken, unityState.sessionId]
  );

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(conversations));
    } catch {
      // Ignore quota errors
    }
  }, [conversations]);

  useEffect(() => {
    const root = document.documentElement;
    if (darkMode) {
      root.classList.add("dark");
    } else {
      root.classList.remove("dark");
    }
    try {
      localStorage.setItem(THEME_KEY, darkMode ? "dark" : "light");
    } catch {
      // Ignore
    }
  }, [darkMode]);

  useEffect(() => {
    try {
      localStorage.setItem(VOICE_KEY, voice);
    } catch {
      // Ignore
    }
  }, [voice]);

  useEffect(() => {
    scrollBottomRef.current?.scrollIntoView({ behavior: "smooth", block: "end" });
  }, [activeConversation?.messages.length, isStreaming]);

  const stopSpeaking = useCallback(() => {
    if (audioRef.current) {
      audioRef.current.pause();
      audioRef.current.src = "";
      audioRef.current = null;
    }
    setSpeakingMessageId(null);
    setLoadingAudioId(null);
  }, []);

  const speakMessage = useCallback(
    async (message: ChatMessage) => {
      if (!message.text.trim()) return;
      stopSpeaking();
      setLoadingAudioId(message.id);

      try {
        const res = await fetch("/api/tts", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ text: message.text, voice }),
        });
        const data = (await res.json()) as {
          audioBase64?: string;
          mimeType?: string;
          error?: string;
        };
        if (!res.ok || !data.audioBase64) {
          throw new Error(data.error || "Could not generate speech.");
        }

        const audio = new Audio(
          `data:${data.mimeType || "audio/wav"};base64,${data.audioBase64}`
        );
        audioRef.current = audio;
        setLoadingAudioId(null);
        setSpeakingMessageId(message.id);

        audio.onended = () => {
          setSpeakingMessageId(null);
          audioRef.current = null;
        };
        audio.onerror = () => {
          setSpeakingMessageId(null);
          audioRef.current = null;
        };

        await audio.play();
      } catch {
        setLoadingAudioId(null);
        setSpeakingMessageId(null);
      }
    },
    [stopSpeaking, voice]
  );

  const setModeForActive = useCallback(
    (nextMode: AssistantMode) => {
      if (nextMode === "agent") {
        setWorkspaceOpen(true);
      }
      if (!activeConversation) return;
      setConversations((prev) =>
        prev.map((c) => (c.id === activeConversation.id ? { ...c, mode: nextMode } : c))
      );
    },
    [activeConversation]
  );

  const handleNewChat = useCallback(() => {
    if (isStreaming) {
      abortControllerRef.current?.abort();
      setIsStreaming(false);
    }
    stopSpeaking();
    const fresh = createEmptyConversation(activeMode);
    setConversations((prev) => [fresh, ...prev]);
    setActiveId(fresh.id);
    setInput("");
    setAttachment(null);
  }, [activeMode, isStreaming, stopSpeaking]);

  const handleDeleteConversation = useCallback(
    (id: string) => {
      setConversations((prev) => {
        const remaining = prev.filter((c) => c.id !== id);
        if (remaining.length === 0) {
          const fresh = createEmptyConversation();
          setActiveId(fresh.id);
          return [fresh];
        }
        if (id === activeId) {
          setActiveId(remaining[0].id);
        }
        return remaining;
      });
    },
    [activeId]
  );

  const runCompletion = useCallback(
    async (
      convId: string,
      historyMessages: ChatMessage[],
      modeToUse: AssistantMode,
      assistantMsgId: string
    ) => {
      const controller = new AbortController();
      abortControllerRef.current = controller;
      setIsStreaming(true);

      let accumulatedText = "";
      let collectedSources: GroundingSource[] | undefined;

      try {
        const payloadMessages = historyMessages
          .filter((m) => !m.error && (m.text.trim().length > 0 || Boolean(m.image)))
          .map((m) => ({
            role: m.role,
            text: m.text,
            image: m.image
              ? { mimeType: m.image.mimeType, data: m.image.data }
              : undefined,
          }));

        const response = await fetch("/api/chat", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            messages: payloadMessages,
            mode: modeToUse,
            depth,
          }),
          signal: controller.signal,
        });

        if (!response.ok || !response.body) {
          const errJson = (await response.json().catch(() => ({}))) as {
            error?: string;
          };
          throw new Error(
            errJson.error || `Server error (${response.status}). Please try again.`
          );
        }

        const reader = response.body.getReader();
        const decoder = new TextDecoder();
        let buffer = "";

        while (true) {
          const { value, done } = await reader.read();
          if (done) break;
          buffer += decoder.decode(value, { stream: true });

          const lines = buffer.split("\n\n");
          buffer = lines.pop() ?? "";

          for (const rawBlock of lines) {
            const dataLine = rawBlock
              .split("\n")
              .find((line) => line.startsWith("data: "));
            if (!dataLine) continue;

            const jsonStr = dataLine.slice(6);
            let event: {
              type?: string;
              text?: string;
              sources?: GroundingSource[];
              message?: string;
              id?: string;
              tool?: string;
              summary?: string;
              status?: "done" | "error";
              output?: string;
              files?: WorkspaceFileInfo[];
              entryFile?: string;
            };
            try {
              event = JSON.parse(jsonStr);
            } catch {
              continue;
            }

            if (event.type === "tool_start" && event.id && event.tool) {
              const newStep: AgentStep = {
                id: event.id,
                tool: event.tool,
                summary: event.summary || event.tool,
                status: "running",
              };
              setWorkspaceOpen(true);
              setConversations((prev) =>
                prev.map((c) =>
                  c.id === convId
                    ? {
                        ...c,
                        updatedAt: Date.now(),
                        messages: c.messages.map((m) =>
                          m.id === assistantMsgId
                            ? { ...m, agentSteps: [...(m.agentSteps ?? []), newStep] }
                            : m
                        ),
                      }
                    : c
                )
              );
            } else if (event.type === "tool_result" && event.id) {
              const stepStatus = event.status === "error" ? "error" : "done";
              setConversations((prev) =>
                prev.map((c) =>
                  c.id === convId
                    ? {
                        ...c,
                        updatedAt: Date.now(),
                        messages: c.messages.map((m) =>
                          m.id === assistantMsgId
                            ? {
                                ...m,
                                agentSteps: (m.agentSteps ?? []).map((st) =>
                                  st.id === event.id
                                    ? {
                                        ...st,
                                        status: stepStatus,
                                        output: event.output,
                                      }
                                    : st
                                ),
                              }
                            : m
                        ),
                      }
                    : c
                )
              );

              if (event.tool === "run_command") {
                setTerminalLogs((prev) => [
                  ...prev,
                  {
                    id: event.id || createId(),
                    command: event.summary || "command",
                    output: event.output || "",
                    exitCode: stepStatus === "error" ? 1 : 0,
                    timestamp: Date.now(),
                  },
                ]);
              }
            } else if (event.type === "workspace_updated" && Array.isArray(event.files)) {
              setWorkspaceFiles(event.files);
              setPreviewNonce((n) => n + 1);
            } else if (event.type === "preview_entry" && event.entryFile) {
              setPreviewEntry(event.entryFile);
              setPreviewNonce((n) => n + 1);
              setWorkspaceOpen(true);
            } else if (event.type === "chunk" && event.text) {
              accumulatedText += event.text;
              setConversations((prev) =>
                prev.map((c) =>
                  c.id === convId
                    ? {
                        ...c,
                        updatedAt: Date.now(),
                        messages: c.messages.map((m) =>
                          m.id === assistantMsgId ? { ...m, text: accumulatedText } : m
                        ),
                      }
                    : c
                )
              );
            } else if (event.type === "sources" && Array.isArray(event.sources)) {
              collectedSources = event.sources;
              setConversations((prev) =>
                prev.map((c) =>
                  c.id === convId
                    ? {
                        ...c,
                        messages: c.messages.map((m) =>
                          m.id === assistantMsgId
                            ? { ...m, sources: collectedSources }
                            : m
                        ),
                      }
                    : c
                )
              );
            } else if (event.type === "error") {
              throw new Error(event.message || "AI response failed.");
            }
          }
        }

        if (autoSpeak && accumulatedText.trim()) {
          void speakMessage({
            id: assistantMsgId,
            role: "model",
            text: accumulatedText,
            createdAt: Date.now(),
            mode: modeToUse,
          });
        }
      } catch (err) {
        if ((err as Error)?.name === "AbortError") {
          return;
        }
        const message =
          err instanceof Error ? err.message : "Could not connect to AI service.";
        setConversations((prev) =>
          prev.map((c) =>
            c.id === convId
              ? {
                  ...c,
                  messages: c.messages.map((m) =>
                    m.id === assistantMsgId
                      ? { ...m, error: message, text: accumulatedText }
                      : m
                  ),
                }
              : c
          )
        );
      } finally {
        setIsStreaming(false);
        abortControllerRef.current = null;
      }
    },
    [autoSpeak, depth, speakMessage]
  );

  const sendMessage = useCallback(
    async (overridePrompt?: string, overrideMode?: AssistantMode) => {
      if (!activeConversation || isStreaming) return;
      const textToSend = (overridePrompt ?? input).trim();
      const imageToSend = overridePrompt ? null : attachment;
      const modeToUse = overrideMode ?? activeMode;

      if (!textToSend && !imageToSend) return;

      stopSpeaking();
      if (!overridePrompt) {
        setInput("");
        setAttachment(null);
      }

      const userMsg: ChatMessage = {
        id: createId(),
        role: "user",
        text: textToSend,
        createdAt: Date.now(),
        image: imageToSend
          ? {
              mimeType: imageToSend.mimeType,
              data: imageToSend.data,
              name: imageToSend.name,
            }
          : undefined,
      };

      const assistantMsgId = createId();
      const assistantPlaceholder: ChatMessage = {
        id: assistantMsgId,
        role: "model",
        text: "",
        createdAt: Date.now(),
        mode: modeToUse,
      };

      const updatedHistory = [...activeConversation.messages, userMsg];
      const nextTitle =
        activeConversation.messages.length === 0
          ? deriveTitle(textToSend, Boolean(imageToSend))
          : activeConversation.title;

      setConversations((prev) =>
        prev.map((c) =>
          c.id === activeConversation.id
            ? {
                ...c,
                title: nextTitle,
                mode: modeToUse,
                updatedAt: Date.now(),
                messages: [...updatedHistory, assistantPlaceholder],
              }
            : c
        )
      );

      await runCompletion(
        activeConversation.id,
        updatedHistory,
        modeToUse,
        assistantMsgId
      );
    },
    [
      activeConversation,
      activeMode,
      attachment,
      input,
      isStreaming,
      runCompletion,
      stopSpeaking,
    ]
  );

  const handleRegenerateLast = useCallback(async () => {
    if (!activeConversation || isStreaming) return;
    const msgs = activeConversation.messages;
    if (msgs.length < 2) return;

    const lastMsg = msgs[msgs.length - 1];
    if (lastMsg.role !== "model") return;

    const baseHistory = msgs.slice(0, -1);
    const newAssistantId = createId();
    const newPlaceholder: ChatMessage = {
      id: newAssistantId,
      role: "model",
      text: "",
      createdAt: Date.now(),
      mode: activeMode,
    };

    setConversations((prev) =>
      prev.map((c) =>
        c.id === activeConversation.id
          ? {
              ...c,
              updatedAt: Date.now(),
              messages: [...baseHistory, newPlaceholder],
            }
          : c
      )
    );

    await runCompletion(
      activeConversation.id,
      baseHistory,
      activeMode,
      newAssistantId
    );
  }, [activeConversation, activeMode, isStreaming, runCompletion]);

  const handleStopStreaming = useCallback(() => {
    abortControllerRef.current?.abort();
    setIsStreaming(false);
  }, []);

  const handleDeleteWorkspaceFile = useCallback(async (filePath: string) => {
    try {
      const res = await fetch(`/api/workspace/file?path=${encodeURIComponent(filePath)}`, {
        method: "DELETE",
      });
      if (res.ok) {
        const data = (await res.json()) as { files?: WorkspaceFileInfo[] };
        if (Array.isArray(data.files)) setWorkspaceFiles(data.files);
        setPreviewNonce((n) => n + 1);
      }
    } catch {
      // Ignore
    }
  }, []);

  const handleResetWorkspace = useCallback(async () => {
    try {
      const res = await fetch("/api/workspace/reset", { method: "POST" });
      if (res.ok) {
        setWorkspaceFiles([]);
        setPreviewEntry(null);
        setPreviewNonce((n) => n + 1);
      }
    } catch {
      // Ignore
    }
  }, []);

  const handleRunWorkspaceCommand = useCallback(async (command: string) => {
    try {
      const res = await fetch("/api/workspace/exec", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ command }),
      });
      const data = (await res.json()) as {
        command?: string;
        stdout?: string;
        stderr?: string;
        exitCode?: number;
        error?: string;
        files?: WorkspaceFileInfo[];
      };
      if (Array.isArray(data.files)) {
        setWorkspaceFiles(data.files);
      }
      setTerminalLogs((prev) => [
        ...prev,
        {
          id: createId(),
          command: data.command || command,
          output: res.ok
            ? [data.stdout, data.stderr].filter(Boolean).join("\n") || "(no output)"
            : data.error || "Command failed",
          exitCode: res.ok ? (data.exitCode ?? 0) : 1,
          timestamp: Date.now(),
        },
      ]);
    } catch {
      setTerminalLogs((prev) => [
        ...prev,
        {
          id: createId(),
          command,
          output: "Network error while executing command.",
          exitCode: 1,
          timestamp: Date.now(),
        },
      ]);
    }
  }, []);

  return (
    <div className="h-screen w-full flex flex-col bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100 overflow-hidden">
      <header className="h-14 shrink-0 flex items-center justify-between gap-8 px-4 sm:px-6 bg-white dark:bg-slate-900 border-b border-slate-200 dark:border-slate-800">
        <div className="flex items-center gap-3 shrink-0">
          <button
            type="button"
            onClick={() => setMobileSidebarOpen(true)}
            className="p-2 -ml-2 rounded-lg text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 md:hidden cursor-pointer"
            aria-label="Open conversations"
          >
            <Menu className="w-5 h-5" />
          </button>
          <a
            href="#top"
            onClick={(e) => {
              e.preventDefault();
              handleNewChat();
            }}
            className="text-lg font-bold tracking-tight font-display text-slate-900 dark:text-white whitespace-nowrap shrink-0"
          >
            Varta
          </a>
        </div>

        <nav className="hidden md:flex items-center gap-5 text-sm font-medium text-slate-600 dark:text-slate-400">
          <button
            type="button"
            onClick={() => setModeForActive("chat")}
            className={`hover:text-slate-900 dark:hover:text-white transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              activeMode === "chat"
                ? "text-slate-900 dark:text-white underline underline-offset-4 decoration-blue-600"
                : ""
            }`}
          >
            Conversation
          </button>
          <button
            type="button"
            onClick={() => setModeForActive("solve")}
            className={`hover:text-slate-900 dark:hover:text-white transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              activeMode === "solve"
                ? "text-slate-900 dark:text-white underline underline-offset-4 decoration-blue-600"
                : ""
            }`}
          >
            Problem Solver
          </button>
          <button
            type="button"
            onClick={() => setModeForActive("web")}
            className={`hover:text-slate-900 dark:hover:text-white transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              activeMode === "web"
                ? "text-slate-900 dark:text-white underline underline-offset-4 decoration-blue-600"
                : ""
            }`}
          >
            Web Answers
          </button>
          <button
            type="button"
            onClick={() => setModeForActive("agent")}
            className={`hover:text-slate-900 dark:hover:text-white transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              activeMode === "agent"
                ? "text-slate-900 dark:text-white underline underline-offset-4 decoration-blue-600"
                : ""
            }`}
          >
            CLI Agent
          </button>
          <button
            type="button"
            onClick={() => {
              setWorkspaceOpen(true);
              setWorkspaceTab("unity");
            }}
            className={`hover:text-slate-900 dark:hover:text-white transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              workspaceOpen && workspaceTab === "unity"
                ? "text-slate-900 dark:text-white underline underline-offset-4 decoration-blue-600"
                : ""
            }`}
          >
            Unity 2022.3
          </button>
          <button
            type="button"
            onClick={() => setCapabilitiesOpen(true)}
            className="hover:text-slate-900 dark:hover:text-white transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            Capabilities
          </button>
        </nav>

        <div className="flex items-center shrink-0">
          <button
            type="button"
            onClick={handleNewChat}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-medium bg-blue-700 text-white hover:bg-blue-800 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>New Chat</span>
          </button>
        </div>
      </header>

      <div className="flex-1 min-h-0 flex">
        <Sidebar
          conversations={conversations}
          activeId={activeConversation?.id ?? ""}
          isOpenMobile={mobileSidebarOpen}
          onCloseMobile={() => setMobileSidebarOpen(false)}
          onSelectConversation={(id) => {
            stopSpeaking();
            setActiveId(id);
          }}
          onDeleteConversation={handleDeleteConversation}
          voice={voice}
          onChangeVoice={setVoice}
          darkMode={darkMode}
          onToggleDarkMode={() => setDarkMode((d) => !d)}
        />

        <main className="flex-1 min-w-0 flex flex-col h-full">
          <div className="flex-1 overflow-y-auto">
            {!activeConversation || activeConversation.messages.length === 0 ? (
              <EmptyWorkspace
                onSelectStarter={(prompt, mode) => {
                  if (mode === "agent") setWorkspaceOpen(true);
                  void sendMessage(prompt, mode);
                }}
              />
            ) : (
              <MessageList
                messages={activeConversation.messages}
                isStreaming={isStreaming}
                speakingMessageId={speakingMessageId}
                loadingAudioId={loadingAudioId}
                onSpeakMessage={(msg) => void speakMessage(msg)}
                onStopSpeaking={stopSpeaking}
                onRegenerateLast={() => void handleRegenerateLast()}
              />
            )}
            <div ref={scrollBottomRef} className="h-2" />
          </div>

          <Composer
            input={input}
            onChangeInput={setInput}
            mode={activeMode}
            onChangeMode={setModeForActive}
            depth={depth}
            onChangeDepth={setDepth}
            autoSpeak={autoSpeak}
            onToggleAutoSpeak={() => setAutoSpeak((v) => !v)}
            workspaceOpen={workspaceOpen}
            workspaceFileCount={workspaceFiles.length}
            onToggleWorkspace={() => setWorkspaceOpen((v) => !v)}
            attachment={attachment}
            onChangeAttachment={setAttachment}
            isStreaming={isStreaming}
            onSend={() => void sendMessage()}
            onStopStreaming={handleStopStreaming}
          />
        </main>

        {workspaceOpen && (
          <>
            <div className="hidden lg:block w-[420px] xl:w-[460px] shrink-0 h-full">
              <AgentWorkspacePanel
                files={workspaceFiles}
                previewEntry={previewEntry}
                previewNonce={previewNonce}
                terminalLogs={terminalLogs}
                activeTab={workspaceTab}
                onChangeTab={setWorkspaceTab}
                unityState={unityState}
                onCreateUnitySession={handleCreateUnitySession}
                onSendUnityCommand={handleSendUnityCommand}
                onSelectUnityObject={handleSelectUnityObject}
                onRefreshUnityScene={handleRefreshUnityScene}
                onToggleUnityActive={handleToggleUnityActive}
                onUpdateUnityTransform={handleUpdateUnityTransform}
                onAddUnityComponent={handleAddUnityComponent}
                onSearchUnityDocs={handleSearchUnityDocs}
                onClearUnityLogs={handleClearUnityLogs}
                onSelectPreviewEntry={(entry) => {
                  setPreviewEntry(entry);
                  setPreviewNonce((n) => n + 1);
                }}
                onRefreshPreview={() => setPreviewNonce((n) => n + 1)}
                onRefreshFiles={() => void refreshWorkspaceFiles()}
                onDeleteFile={(p) => void handleDeleteWorkspaceFile(p)}
                onResetWorkspace={() => void handleResetWorkspace()}
                onRunCommand={handleRunWorkspaceCommand}
                onClearTerminalLogs={handleClearTerminalLogs}
              />
            </div>

            <div className="fixed inset-0 z-40 lg:hidden flex justify-end">
              <div
                className="fixed inset-0 bg-slate-950/50"
                onClick={() => setWorkspaceOpen(false)}
                aria-hidden="true"
              />
              <div className="relative z-50 w-full max-w-md h-full shadow-xl">
                <AgentWorkspacePanel
                  files={workspaceFiles}
                  previewEntry={previewEntry}
                  previewNonce={previewNonce}
                  terminalLogs={terminalLogs}
                  activeTab={workspaceTab}
                  onChangeTab={setWorkspaceTab}
                  unityState={unityState}
                  onCreateUnitySession={handleCreateUnitySession}
                  onSendUnityCommand={handleSendUnityCommand}
                  onSelectUnityObject={handleSelectUnityObject}
                  onRefreshUnityScene={handleRefreshUnityScene}
                  onToggleUnityActive={handleToggleUnityActive}
                  onUpdateUnityTransform={handleUpdateUnityTransform}
                  onAddUnityComponent={handleAddUnityComponent}
                  onSearchUnityDocs={handleSearchUnityDocs}
                  onClearUnityLogs={handleClearUnityLogs}
                  onSelectPreviewEntry={(entry) => {
                    setPreviewEntry(entry);
                    setPreviewNonce((n) => n + 1);
                  }}
                  onRefreshPreview={() => setPreviewNonce((n) => n + 1)}
                  onRefreshFiles={() => void refreshWorkspaceFiles()}
                  onDeleteFile={(p) => void handleDeleteWorkspaceFile(p)}
                  onResetWorkspace={() => void handleResetWorkspace()}
                  onRunCommand={handleRunWorkspaceCommand}
                  onClearTerminalLogs={handleClearTerminalLogs}
                  onCloseMobile={() => setWorkspaceOpen(false)}
                />
              </div>
            </div>
          </>
        )}
      </div>

      <CapabilitiesDialog
        isOpen={capabilitiesOpen}
        onClose={() => setCapabilitiesOpen(false)}
      />
    </div>
  );
}
