import { useEffect, useRef, useState } from "react";
import {
  ArrowUp,
  ImagePlus,
  Loader2,
  Mic,
  PanelRight,
  Square,
  Volume2,
  VolumeX,
  X,
} from "lucide-react";
import type { AssistantMode, ImageAttachment, ThinkingDepth } from "../types";

interface ComposerProps {
  input: string;
  onChangeInput: (val: string) => void;
  mode: AssistantMode;
  onChangeMode: (mode: AssistantMode) => void;
  depth: ThinkingDepth;
  onChangeDepth: (depth: ThinkingDepth) => void;
  autoSpeak: boolean;
  onToggleAutoSpeak: () => void;
  workspaceOpen: boolean;
  workspaceFileCount: number;
  onToggleWorkspace: () => void;
  attachment: ImageAttachment | null;
  onChangeAttachment: (attachment: ImageAttachment | null) => void;
  isStreaming: boolean;
  onSend: () => void;
  onStopStreaming: () => void;
}

const MODE_OPTIONS: Array<{ id: AssistantMode; label: string }> = [
  { id: "chat", label: "Conversation" },
  { id: "solve", label: "Step-by-Step" },
  { id: "web", label: "Web Search" },
  { id: "agent", label: "CLI Agent" },
];

const DEPTH_OPTIONS: Array<{ id: ThinkingDepth; label: string }> = [
  { id: "low", label: "Quick" },
  { id: "medium", label: "Balanced" },
  { id: "high", label: "Deep" },
];

function fileToAttachment(file: File): Promise<ImageAttachment> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const result = String(reader.result || "");
      const commaIdx = result.indexOf(",");
      if (commaIdx === -1) {
        reject(new Error("Invalid image data"));
        return;
      }
      resolve({
        mimeType: file.type || "image/png",
        data: result.slice(commaIdx + 1),
        previewUrl: result,
        name: file.name || "image.png",
      });
    };
    reader.onerror = () => reject(new Error("Could not read file"));
    reader.readAsDataURL(file);
  });
}

function blobToBase64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const result = String(reader.result || "");
      const commaIdx = result.indexOf(",");
      if (commaIdx === -1) {
        reject(new Error("Failed to encode audio"));
        return;
      }
      resolve(result.slice(commaIdx + 1));
    };
    reader.onerror = () => reject(new Error("Could not read audio"));
    reader.readAsDataURL(blob);
  });
}

export default function Composer({
  input,
  onChangeInput,
  mode,
  onChangeMode,
  depth,
  onChangeDepth,
  autoSpeak,
  onToggleAutoSpeak,
  workspaceOpen,
  workspaceFileCount,
  onToggleWorkspace,
  attachment,
  onChangeAttachment,
  isStreaming,
  onSend,
  onStopStreaming,
}: ComposerProps) {
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const recorderRef = useRef<MediaRecorder | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const chunksRef = useRef<Blob[]>([]);

  const [isRecording, setIsRecording] = useState(false);
  const [isTranscribing, setIsTranscribing] = useState(false);
  const [recordSeconds, setRecordSeconds] = useState(0);
  const [voiceError, setVoiceError] = useState<string | null>(null);

  useEffect(() => {
    const el = textareaRef.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${Math.min(el.scrollHeight, 180)}px`;
  }, [input]);

  useEffect(() => {
    if (!isRecording) {
      setRecordSeconds(0);
      return;
    }
    const timer = window.setInterval(() => {
      setRecordSeconds((s) => s + 1);
    }, 1000);
    return () => window.clearInterval(timer);
  }, [isRecording]);

  useEffect(() => {
    return () => {
      if (recorderRef.current && recorderRef.current.state !== "inactive") {
        recorderRef.current.stop();
      }
      streamRef.current?.getTracks().forEach((t) => t.stop());
    };
  }, []);

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    if (!file.type.startsWith("image/")) {
      setVoiceError("Only image files (PNG, JPG, WebP) can be attached.");
      return;
    }
    try {
      setVoiceError(null);
      const next = await fileToAttachment(file);
      onChangeAttachment(next);
    } catch {
      setVoiceError("Could not read the selected image.");
    }
  };

  const handlePaste = async (e: React.ClipboardEvent<HTMLTextAreaElement>) => {
    const items = e.clipboardData?.items;
    if (!items) return;
    for (const item of Array.from(items)) {
      if (item.type.startsWith("image/")) {
        const file = item.getAsFile();
        if (file) {
          e.preventDefault();
          try {
            setVoiceError(null);
            const next = await fileToAttachment(file);
            onChangeAttachment(next);
          } catch {
            setVoiceError("Could not read pasted image.");
          }
          return;
        }
      }
    }
  };

  const startRecording = async () => {
    setVoiceError(null);
    if (!navigator.mediaDevices?.getUserMedia) {
      setVoiceError("Microphone recording is not supported in this browser.");
      return;
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      streamRef.current = stream;
      chunksRef.current = [];

      const mimeType = MediaRecorder.isTypeSupported("audio/webm;codecs=opus")
        ? "audio/webm;codecs=opus"
        : MediaRecorder.isTypeSupported("audio/webm")
          ? "audio/webm"
          : "";

      const recorder = mimeType
        ? new MediaRecorder(stream, { mimeType })
        : new MediaRecorder(stream);

      recorder.ondataavailable = (ev) => {
        if (ev.data.size > 0) {
          chunksRef.current.push(ev.data);
        }
      };

      recorder.onstop = async () => {
        stream.getTracks().forEach((t) => t.stop());
        streamRef.current = null;
        setIsRecording(false);

        const rawType = recorder.mimeType || "audio/webm";
        const cleanMime = rawType.split(";")[0] || "audio/webm";
        const blob = new Blob(chunksRef.current, { type: cleanMime });
        if (blob.size < 256) return;

        setIsTranscribing(true);
        try {
          const audioData = await blobToBase64(blob);
          const res = await fetch("/api/transcribe", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ audioData, mimeType: cleanMime }),
          });
          const data = (await res.json()) as { text?: string; error?: string };
          if (!res.ok) {
            throw new Error(data.error || "Could not transcribe audio.");
          }
          if (data.text) {
            const nextText = input.trim()
              ? `${input.trimEnd()} ${data.text}`
              : data.text;
            onChangeInput(nextText);
            textareaRef.current?.focus();
          }
        } catch (err) {
          setVoiceError(
            err instanceof Error ? err.message : "Voice transcription failed."
          );
        } finally {
          setIsTranscribing(false);
        }
      };

      recorderRef.current = recorder;
      recorder.start();
      setIsRecording(true);
    } catch {
      setVoiceError("Microphone permission denied or unavailable.");
    }
  };

  const stopRecording = () => {
    if (recorderRef.current && recorderRef.current.state !== "inactive") {
      recorderRef.current.stop();
    }
  };

  const canSend =
    (input.trim().length > 0 || Boolean(attachment)) &&
    !isStreaming &&
    !isRecording &&
    !isTranscribing;

  const handleKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      if (canSend) onSend();
    }
  };

  return (
    <div className="border-t border-slate-200 dark:border-slate-800 bg-white/95 dark:bg-slate-950/95 backdrop-blur-sm px-4 sm:px-6 py-3.5">
      <div className="max-w-3xl mx-auto space-y-2.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div
            className="inline-flex items-center p-0.5 rounded-lg bg-slate-100 dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800"
            role="group"
            aria-label="Assistant mode"
          >
            {MODE_OPTIONS.map((opt) => {
              const active = mode === opt.id;
              return (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => onChangeMode(opt.id)}
                  className={`px-2.5 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                    active
                      ? "bg-white dark:bg-slate-800 text-slate-900 dark:text-white shadow-xs"
                      : "text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white"
                  }`}
                >
                  {opt.label}
                </button>
              );
            })}
          </div>

          <div className="flex items-center gap-2 flex-wrap">
            <div
              className="inline-flex items-center p-0.5 rounded-lg bg-slate-100 dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800"
              role="group"
              aria-label="Reasoning depth"
            >
              {DEPTH_OPTIONS.map((opt) => {
                const active = depth === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => onChangeDepth(opt.id)}
                    className={`px-2.5 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                      active
                        ? "bg-white dark:bg-slate-800 text-slate-900 dark:text-white shadow-xs"
                        : "text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white"
                    }`}
                  >
                    {opt.label}
                  </button>
                );
              })}
            </div>

            <button
              type="button"
              onClick={onToggleAutoSpeak}
              aria-pressed={autoSpeak}
              className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-medium border transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                autoSpeak
                  ? "bg-blue-50 dark:bg-blue-950/60 border-blue-200 dark:border-blue-800 text-blue-700 dark:text-blue-300"
                  : "bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white"
              }`}
            >
              {autoSpeak ? (
                <Volume2 className="w-3.5 h-3.5" />
              ) : (
                <VolumeX className="w-3.5 h-3.5" />
              )}
              <span>Auto-Speak</span>
            </button>

            <button
              type="button"
              onClick={onToggleWorkspace}
              aria-pressed={workspaceOpen}
              className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-medium border transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                workspaceOpen
                  ? "bg-blue-50 dark:bg-blue-950/60 border-blue-200 dark:border-blue-800 text-blue-700 dark:text-blue-300"
                  : "bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white"
              }`}
            >
              <PanelRight className="w-3.5 h-3.5" />
              <span className="tabular-nums">
                Workspace{workspaceFileCount > 0 ? ` (${workspaceFileCount})` : ""}
              </span>
            </button>
          </div>
        </div>

        {voiceError && (
          <div className="flex items-center justify-between gap-2 px-3 py-2 rounded-lg bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-900/60 text-xs text-red-700 dark:text-red-300">
            <span>{voiceError}</span>
            <button
              type="button"
              onClick={() => setVoiceError(null)}
              aria-label="Dismiss error"
              className="p-0.5 hover:opacity-75 cursor-pointer"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        )}

        {attachment && (
          <div className="flex items-center gap-3 p-2 rounded-lg bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 w-fit max-w-full">
            <img
              src={attachment.previewUrl}
              alt={attachment.name}
              className="w-12 h-12 rounded object-cover border border-slate-200 dark:border-slate-700"
            />
            <div className="min-w-0 pr-1">
              <p className="text-xs font-medium text-slate-800 dark:text-slate-200 truncate max-w-[180px]">
                {attachment.name}
              </p>
              <p className="text-[11px] text-slate-500 dark:text-slate-400">
                Image attached
              </p>
            </div>
            <button
              type="button"
              onClick={() => onChangeAttachment(null)}
              aria-label="Remove attached image"
              className="p-1 rounded-md text-slate-400 hover:text-slate-900 dark:hover:text-white cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        )}

        <div className="flex items-end gap-2 rounded-xl bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 focus-within:border-blue-600 focus-within:ring-2 focus-within:ring-blue-600/20 p-2">
          <input
            ref={fileInputRef}
            type="file"
            accept="image/*"
            onChange={handleFileChange}
            className="hidden"
          />

          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            disabled={isStreaming}
            title="Attach problem image"
            aria-label="Attach image"
            className="p-2.5 rounded-lg text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white hover:bg-slate-200/60 dark:hover:bg-slate-800 transition-colors shrink-0 cursor-pointer disabled:opacity-50"
          >
            <ImagePlus className="w-4 h-4" />
          </button>

          <textarea
            ref={textareaRef}
            rows={1}
            value={input}
            onChange={(e) => onChangeInput(e.target.value)}
            onKeyDown={handleKeyDown}
            onPaste={handlePaste}
            placeholder={
              isRecording
                ? "Listening... click stop when finished"
                : isTranscribing
                  ? "Converting speech to text..."
                  : mode === "agent"
                    ? "CLI Agent ko task den — jaise 'ek 2D snake game banao' ya 'calculator app design karo'..."
                    : "Apna sawal likhen, code paste karen, ya Hindi / English mein baat karen..."
            }
            disabled={isRecording || isTranscribing}
            className="flex-1 bg-transparent py-2 px-1 text-[15px] leading-relaxed text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none resize-none max-h-[180px]"
          />

          <button
            type="button"
            onClick={isRecording ? stopRecording : startRecording}
            disabled={isStreaming || isTranscribing}
            aria-label={isRecording ? "Stop recording" : "Speak question"}
            className={`inline-flex items-center gap-1.5 px-2.5 py-2.5 rounded-lg text-xs font-medium transition-colors shrink-0 cursor-pointer disabled:opacity-50 ${
              isRecording
                ? "bg-red-600 text-white hover:bg-red-700"
                : "text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white hover:bg-slate-200/60 dark:hover:bg-slate-800"
            }`}
          >
            {isTranscribing ? (
              <Loader2 className="w-4 h-4 animate-spin text-blue-700 dark:text-blue-400" />
            ) : isRecording ? (
              <>
                <Square className="w-3.5 h-3.5" />
                <span className="tabular-nums">{recordSeconds}s</span>
              </>
            ) : (
              <Mic className="w-4 h-4" />
            )}
          </button>

          {isStreaming ? (
            <button
              type="button"
              onClick={onStopStreaming}
              aria-label="Stop response"
              className="inline-flex items-center gap-1.5 px-3.5 py-2.5 rounded-lg bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 text-xs font-medium hover:opacity-90 transition-opacity shrink-0 whitespace-nowrap cursor-pointer"
            >
              <Square className="w-3.5 h-3.5" />
              <span>Stop</span>
            </button>
          ) : (
            <button
              type="button"
              onClick={onSend}
              disabled={!canSend}
              aria-label="Send message"
              className="inline-flex items-center justify-center p-2.5 rounded-lg bg-blue-700 text-white hover:bg-blue-800 disabled:bg-slate-200 dark:disabled:bg-slate-800 disabled:text-slate-400 transition-colors shrink-0 cursor-pointer disabled:cursor-not-allowed"
            >
              <ArrowUp className="w-4 h-4" />
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
