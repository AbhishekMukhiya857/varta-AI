import { useMemo, useState } from "react";
import {
  Box,
  Camera,
  ChevronDown,
  ChevronRight,
  CircleDot,
  Flame,
  Layers,
  RefreshCw,
  Search,
  Sun,
  Volume2,
  X,
} from "lucide-react";
import type { UnitySceneNode } from "../types";

export type { UnitySceneNode };

interface UnitySceneTreeProps {
  sceneName: string;
  nodes: UnitySceneNode[];
  selectedObjectId: number;
  connected: boolean;
  selectingId: number | null;
  refreshingScene: boolean;
  onSelectNode: (node: UnitySceneNode) => void;
  onRefreshScene: () => void;
  onDownloadPlugin: () => void;
}

function countNodes(nodes: UnitySceneNode[]): number {
  let total = 0;
  for (const node of nodes) {
    total += 1 + countNodes(node.children);
  }
  return total;
}

function collectExpandableIds(nodes: UnitySceneNode[]): Set<number> {
  const ids = new Set<number>();
  const walk = (list: UnitySceneNode[]) => {
    for (const item of list) {
      if (item.children.length > 0) {
        ids.add(item.id);
        walk(item.children);
      }
    }
  };
  walk(nodes);
  return ids;
}

function filterTree(nodes: UnitySceneNode[], query: string): UnitySceneNode[] {
  const q = query.trim().toLowerCase();
  if (!q) return nodes;

  const filterList = (list: UnitySceneNode[]): UnitySceneNode[] => {
    const out: UnitySceneNode[] = [];
    for (const node of list) {
      const filteredChildren = filterList(node.children);
      const matchesSelf =
        node.name.toLowerCase().includes(q) ||
        node.path.toLowerCase().includes(q) ||
        node.tag.toLowerCase().includes(q) ||
        node.components.some((c) => c.toLowerCase().includes(q));
      if (matchesSelf || filteredChildren.length > 0) {
        out.push({
          ...node,
          children: filteredChildren,
        });
      }
    }
    return out;
  };

  return filterList(nodes);
}

function getNodeIcon(node: UnitySceneNode) {
  const set = new Set(node.components);
  if (set.has("Camera")) return Camera;
  if (set.has("Light")) return Sun;
  if (set.has("ParticleSystem")) return Flame;
  if (set.has("AudioSource")) return Volume2;
  if (set.has("MeshRenderer") || set.has("MeshFilter") || set.has("SkinnedMeshRenderer")) {
    return Box;
  }
  if (node.children.length > 0) return Layers;
  return CircleDot;
}

interface TreeRowProps {
  node: UnitySceneNode;
  depth: number;
  selectedObjectId: number;
  selectingId: number | null;
  collapsedIds: Set<number>;
  forceExpanded: boolean;
  onToggleExpand: (id: number) => void;
  onSelectNode: (node: UnitySceneNode) => void;
}

function TreeRow({
  node,
  depth,
  selectedObjectId,
  selectingId,
  collapsedIds,
  forceExpanded,
  onToggleExpand,
  onSelectNode,
}: TreeRowProps) {
  const hasChildren = node.children.length > 0;
  const isExpanded = forceExpanded || !collapsedIds.has(node.id);
  const isSelected = node.id === selectedObjectId;
  const isSelecting = node.id === selectingId;
  const Icon = getNodeIcon(node);

  const primaryComponent =
    node.components.find((c) => c !== "Transform" && c !== "RectTransform") ??
    node.components[0] ??
    "";

  return (
    <div role="treeitem" aria-expanded={hasChildren ? isExpanded : undefined} aria-selected={isSelected}>
      <div
        style={{ paddingLeft: `${depth * 14 + 6}px` }}
        className={`group flex items-center justify-between gap-1.5 pr-2.5 py-1 text-xs transition-colors ${
          isSelected
            ? "bg-blue-50 dark:bg-blue-950/60 text-blue-800 dark:text-blue-200 font-medium"
            : "text-slate-800 dark:text-slate-200 hover:bg-slate-100/80 dark:hover:bg-slate-800/60"
        }`}
      >
        <div className="flex items-center gap-1 min-w-0 flex-1">
          {hasChildren ? (
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                onToggleExpand(node.id);
              }}
              aria-label={isExpanded ? `Collapse ${node.name}` : `Expand ${node.name}`}
              className="w-4 h-4 inline-flex items-center justify-center rounded text-slate-400 hover:text-slate-800 dark:hover:text-white shrink-0 cursor-pointer"
            >
              {isExpanded ? (
                <ChevronDown className="w-3.5 h-3.5" />
              ) : (
                <ChevronRight className="w-3.5 h-3.5" />
              )}
            </button>
          ) : (
            <span className="w-4 h-4 shrink-0" aria-hidden="true" />
          )}

          <button
            type="button"
            onClick={() => onSelectNode(node)}
            className="flex items-center gap-1.5 min-w-0 flex-1 text-left py-0.5 cursor-pointer"
          >
            <Icon
              className={`w-3.5 h-3.5 shrink-0 ${
                isSelected
                  ? "text-blue-600 dark:text-blue-400"
                  : "text-slate-400 dark:text-slate-500"
              }`}
            />
            <span className={`truncate ${!node.active ? "opacity-55 italic" : ""}`}>
              {node.name}
            </span>
          </button>
        </div>

        <span className="text-[11px] font-mono text-slate-400 dark:text-slate-500 shrink-0 tabular-nums">
          {isSelecting ? "selecting..." : primaryComponent}
        </span>
      </div>

      {hasChildren && isExpanded && (
        <div role="group">
          {node.children.map((child) => (
            <TreeRow
              key={child.id}
              node={child}
              depth={depth + 1}
              selectedObjectId={selectedObjectId}
              selectingId={selectingId}
              collapsedIds={collapsedIds}
              forceExpanded={forceExpanded}
              onToggleExpand={onToggleExpand}
              onSelectNode={onSelectNode}
            />
          ))}
        </div>
      )}
    </div>
  );
}

export default function UnitySceneTree({
  sceneName,
  nodes,
  selectedObjectId,
  connected,
  selectingId,
  refreshingScene,
  onSelectNode,
  onRefreshScene,
  onDownloadPlugin,
}: UnitySceneTreeProps) {
  const [searchQuery, setSearchQuery] = useState("");
  const [collapsedIds, setCollapsedIds] = useState<Set<number>>(() => new Set());

  const totalCount = useMemo(() => countNodes(nodes), [nodes]);
  const filteredNodes = useMemo(() => filterTree(nodes, searchQuery), [nodes, searchQuery]);

  const allExpandableIds = useMemo(() => collectExpandableIds(nodes), [nodes]);
  const isAnyExpanded =
    allExpandableIds.size > 0 && collapsedIds.size < allExpandableIds.size;

  const toggleExpand = (id: number) => {
    setCollapsedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const handleToggleAll = () => {
    if (isAnyExpanded) {
      setCollapsedIds(new Set(allExpandableIds));
    } else {
      setCollapsedIds(new Set());
    }
  };

  return (
    <section
      aria-label="Unity Scene Hierarchy"
      className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden"
    >
      <div className="px-3 py-2.5 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-2 bg-slate-50/70 dark:bg-slate-950/40">
        <div className="min-w-0">
          <h4 className="text-xs font-semibold text-slate-900 dark:text-white font-display">
            Scene Hierarchy
          </h4>
          <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate tabular-nums">
            {sceneName || "Active Scene"}
            <span aria-hidden="true"> · </span>
            {totalCount} {totalCount === 1 ? "object" : "objects"}
          </p>
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          {allExpandableIds.size > 0 && (
            <button
              type="button"
              onClick={handleToggleAll}
              className="px-2 py-1 rounded-md border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 hover:bg-slate-100 dark:hover:bg-slate-800 text-[11px] font-medium text-slate-700 dark:text-slate-300 whitespace-nowrap shrink-0 cursor-pointer"
            >
              {isAnyExpanded ? "Collapse" : "Expand"}
            </button>
          )}
          <button
            type="button"
            disabled={!connected || refreshingScene}
            onClick={onRefreshScene}
            title="Sync scene hierarchy from Unity"
            aria-label="Sync scene hierarchy from Unity"
            className="inline-flex items-center gap-1 px-2 py-1 rounded-md border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 hover:bg-slate-100 dark:hover:bg-slate-800 text-[11px] font-medium text-slate-700 dark:text-slate-300 whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-50"
          >
            <RefreshCw className={`w-3 h-3 ${refreshingScene ? "animate-spin" : ""}`} />
            <span>Sync</span>
          </button>
        </div>
      </div>

      {nodes.length > 0 && (
        <div className="px-2.5 py-2 border-b border-slate-100 dark:border-slate-800/80 flex items-center gap-1.5">
          <Search className="w-3.5 h-3.5 text-slate-400 shrink-0" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Filter by name, tag, or component..."
            aria-label="Filter scene hierarchy"
            className="flex-1 min-w-0 bg-transparent text-xs text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none"
          />
          {searchQuery && (
            <button
              type="button"
              onClick={() => setSearchQuery("")}
              aria-label="Clear filter"
              className="p-0.5 text-slate-400 hover:text-slate-700 dark:hover:text-white cursor-pointer shrink-0"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          )}
        </div>
      )}

      {nodes.length === 0 ? (
        <div className="p-4 text-center space-y-2.5">
          <p className="text-xs leading-relaxed text-slate-500 dark:text-slate-400">
            {connected
              ? "Unity Live Link is connected. Click Sync to fetch your active scene objects."
              : "No scene tree synced yet. Place VartaUnityAgent.cs in Assets/Editor/ and start Web Live Link in Unity 2022.3."}
          </p>
          {connected ? (
            <button
              type="button"
              disabled={refreshingScene}
              onClick={onRefreshScene}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-blue-700 hover:bg-blue-800 text-white text-xs font-medium whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-50"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              <span>Fetch Scene Tree</span>
            </button>
          ) : (
            <button
              type="button"
              onClick={onDownloadPlugin}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 hover:bg-slate-100 dark:hover:bg-slate-800 text-xs font-medium text-slate-700 dark:text-slate-300 whitespace-nowrap shrink-0 cursor-pointer"
            >
              <span>Download Plugin</span>
            </button>
          )}
        </div>
      ) : filteredNodes.length === 0 ? (
        <div className="p-4 text-center text-xs text-slate-500 dark:text-slate-400">
          No objects match &quot;{searchQuery}&quot;.
        </div>
      ) : (
        <div
          role="tree"
          aria-label="Unity GameObject Hierarchy"
          className="max-h-60 overflow-y-auto py-1 divide-y divide-slate-100/60 dark:divide-slate-800/40"
        >
          {filteredNodes.map((node) => (
            <TreeRow
              key={node.id}
              node={node}
              depth={0}
              selectedObjectId={selectedObjectId}
              selectingId={selectingId}
              collapsedIds={collapsedIds}
              forceExpanded={searchQuery.trim().length > 0}
              onToggleExpand={toggleExpand}
              onSelectNode={onSelectNode}
            />
          ))}
        </div>
      )}
    </section>
  );
}
