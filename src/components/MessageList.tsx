import { useState } from "react";
import {
  AlertCircle,
  Check,
  ChevronDown,
  ChevronRight,
  Copy,
  ExternalLink,
  Loader2,
  RotateCcw,
  Square,
  Terminal,
  Volume2,
} from "lucide-react";
import type { AgentStep, AssistantMode, ChatMessage } from "../types";
import MarkdownRenderer from "./MarkdownRenderer";

interface MessageListProps {
  messages: ChatMessage[];
  isStreaming: boolean;
  speakingMessageId: string | null;
  loadingAudioId: string | null;
  onSpeakMessage: (message: ChatMessage) => void;
  onStopSpeaking: () => void;
  onRegenerateLast: () => void;
}

const MODE_LABEL: Record<AssistantMode, string> = {
  chat: "Conversation",
  solve: "Step-by-Step Solver",
  web: "Web Grounded",
  agent: "CLI Agent",
};

function formatTime(ts: number): string {
  return new Date(ts).toLocaleTimeString([], {
    hour: "2-digit",
    minute: "2-digit",
  });
}

function AgentStepsList({ steps }: { steps: AgentStep[] }) {
  const [expandedId, setExpandedId] = useState<string | null>(null);

  return (
    <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950/70 divide-y divide-slate-200/80 dark:divide-slate-800/80">
      {steps.map((step) => {
        const isExpanded = expandedId === step.id;
        return (
          <div key={step.id} className="px-3 py-2 text-xs">
            <button
              type="button"
              onClick={() =>
                step.output ? setExpandedId(isExpanded ? null : step.id) : undefined
              }
              className={`w-full flex items-center justify-between gap-2 text-left ${
                step.output ? "cursor-pointer" : "cursor-default"
              }`}
            >
              <div className="flex items-center gap-2 min-w-0">
                {step.status === "running" ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin text-blue-700 dark:text-blue-400 shrink-0" />
                ) : step.status === "error" ? (
                  <AlertCircle className="w-3.5 h-3.5 text-red-600 dark:text-red-400 shrink-0" />
                ) : (
                  <Terminal className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400 shrink-0" />
                )}
                <span className="font-mono text-slate-800 dark:text-slate-200 truncate">
                  {step.summary}
                </span>
              </div>
              <div className="flex items-center gap-1.5 shrink-0 text-[11px] text-slate-500 dark:text-slate-400">
                <span>
                  {step.status === "running"
                    ? "Running"
                    : step.status === "error"
                      ? "Error"
                      : "Done"}
                </span>
                {step.output &&
                  (isExpanded ? (
                    <ChevronDown className="w-3.5 h-3.5" />
                  ) : (
                    <ChevronRight className="w-3.5 h-3.5" />
                  ))}
              </div>
            </button>
            {isExpanded && step.output && (
              <pre className="mt-2 p-2.5 rounded bg-slate-900 text-slate-200 font-mono text-[11px] leading-relaxed overflow-x-auto whitespace-pre-wrap break-words">
                {step.output}
              </pre>
            )}
          </div>
        );
      })}
    </div>
  );
}

export default function MessageList({
  messages,
  isStreaming,
  speakingMessageId,
  loadingAudioId,
  onSpeakMessage,
  onStopSpeaking,
  onRegenerateLast,
}: MessageListProps) {
  const [copiedId, setCopiedId] = useState<string | null>(null);

  const handleCopy = async (id: string, text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedId(id);
      window.setTimeout(() => setCopiedId((prev) => (prev === id ? null : prev)), 1800);
    } catch {
      // Clipboard unavailable
    }
  };

  return (
    <div className="max-w-3xl mx-auto px-4 sm:px-6 py-6 space-y-6">
      {messages.map((msg, idx) => {
        const isLast = idx === messages.length - 1;
        const isUser = msg.role === "user";

        if (isUser) {
          return (
            <div key={msg.id} className="flex justify-end">
              <div className="max-w-[85%] sm:max-w-[75%] space-y-2 rounded-2xl rounded-tr-sm px-4 py-3 bg-slate-900 dark:bg-slate-800 text-white">
                {msg.image && (
                  <div className="overflow-hidden rounded-lg border border-slate-700 bg-slate-950">
                    <img
                      src={`data:${msg.image.mimeType};base64,${msg.image.data}`}
                      alt={msg.image.name || "Uploaded problem image"}
                      referrerPolicy="no-referrer"
                      className="max-h-64 w-auto object-contain"
                    />
                  </div>
                )}
                {msg.text && (
                  <p className="text-[15px] leading-relaxed whitespace-pre-wrap break-words">
                    {msg.text}
                  </p>
                )}
                <div className="text-[11px] text-slate-400 text-right tabular-nums">
                  {formatTime(msg.createdAt)}
                </div>
              </div>
            </div>
          );
        }

        const isThisSpeaking = speakingMessageId === msg.id;
        const isThisLoadingAudio = loadingAudioId === msg.id;
        const hasSteps = Boolean(msg.agentSteps && msg.agentSteps.length > 0);
        const showStreamingWaiting =
          isStreaming && isLast && !msg.text && !msg.error && !hasSteps;

        return (
          <article
            key={msg.id}
            className="rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-4 sm:p-5 space-y-3"
          >
            <div className="flex items-center justify-between gap-3 text-xs text-slate-500 dark:text-slate-400">
              <div className="flex items-center gap-2 min-w-0">
                <span className="font-semibold text-slate-900 dark:text-white">Varta</span>
                <span aria-hidden="true">·</span>
                <span className="truncate">{MODE_LABEL[msg.mode ?? "chat"]}</span>
              </div>
              <span className="tabular-nums shrink-0">{formatTime(msg.createdAt)}</span>
            </div>

            {hasSteps && msg.agentSteps && <AgentStepsList steps={msg.agentSteps} />}

            {msg.error ? (
              <div className="flex items-start gap-2.5 rounded-lg border border-red-200 dark:border-red-900/60 bg-red-50 dark:bg-red-950/40 px-3.5 py-3 text-sm text-red-700 dark:text-red-300">
                <AlertCircle className="w-4 h-4 mt-0.5 shrink-0" />
                <span>{msg.error}</span>
              </div>
            ) : showStreamingWaiting ? (
              <div className="flex items-center gap-2.5 py-2 text-sm text-slate-500 dark:text-slate-400">
                <Loader2 className="w-4 h-4 animate-spin text-blue-700 dark:text-blue-400" />
                <span>
                  {msg.mode === "agent"
                    ? "Planning workspace actions..."
                    : "Thinking through your question..."}
                </span>
              </div>
            ) : msg.text ? (
              <MarkdownRenderer content={msg.text} />
            ) : null}

            {msg.sources && msg.sources.length > 0 && (
              <div className="pt-3 border-t border-slate-100 dark:border-slate-800 space-y-1.5">
                <p className="text-xs font-medium text-slate-500 dark:text-slate-400">
                  Web Sources
                </p>
                <div className="flex flex-wrap gap-x-4 gap-y-1.5">
                  {msg.sources.map((src) => (
                    <a
                      key={src.url}
                      href={src.url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1 text-xs text-blue-700 dark:text-blue-400 hover:underline max-w-[260px]"
                    >
                      <span className="truncate">{src.title}</span>
                      <ExternalLink className="w-3 h-3 shrink-0" />
                    </a>
                  ))}
                </div>
              </div>
            )}

            {!(isStreaming && isLast) && (msg.text || msg.error) && (
              <div className="pt-2 border-t border-slate-100 dark:border-slate-800 flex items-center flex-wrap gap-2">
                {msg.text && (
                  <>
                    <button
                      type="button"
                      onClick={() => handleCopy(msg.id, msg.text)}
                      className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-medium text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                    >
                      {copiedId === msg.id ? (
                        <Check className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
                      ) : (
                        <Copy className="w-3.5 h-3.5" />
                      )}
                      <span>{copiedId === msg.id ? "Copied" : "Copy"}</span>
                    </button>

                    <button
                      type="button"
                      onClick={() =>
                        isThisSpeaking ? onStopSpeaking() : onSpeakMessage(msg)
                      }
                      disabled={isThisLoadingAudio}
                      className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-medium text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-60"
                    >
                      {isThisLoadingAudio ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin text-blue-700 dark:text-blue-400" />
                      ) : isThisSpeaking ? (
                        <Square className="w-3.5 h-3.5 text-blue-700 dark:text-blue-400" />
                      ) : (
                        <Volume2 className="w-3.5 h-3.5" />
                      )}
                      <span>
                        {isThisLoadingAudio
                          ? "Preparing audio..."
                          : isThisSpeaking
                            ? "Stop audio"
                            : "Listen"}
                      </span>
                    </button>
                  </>
                )}

                {isLast && (
                  <button
                    type="button"
                    onClick={onRegenerateLast}
                    className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-medium text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    <RotateCcw className="w-3.5 h-3.5" />
                    <span>Try again</span>
                  </button>
                )}
              </div>
            )}
          </article>
        );
      })}
    </div>
  );
}
