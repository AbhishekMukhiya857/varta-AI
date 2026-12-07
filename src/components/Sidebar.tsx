import { useMemo, useState } from "react";
import { MessageSquare, Moon, Search, Sun, Trash2, Volume2, X } from "lucide-react";
import type { Conversation, VoiceName } from "../types";

interface SidebarProps {
  conversations: Conversation[];
  activeId: string;
  isOpenMobile: boolean;
  onCloseMobile: () => void;
  onSelectConversation: (id: string) => void;
  onDeleteConversation: (id: string) => void;
  voice: VoiceName;
  onChangeVoice: (voice: VoiceName) => void;
  darkMode: boolean;
  onToggleDarkMode: () => void;
}

const VOICES: Array<{ name: VoiceName; note: string }> = [
  { name: "Kore", note: "Clear & warm" },
  { name: "Zephyr", note: "Bright & crisp" },
  { name: "Puck", note: "Conversational" },
  { name: "Charon", note: "Calm & deep" },
  { name: "Fenrir", note: "Focused" },
];

function formatRelativeTime(timestamp: number): string {
  const diffMs = Date.now() - timestamp;
  const diffMin = Math.floor(diffMs / 60000);
  if (diffMin < 1) return "Just now";
  if (diffMin < 60) return `${diffMin}m ago`;
  const diffHr = Math.floor(diffMin / 60);
  if (diffHr < 24) return `${diffHr}h ago`;
  const date = new Date(timestamp);
  return date.toLocaleDateString(undefined, { month: "short", day: "numeric" });
}

export default function Sidebar({
  conversations,
  activeId,
  isOpenMobile,
  onCloseMobile,
  onSelectConversation,
  onDeleteConversation,
  voice,
  onChangeVoice,
  darkMode,
  onToggleDarkMode,
}: SidebarProps) {
  const [query, setQuery] = useState("");

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    const sorted = [...conversations].sort((a, b) => b.updatedAt - a.updatedAt);
    if (!q) return sorted;
    return sorted.filter(
      (c) =>
        c.title.toLowerCase().includes(q) ||
        c.messages.some((m) => m.text.toLowerCase().includes(q))
    );
  }, [conversations, query]);

  const sidebarContent = (
    <div className="flex flex-col h-full bg-white dark:bg-slate-900 border-r border-slate-200 dark:border-slate-800 text-slate-900 dark:text-slate-100">
      <div className="p-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-2 md:hidden">
        <span className="font-display font-semibold text-base">Conversations</span>
        <button
          type="button"
          onClick={onCloseMobile}
          className="p-2 rounded-lg text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white cursor-pointer"
          aria-label="Close sidebar"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      <div className="p-3.5 border-b border-slate-200/80 dark:border-slate-800">
        <label className="relative block">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search threads..."
            aria-label="Search conversations"
            className="w-full pl-9 pr-3 py-2 text-sm rounded-lg bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-600/30 focus:border-blue-600"
          />
        </label>
      </div>

      <div className="flex-1 overflow-y-auto p-2.5 space-y-1">
        {filtered.length === 0 ? (
          <div className="px-3 py-8 text-center text-xs text-slate-500 dark:text-slate-400">
            {query ? "No matching conversations." : "Your conversations will appear here."}
          </div>
        ) : (
          filtered.map((conv) => {
            const isActive = conv.id === activeId;
            return (
              <div
                key={conv.id}
                className={`group flex items-center justify-between gap-2 rounded-lg px-3 py-2.5 transition-colors ${
                  isActive
                    ? "bg-slate-100 dark:bg-slate-800 text-slate-900 dark:text-white"
                    : "text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800/50"
                }`}
              >
                <button
                  type="button"
                  onClick={() => {
                    onSelectConversation(conv.id);
                    onCloseMobile();
                  }}
                  className="flex-1 min-w-0 text-left cursor-pointer"
                >
                  <div className="flex items-center gap-2">
                    <MessageSquare className="w-3.5 h-3.5 shrink-0 text-slate-400" />
                    <span className="text-sm font-medium truncate">{conv.title}</span>
                  </div>
                  <div className="mt-0.5 pl-5.5 flex items-center gap-1.5 text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
                    <span>{conv.messages.length} msgs</span>
                    <span aria-hidden="true">·</span>
                    <span>{formatRelativeTime(conv.updatedAt)}</span>
                  </div>
                </button>
                {conversations.length > 1 && (
                  <button
                    type="button"
                    onClick={() => onDeleteConversation(conv.id)}
                    aria-label={`Delete ${conv.title}`}
                    className="p-1.5 rounded-md text-slate-400 hover:text-red-600 dark:hover:text-red-400 opacity-0 group-hover:opacity-100 focus:opacity-100 transition-opacity cursor-pointer shrink-0"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>
            );
          })
        )}
      </div>

      <div className="p-3.5 border-t border-slate-200 dark:border-slate-800 space-y-3">
        <div className="space-y-1.5">
          <label
            htmlFor="voice-select"
            className="flex items-center gap-1.5 text-xs font-medium text-slate-600 dark:text-slate-400"
          >
            <Volume2 className="w-3.5 h-3.5" />
            <span>Reply Voice</span>
          </label>
          <select
            id="voice-select"
            value={voice}
            onChange={(e) => onChangeVoice(e.target.value as VoiceName)}
            className="w-full px-2.5 py-2 text-xs rounded-lg bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-slate-800 dark:text-slate-200 focus:outline-none focus:ring-2 focus:ring-blue-600/30 cursor-pointer"
          >
            {VOICES.map((v) => (
              <option key={v.name} value={v.name}>
                {v.name} — {v.note}
              </option>
            ))}
          </select>
        </div>

        <button
          type="button"
          onClick={onToggleDarkMode}
          className="w-full flex items-center justify-between px-3 py-2 rounded-lg text-xs font-medium border border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
        >
          <span>{darkMode ? "Light Appearance" : "Dark Appearance"}</span>
          {darkMode ? <Sun className="w-3.5 h-3.5" /> : <Moon className="w-3.5 h-3.5" />}
        </button>
      </div>
    </div>
  );

  return (
    <>
      <aside className="hidden md:block w-[264px] shrink-0 h-full">{sidebarContent}</aside>

      {isOpenMobile && (
        <div className="fixed inset-0 z-40 md:hidden flex">
          <div
            className="fixed inset-0 bg-slate-950/50"
            onClick={onCloseMobile}
            aria-hidden="true"
          />
          <aside className="relative z-50 w-[280px] max-w-[85vw] h-full shadow-xl">
            {sidebarContent}
          </aside>
        </div>
      )}
    </>
  );
}
