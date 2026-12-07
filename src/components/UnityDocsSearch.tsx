import React, { useState } from "react";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import {
  BookOpen,
  Check,
  ChevronDown,
  ChevronRight,
  Copy,
  ExternalLink,
  Search,
  Send,
  X,
} from "lucide-react";
import type { UnityDocsResult, UnityDocsScope } from "../types";

interface UnityDocsSearchProps {
  hasSession: boolean;
  onSearchDocs: (query: string, scope: UnityDocsScope) => Promise<UnityDocsResult>;
  onUseInCommand: (promptText: string) => void;
}

const QUICK_TOPICS: Array<{ label: string; query: string }> = [
  { label: "NavMeshAgent", query: "NavMeshAgent.SetDestination" },
  { label: "Rigidbody.AddForce", query: "Rigidbody.AddForce ForceMode" },
  { label: "URP Lit Shader", query: "Universal Render Pipeline Lit material properties" },
  { label: "ParticleSystem", query: "ParticleSystem.MainModule scripting" },
];

function isSafeHttpUrl(rawUrl: string): boolean {
  try {
    const parsed = new URL(rawUrl);
    return parsed.protocol === "http:" || parsed.protocol === "https:";
  } catch {
    return false;
  }
}

function getHostnameLabel(rawUrl: string): string {
  try {
    return new URL(rawUrl).hostname.replace(/^www\./, "");
  } catch {
    return rawUrl;
  }
}

export function UnityDocsSearch({
  hasSession,
  onSearchDocs,
  onUseInCommand,
}: UnityDocsSearchProps) {
  const [expanded, setExpanded] = useState(false);
  const [query, setQuery] = useState("");
  const [scope, setScope] = useState<UnityDocsScope>("2022.3");
  const [searching, setSearching] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<UnityDocsResult | null>(null);
  const [copiedAnswer, setCopiedAnswer] = useState(false);

  const runSearch = async (overrideQuery?: string) => {
    const targetQuery = (overrideQuery ?? query).trim();
    if (!targetQuery || searching || !hasSession) return;
    if (overrideQuery) {
      setQuery(overrideQuery);
    }
    setExpanded(true);
    setSearching(true);
    setError(null);
    try {
      const data = await onSearchDocs(targetQuery, scope);
      setResult(data);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Failed to search official Unity documentation."
      );
    } finally {
      setSearching(false);
    }
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    void runSearch();
  };

  const handleCopyAnswer = async () => {
    if (!result?.answer) return;
    try {
      await navigator.clipboard.writeText(result.answer);
      setCopiedAnswer(true);
      window.setTimeout(() => setCopiedAnswer(false), 1800);
    } catch {
      // Ignore clipboard permission failures
    }
  };

  const handleUseInCommand = () => {
    if (!result) return;
    const summarySnippet = result.answer.slice(0, 700).trim();
    const cmdPrompt = `Using Unity ${result.scope === "2022.3" ? "2022.3 LTS" : "latest"} official docs for "${result.query}", implement this cleanly in my scene/scripts:\n\nReference notes:\n${summarySnippet}`;
    onUseInCommand(cmdPrompt);
  };

  const handleClear = () => {
    setResult(null);
    setError(null);
  };

  const safeSources = (result?.sources ?? []).filter((src) => isSafeHttpUrl(src.url));

  return (
    <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden">
      <button
        type="button"
        onClick={() => setExpanded((prev) => !prev)}
        aria-expanded={expanded}
        className="w-full px-3 py-2.5 flex items-center justify-between gap-2 bg-slate-50 dark:bg-slate-950/60 hover:bg-slate-100/80 dark:hover:bg-slate-900/80 transition-colors text-left cursor-pointer"
      >
        <div className="flex items-center gap-2 min-w-0">
          {expanded ? (
            <ChevronDown className="w-3.5 h-3.5 text-slate-500 dark:text-slate-400 shrink-0" />
          ) : (
            <ChevronRight className="w-3.5 h-3.5 text-slate-500 dark:text-slate-400 shrink-0" />
          )}
          <BookOpen className="w-3.5 h-3.5 text-blue-700 dark:text-blue-400 shrink-0" />
          <span className="text-xs font-semibold text-slate-900 dark:text-white truncate font-display">
            Official Unity Docs
          </span>
        </div>

        <div className="flex items-center gap-1.5 text-[11px] text-slate-500 dark:text-slate-400 whitespace-nowrap shrink-0">
          <span>{scope === "2022.3" ? "Unity 2022.3 LTS" : "All Versions"}</span>
          {result && (
            <>
              <span aria-hidden="true">·</span>
              <span className="tabular-nums">{safeSources.length} sources</span>
            </>
          )}
        </div>
      </button>

      {expanded && (
        <div className="p-3 border-t border-slate-200 dark:border-slate-800 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <span className="text-[11px] text-slate-500 dark:text-slate-400">
              Grounded Manual &amp; Scripting API lookup
            </span>
            <div
              role="group"
              aria-label="Unity documentation version scope"
              className="inline-flex items-center p-0.5 rounded-lg bg-slate-100 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 shrink-0"
            >
              <button
                type="button"
                onClick={() => setScope("2022.3")}
                className={`px-2 py-1 rounded-md text-[11px] font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  scope === "2022.3"
                    ? "bg-white dark:bg-slate-800 text-slate-900 dark:text-white shadow-xs"
                    : "text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white"
                }`}
              >
                2022.3 LTS
              </button>
              <button
                type="button"
                onClick={() => setScope("all")}
                className={`px-2 py-1 rounded-md text-[11px] font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  scope === "all"
                    ? "bg-white dark:bg-slate-800 text-slate-900 dark:text-white shadow-xs"
                    : "text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white"
                }`}
              >
                All Versions
              </button>
            </div>
          </div>

          <form onSubmit={handleSubmit} className="flex items-center gap-2">
            <div className="relative flex-1 min-w-0">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Search API or Manual (e.g. CharacterController.Move)..."
                aria-label="Search official Unity documentation"
                maxLength={400}
                className="w-full pl-8 pr-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-950 text-xs text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:border-blue-500"
              />
            </div>
            <button
              type="submit"
              disabled={!query.trim() || searching || !hasSession}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-blue-700 hover:bg-blue-800 disabled:opacity-50 text-white text-xs font-medium whitespace-nowrap shrink-0 cursor-pointer transition-colors"
            >
              <Search className="w-3 h-3" />
              <span>{searching ? "Searching..." : "Search"}</span>
            </button>
          </form>

          {!result && !searching && !error && (
            <div className="space-y-2">
              <p className="text-[11px] text-slate-500 dark:text-slate-400 leading-relaxed">
                Verify Unity C# signatures, Inspector properties, or URP/Physics docs before sending
                commands to your Editor.
              </p>
              <div className="flex flex-wrap items-center gap-1.5">
                {QUICK_TOPICS.map((topic) => (
                  <button
                    key={topic.label}
                    type="button"
                    disabled={!hasSession || searching}
                    onClick={() => void runSearch(topic.query)}
                    className="px-2 py-1 rounded-md border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 hover:bg-slate-100 dark:hover:bg-slate-800 text-[11px] font-medium text-slate-700 dark:text-slate-300 whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-50"
                  >
                    {topic.label}
                  </button>
                ))}
              </div>
            </div>
          )}

          {searching && (
            <div className="space-y-2 pt-1" aria-live="polite" aria-label="Searching Unity documentation">
              <div className="h-3.5 w-3/4 rounded bg-slate-200 dark:bg-slate-800 animate-pulse" />
              <div className="h-3 w-full rounded bg-slate-100 dark:bg-slate-800/70 animate-pulse" />
              <div className="h-3 w-5/6 rounded bg-slate-100 dark:bg-slate-800/70 animate-pulse" />
              <div className="h-14 w-full rounded-lg bg-slate-100 dark:bg-slate-950 animate-pulse" />
            </div>
          )}

          {error && !searching && (
            <div
              role="alert"
              className="p-2.5 rounded-lg border border-red-200 dark:border-red-900 bg-red-50 dark:bg-red-950/30 flex items-start justify-between gap-2 text-xs text-red-700 dark:text-red-300"
            >
              <span className="leading-relaxed">{error}</span>
              <button
                type="button"
                onClick={() => void runSearch()}
                className="px-2 py-1 rounded border border-red-200 dark:border-red-800 bg-white dark:bg-slate-900 hover:bg-red-100 dark:hover:bg-red-950 text-[11px] font-medium whitespace-nowrap shrink-0 cursor-pointer"
              >
                Retry
              </button>
            </div>
          )}

          {result && !searching && (
            <div className="space-y-3 pt-1 border-t border-slate-200 dark:border-slate-800">
              <div className="flex items-center justify-between gap-2 text-[11px] text-slate-500 dark:text-slate-400">
                <div className="flex items-center gap-1.5 min-w-0">
                  <span className="font-mono text-slate-700 dark:text-slate-300 truncate">
                    {result.query}
                  </span>
                  <span aria-hidden="true">·</span>
                  <span className="shrink-0">
                    {result.scope === "2022.3" ? "2022.3 LTS" : "All Versions"}
                  </span>
                </div>
                <span className="tabular-nums shrink-0">
                  {new Date(result.searchedAt).toLocaleTimeString()}
                </span>
              </div>

              <div className="text-xs leading-relaxed text-slate-700 dark:text-slate-300 space-y-2 max-h-64 overflow-y-auto pr-1">
                {result.answer ? (
                  <ReactMarkdown
                    remarkPlugins={[remarkGfm]}
                    components={{
                      p: ({ children }) => <p className="leading-relaxed mb-2 last:mb-0">{children}</p>,
                      h1: ({ children }) => (
                        <h4 className="text-xs font-semibold text-slate-900 dark:text-white mt-2 mb-1">
                          {children}
                        </h4>
                      ),
                      h2: ({ children }) => (
                        <h4 className="text-xs font-semibold text-slate-900 dark:text-white mt-2 mb-1">
                          {children}
                        </h4>
                      ),
                      h3: ({ children }) => (
                        <h4 className="text-xs font-semibold text-slate-900 dark:text-white mt-2 mb-1">
                          {children}
                        </h4>
                      ),
                      ul: ({ children }) => (
                        <ul className="list-disc list-inside space-y-1 mb-2">{children}</ul>
                      ),
                      ol: ({ children }) => (
                        <ol className="list-decimal list-inside space-y-1 mb-2">{children}</ol>
                      ),
                      pre: ({ children }) => (
                        <pre className="p-2.5 rounded-lg bg-slate-950 text-slate-100 font-mono text-[11px] leading-relaxed overflow-x-auto my-2">
                          {children}
                        </pre>
                      ),
                      code: ({ className, children }) => {
                        const isBlock = Boolean(className);
                        if (isBlock) {
                          return <code className="font-mono">{children}</code>;
                        }
                        return (
                          <code className="px-1 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-slate-900 dark:text-slate-100 font-mono text-[11px]">
                            {children}
                          </code>
                        );
                      },
                      a: ({ href, children }) => {
                        if (!href || !isSafeHttpUrl(href)) {
                          return <span>{children}</span>;
                        }
                        return (
                          <a
                            href={href}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="text-blue-700 dark:text-blue-400 underline underline-offset-2 hover:text-blue-800 dark:hover:text-blue-300"
                          >
                            {children}
                          </a>
                        );
                      },
                    }}
                  >
                    {result.answer}
                  </ReactMarkdown>
                ) : (
                  <p className="text-slate-500 dark:text-slate-400">
                    No documentation summary returned for this query.
                  </p>
                )}
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-100 dark:border-slate-800/80">
                <button
                  type="button"
                  onClick={handleUseInCommand}
                  className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-blue-700 hover:bg-blue-800 text-white text-[11px] font-medium whitespace-nowrap shrink-0 cursor-pointer transition-colors"
                >
                  <Send className="w-3 h-3" />
                  <span>Use in Unity Command</span>
                </button>

                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => void handleCopyAnswer()}
                    className="inline-flex items-center gap-1 px-2 py-1.5 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 hover:bg-slate-100 dark:hover:bg-slate-800 text-[11px] font-medium text-slate-700 dark:text-slate-300 whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    {copiedAnswer ? (
                      <Check className="w-3 h-3 text-emerald-500" />
                    ) : (
                      <Copy className="w-3 h-3" />
                    )}
                    <span>{copiedAnswer ? "Copied" : "Copy"}</span>
                  </button>

                  <button
                    type="button"
                    onClick={handleClear}
                    className="inline-flex items-center gap-1 px-2 py-1.5 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 hover:bg-slate-100 dark:hover:bg-slate-800 text-[11px] font-medium text-slate-600 dark:text-slate-400 whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    <X className="w-3 h-3" />
                    <span>Clear</span>
                  </button>
                </div>
              </div>

              {safeSources.length > 0 && (
                <div className="space-y-1.5 pt-2 border-t border-slate-100 dark:border-slate-800/80">
                  <h5 className="text-[11px] font-semibold text-slate-700 dark:text-slate-300">
                    Grounded Sources
                  </h5>
                  <ul className="space-y-1">
                    {safeSources.map((src) => (
                      <li key={src.url}>
                        <a
                          href={src.url}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="group flex items-center justify-between gap-2 py-1 text-xs text-slate-700 dark:text-slate-300 hover:text-blue-700 dark:hover:text-blue-400 transition-colors"
                        >
                          <div className="min-w-0 flex items-center gap-1.5">
                            <span className="truncate font-medium group-hover:underline underline-offset-2">
                              {src.title}
                            </span>
                            <span aria-hidden="true" className="text-slate-400 shrink-0">
                              ·
                            </span>
                            <span className="font-mono text-[11px] text-slate-500 dark:text-slate-400 shrink-0">
                              {getHostnameLabel(src.url)}
                            </span>
                            {src.isOfficialUnity && (
                              <>
                                <span aria-hidden="true" className="text-slate-400 shrink-0">
                                  ·
                                </span>
                                <span className="text-[11px] font-medium text-emerald-700 dark:text-emerald-400 shrink-0">
                                  Official Docs
                                </span>
                              </>
                            )}
                          </div>
                          <ExternalLink className="w-3 h-3 text-slate-400 group-hover:text-blue-600 dark:group-hover:text-blue-400 shrink-0" />
                        </a>
                      </li>
                    ))}
                  </ul>
                </div>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
