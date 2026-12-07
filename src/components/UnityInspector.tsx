import { useEffect, useMemo, useState } from "react";
import {
  CheckSquare,
  ChevronDown,
  ChevronRight,
  Crosshair,
  Plus,
  RotateCcw,
  SlidersHorizontal,
  Square,
} from "lucide-react";
import type {
  UnityComponentDetails,
  UnitySceneNode,
  UnitySelectedObjectDetails,
  UnityVec3,
} from "../types";

interface UnityInspectorProps {
  selectedObjectId: number;
  sceneNodes: UnitySceneNode[];
  selectedDetails: UnitySelectedObjectDetails | null;
  connected: boolean;
  onFocusObject: (node: UnitySceneNode) => Promise<void>;
  onToggleActive: (node: UnitySceneNode, nextActive: boolean) => Promise<void>;
  onUpdateTransform: (
    node: UnitySceneNode,
    position: UnityVec3,
    rotation: UnityVec3,
    scale: UnityVec3
  ) => Promise<void>;
  onAddComponent: (node: UnitySceneNode, componentName: string) => Promise<void>;
}

function findNodeById(nodes: UnitySceneNode[], id: number): UnitySceneNode | null {
  if (!id) return null;
  for (const node of nodes) {
    if (node.id === id) return node;
    const childMatch = findNodeById(node.children, id);
    if (childMatch) return childMatch;
  }
  return null;
}

function toFixedInput(n: number): string {
  return Number.isFinite(n) ? String(Number(n.toFixed(3))) : "0";
}

interface VecDraft {
  x: string;
  y: string;
  z: string;
}

function vecToDraft(v: UnityVec3): VecDraft {
  return {
    x: toFixedInput(v.x),
    y: toFixedInput(v.y),
    z: toFixedInput(v.z),
  };
}

function parseDraft(draft: VecDraft, fallback: UnityVec3): UnityVec3 {
  const px = Number(draft.x);
  const py = Number(draft.y);
  const pz = Number(draft.z);
  return {
    x: Number.isFinite(px) ? px : fallback.x,
    y: Number.isFinite(py) ? py : fallback.y,
    z: Number.isFinite(pz) ? pz : fallback.z,
  };
}

const COMMON_COMPONENTS = [
  "Rigidbody",
  "BoxCollider",
  "SphereCollider",
  "CapsuleCollider",
  "CharacterController",
  "AudioSource",
  "Light",
  "Camera",
  "ParticleSystem",
  "TrailRenderer",
  "Animator",
];

export default function UnityInspector({
  selectedObjectId,
  sceneNodes,
  selectedDetails,
  connected,
  onFocusObject,
  onToggleActive,
  onUpdateTransform,
  onAddComponent,
}: UnityInspectorProps) {
  const selectedNode = useMemo(
    () => findNodeById(sceneNodes, selectedObjectId),
    [sceneNodes, selectedObjectId]
  );

  const matchingDetails =
    selectedDetails && selectedDetails.id === selectedObjectId ? selectedDetails : null;

  const displayName = matchingDetails?.name ?? selectedNode?.name ?? "";
  const displayPath = matchingDetails?.path ?? selectedNode?.path ?? "";
  const displayActive = matchingDetails?.active ?? selectedNode?.active ?? true;
  const displayTag = matchingDetails?.tag ?? selectedNode?.tag ?? "Untagged";
  const displayLayer = matchingDetails?.layer ?? selectedNode?.layer ?? "Default";
  const displayStatic = matchingDetails?.isStatic ?? selectedNode?.isStatic ?? false;

  const basePosition = matchingDetails?.position ?? selectedNode?.position ?? { x: 0, y: 0, z: 0 };
  const baseRotation = matchingDetails?.rotation ?? selectedNode?.rotation ?? { x: 0, y: 0, z: 0 };
  const baseScale = matchingDetails?.scale ?? selectedNode?.scale ?? { x: 1, y: 1, z: 1 };

  const [posDraft, setPosDraft] = useState<VecDraft>(() => vecToDraft(basePosition));
  const [rotDraft, setRotDraft] = useState<VecDraft>(() => vecToDraft(baseRotation));
  const [scaleDraft, setScaleDraft] = useState<VecDraft>(() => vecToDraft(baseScale));
  const [transformDirty, setTransformDirty] = useState(false);

  const [collapsedComps, setCollapsedComps] = useState<Set<string>>(() => new Set());
  const [componentInput, setComponentInput] = useState("");
  const [busyAction, setBusyAction] = useState<"transform" | "active" | "component" | null>(null);
  const [inspectorStatus, setInspectorStatus] = useState<{ ok: boolean; text: string } | null>(null);

  useEffect(() => {
    setTransformDirty(false);
    setInspectorStatus(null);
    setPosDraft(vecToDraft(basePosition));
    setRotDraft(vecToDraft(baseRotation));
    setScaleDraft(vecToDraft(baseScale));
    // Sync only when selected object switches or fresh remote values arrive while not editing
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedObjectId]);

  useEffect(() => {
    if (!transformDirty && selectedNode) {
      setPosDraft(vecToDraft(basePosition));
      setRotDraft(vecToDraft(baseRotation));
      setScaleDraft(vecToDraft(baseScale));
    }
  }, [
    basePosition.x,
    basePosition.y,
    basePosition.z,
    baseRotation.x,
    baseRotation.y,
    baseRotation.z,
    baseScale.x,
    baseScale.y,
    baseScale.z,
    selectedNode,
    transformDirty,
  ]);

  const componentList: UnityComponentDetails[] = useMemo(() => {
    if (matchingDetails && matchingDetails.components.length > 0) {
      return matchingDetails.components.filter((c) => c.name !== "Transform");
    }
    if (!selectedNode) return [];
    return selectedNode.components
      .filter((name) => name !== "Transform")
      .map((name) => ({
        name,
        enabled: true,
        properties: [],
      }));
  }, [matchingDetails, selectedNode]);

  const toggleComponentFold = (key: string) => {
    setCollapsedComps((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  };

  const handleApplyTransform = async () => {
    if (!selectedNode || busyAction) return;
    setBusyAction("transform");
    setInspectorStatus(null);
    try {
      const nextPos = parseDraft(posDraft, basePosition);
      const nextRot = parseDraft(rotDraft, baseRotation);
      const nextScale = parseDraft(scaleDraft, baseScale);
      await onUpdateTransform(selectedNode, nextPos, nextRot, nextScale);
      setTransformDirty(false);
      setInspectorStatus({ ok: true, text: "Transform queued for Unity." });
    } catch (err) {
      setInspectorStatus({
        ok: false,
        text: err instanceof Error ? err.message : "Failed to update transform.",
      });
    } finally {
      setBusyAction(null);
    }
  };

  const handleResetTransform = async () => {
    if (!selectedNode || busyAction) return;
    const zero = { x: 0, y: 0, z: 0 };
    const one = { x: 1, y: 1, z: 1 };
    setPosDraft(vecToDraft(zero));
    setRotDraft(vecToDraft(zero));
    setScaleDraft(vecToDraft(one));
    setTransformDirty(false);
    setBusyAction("transform");
    setInspectorStatus(null);
    try {
      await onUpdateTransform(selectedNode, zero, zero, one);
      setInspectorStatus({ ok: true, text: "Reset transform queued for Unity." });
    } catch (err) {
      setInspectorStatus({
        ok: false,
        text: err instanceof Error ? err.message : "Failed to reset transform.",
      });
    } finally {
      setBusyAction(null);
    }
  };

  const handleToggleActive = async () => {
    if (!selectedNode || busyAction) return;
    setBusyAction("active");
    setInspectorStatus(null);
    try {
      await onToggleActive(selectedNode, !displayActive);
      setInspectorStatus({
        ok: true,
        text: `${!displayActive ? "Activate" : "Deactivate"} queued for Unity.`,
      });
    } catch (err) {
      setInspectorStatus({
        ok: false,
        text: err instanceof Error ? err.message : "Failed to toggle active state.",
      });
    } finally {
      setBusyAction(null);
    }
  };

  const handleAddComponentSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = componentInput.trim();
    if (!selectedNode || !trimmed || busyAction) return;
    setBusyAction("component");
    setInspectorStatus(null);
    try {
      await onAddComponent(selectedNode, trimmed);
      setComponentInput("");
      setInspectorStatus({ ok: true, text: `Add ${trimmed} queued for Unity.` });
    } catch (err) {
      setInspectorStatus({
        ok: false,
        text: err instanceof Error ? err.message : "Failed to add component.",
      });
    } finally {
      setBusyAction(null);
    }
  };

  return (
    <section
      aria-label="Unity Object Inspector"
      className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden"
    >
      <div className="px-3 py-2.5 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-2 bg-slate-50/70 dark:bg-slate-950/40">
        <div className="flex items-center gap-1.5 min-w-0">
          <SlidersHorizontal className="w-3.5 h-3.5 text-slate-500 dark:text-slate-400 shrink-0" />
          <h4 className="text-xs font-semibold text-slate-900 dark:text-white font-display">
            Inspector
          </h4>
        </div>
        {selectedNode && (
          <span className="text-[11px] font-mono text-slate-400 dark:text-slate-500 tabular-nums shrink-0">
            id {selectedObjectId}
          </span>
        )}
      </div>

      {!selectedNode ? (
        <div className="p-4 text-center space-y-1">
          <p className="text-xs font-medium text-slate-700 dark:text-slate-300">
            No GameObject selected
          </p>
          <p className="text-[11px] leading-relaxed text-slate-500 dark:text-slate-400">
            Click any object in the Scene Hierarchy above to inspect its Transform, properties, and components.
          </p>
        </div>
      ) : (
        <div className="divide-y divide-slate-200 dark:divide-slate-800">
          {/* Object Header & Metadata */}
          <div className="p-3 space-y-2">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 min-w-0">
                <button
                  type="button"
                  disabled={!connected || busyAction === "active"}
                  onClick={() => void handleToggleActive()}
                  title={displayActive ? "Disable GameObject" : "Enable GameObject"}
                  aria-label={displayActive ? "Disable GameObject" : "Enable GameObject"}
                  className="text-slate-600 dark:text-slate-300 hover:text-blue-700 dark:hover:text-blue-400 disabled:opacity-50 cursor-pointer shrink-0"
                >
                  {displayActive ? (
                    <CheckSquare className="w-4 h-4 text-blue-600 dark:text-blue-400" />
                  ) : (
                    <Square className="w-4 h-4" />
                  )}
                </button>
                <div className="min-w-0">
                  <div className="text-xs font-semibold text-slate-900 dark:text-white truncate">
                    {displayName}
                  </div>
                  <div className="text-[11px] font-mono text-slate-400 dark:text-slate-500 truncate">
                    {displayPath}
                  </div>
                </div>
              </div>

              <button
                type="button"
                disabled={!connected}
                onClick={() => void onFocusObject(selectedNode)}
                className="inline-flex items-center gap-1 px-2 py-1 rounded-md border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 hover:bg-slate-100 dark:hover:bg-slate-800 text-[11px] font-medium text-slate-700 dark:text-slate-300 whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-50"
              >
                <Crosshair className="w-3 h-3" />
                <span>Focus</span>
              </button>
            </div>

            <div className="flex flex-wrap items-center gap-1.5 text-[11px] text-slate-500 dark:text-slate-400">
              <span>Tag: {displayTag}</span>
              <span aria-hidden="true">·</span>
              <span>Layer: {displayLayer}</span>
              <span aria-hidden="true">·</span>
              <span>{displayStatic ? "Static" : "Dynamic"}</span>
            </div>
          </div>

          {/* Transform Section */}
          <div className="p-3 space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-semibold text-slate-800 dark:text-slate-200">
                Transform
              </span>
              <div className="flex items-center gap-1.5 shrink-0">
                <button
                  type="button"
                  disabled={!connected || busyAction === "transform"}
                  onClick={() => void handleResetTransform()}
                  title="Reset Transform"
                  className="inline-flex items-center gap-1 px-2 py-0.5 rounded border border-slate-200 dark:border-slate-800 text-[11px] text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-50 whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <RotateCcw className="w-2.5 h-2.5" />
                  <span>Reset</span>
                </button>
                <button
                  type="button"
                  disabled={!connected || !transformDirty || busyAction === "transform"}
                  onClick={() => void handleApplyTransform()}
                  className="px-2 py-0.5 rounded bg-blue-700 hover:bg-blue-800 disabled:opacity-45 text-white text-[11px] font-medium whitespace-nowrap shrink-0 cursor-pointer"
                >
                  {busyAction === "transform" ? "Saving..." : "Apply"}
                </button>
              </div>
            </div>

            <div className="space-y-1.5 text-[11px]">
              {(
                [
                  { label: "Position", draft: posDraft, setter: setPosDraft },
                  { label: "Rotation", draft: rotDraft, setter: setRotDraft },
                  { label: "Scale", draft: scaleDraft, setter: setScaleDraft },
                ] as const
              ).map((row) => (
                <div key={row.label} className="grid grid-cols-[64px_1fr_1fr_1fr] items-center gap-1.5">
                  <span className="text-slate-500 dark:text-slate-400 truncate">{row.label}</span>
                  {(["x", "y", "z"] as const).map((axis) => (
                    <label key={axis} className="flex items-center gap-1 min-w-0">
                      <span className="text-[10px] font-mono uppercase text-slate-400 shrink-0">
                        {axis}
                      </span>
                      <input
                        type="number"
                        step="0.1"
                        value={row.draft[axis]}
                        onChange={(e) => {
                          setTransformDirty(true);
                          const val = e.target.value;
                          row.setter((prev) => ({ ...prev, [axis]: val }));
                        }}
                        aria-label={`${row.label} ${axis.toUpperCase()}`}
                        className="w-full min-w-0 px-1.5 py-1 rounded border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 font-mono text-[11px] tabular-nums text-slate-900 dark:text-slate-100 focus:outline-none focus:border-blue-500"
                      />
                    </label>
                  ))}
                </div>
              ))}
            </div>
          </div>

          {/* Attached Components */}
          {componentList.map((comp, idx) => {
            const compKey = `${comp.name}-${idx}`;
            const isCollapsed = collapsedComps.has(compKey);
            return (
              <div key={compKey} className="bg-white dark:bg-slate-900">
                <button
                  type="button"
                  onClick={() => toggleComponentFold(compKey)}
                  className="w-full px-3 py-2 flex items-center justify-between gap-2 text-left hover:bg-slate-50 dark:hover:bg-slate-800/50 cursor-pointer"
                >
                  <div className="flex items-center gap-1.5 min-w-0">
                    {isCollapsed ? (
                      <ChevronRight className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                    ) : (
                      <ChevronDown className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                    )}
                    <span className="text-xs font-semibold text-slate-800 dark:text-slate-200 truncate">
                      {comp.name}
                    </span>
                  </div>
                  <span
                    className={`text-[11px] shrink-0 ${
                      comp.enabled
                        ? "text-emerald-600 dark:text-emerald-400"
                        : "text-slate-400 dark:text-slate-500"
                    }`}
                  >
                    {comp.enabled ? "Enabled" : "Disabled"}
                  </span>
                </button>

                {!isCollapsed && (
                  <div className="px-3 pb-2.5 space-y-1">
                    {comp.properties.length === 0 ? (
                      <p className="text-[11px] text-slate-400 dark:text-slate-500 pl-5">
                        {matchingDetails
                          ? "No exposed inspector fields."
                          : "Syncing live component fields from Unity..."}
                      </p>
                    ) : (
                      <div className="pl-5 divide-y divide-slate-100 dark:divide-slate-800/70">
                        {comp.properties.map((prop, pIdx) => {
                          const isColor =
                            prop.type === "Color" && /^#[0-9a-fA-F]{6,8}$/.test(prop.value);
                          return (
                            <div
                              key={`${prop.name}-${pIdx}`}
                              className="py-1 flex items-center justify-between gap-3 text-[11px]"
                            >
                              <span className="text-slate-500 dark:text-slate-400 truncate">
                                {prop.name}
                              </span>
                              <span className="inline-flex items-center gap-1.5 font-mono text-slate-800 dark:text-slate-200 truncate max-w-[56%] tabular-nums">
                                {isColor && (
                                  <span
                                    className="w-2.5 h-2.5 rounded-xs border border-slate-300 dark:border-slate-700 shrink-0"
                                    style={{ backgroundColor: prop.value.slice(0, 7) }}
                                    aria-hidden="true"
                                  />
                                )}
                                <span className="truncate">{prop.value || "—"}</span>
                              </span>
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </div>
                )}
              </div>
            );
          })}

          {/* Add Component Bar */}
          <form onSubmit={(e) => void handleAddComponentSubmit(e)} className="p-2.5 space-y-2 bg-slate-50/50 dark:bg-slate-950/30">
            <div className="flex items-center gap-1.5">
              <input
                type="text"
                list="unity-common-components"
                value={componentInput}
                onChange={(e) => setComponentInput(e.target.value)}
                placeholder="Add component (e.g. Rigidbody, BoxCollider)..."
                aria-label="Add Unity component name"
                className="flex-1 min-w-0 px-2.5 py-1 rounded-md border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-950 text-xs font-mono text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:border-blue-500"
              />
              <datalist id="unity-common-components">
                {COMMON_COMPONENTS.map((comp) => (
                  <option key={comp} value={comp} />
                ))}
              </datalist>
              <button
                type="submit"
                disabled={!connected || !componentInput.trim() || busyAction === "component"}
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 text-xs font-medium hover:opacity-90 disabled:opacity-45 whitespace-nowrap shrink-0 cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>Add</span>
              </button>
            </div>

            {inspectorStatus && (
              <p
                className={`text-[11px] ${
                  inspectorStatus.ok
                    ? "text-emerald-700 dark:text-emerald-400"
                    : "text-red-600 dark:text-red-400"
                }`}
              >
                {inspectorStatus.text}
              </p>
            )}
          </form>
        </div>
      )}
    </section>
  );
}
