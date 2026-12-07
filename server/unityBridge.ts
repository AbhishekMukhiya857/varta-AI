import crypto from "crypto";
import { Type, type GoogleGenAI, type Schema } from "@google/genai";

export interface UnityVec3 {
  x: number;
  y: number;
  z: number;
}

export interface UnityAction {
  type:
    | "create_primitive"
    | "create_empty"
    | "create_light"
    | "create_camera"
    | "create_particle_vfx"
    | "set_transform"
    | "add_component"
    | "create_material"
    | "create_script"
    | "create_prefab"
    | "save_scene"
    | "enter_play_mode"
    | "delete_object"
    | "select_object"
    | "set_active"
    | "refresh_scene"
    | "log_message";
  name: string;
  targetName: string;
  objectPath: string;
  instanceId: number;
  parentName: string;
  primitiveType: string;
  lightType: string;
  componentName: string;
  assetPath: string;
  attachTo: string;
  colorHex: string;
  emissionHex: string;
  metallic: number;
  smoothness: number;
  intensity: number;
  fieldOfView: number;
  startSpeed: number;
  startSize: number;
  rateOverTime: number;
  duration: number;
  play: boolean;
  code: string;
  message: string;
  position: UnityVec3;
  rotation: UnityVec3;
  scale: UnityVec3;
}

export interface UnityFlatSceneNode {
  id: number;
  parentId: number;
  name: string;
  path: string;
  active: boolean;
  tag: string;
  layer: string;
  isStatic: boolean;
  position: UnityVec3;
  rotation: UnityVec3;
  scale: UnityVec3;
  components: string[];
}

export interface UnityHierarchyNode {
  id: number;
  name: string;
  path: string;
  active: boolean;
  tag: string;
  layer: string;
  isStatic: boolean;
  position: UnityVec3;
  rotation: UnityVec3;
  scale: UnityVec3;
  components: string[];
  children: UnityHierarchyNode[];
}

export interface UnityInspectorProperty {
  name: string;
  value: string;
  type: string;
}

export interface UnityComponentDetails {
  name: string;
  enabled: boolean;
  properties: UnityInspectorProperty[];
}

export interface UnitySelectedObjectDetails {
  id: number;
  name: string;
  path: string;
  active: boolean;
  tag: string;
  layer: string;
  isStatic: boolean;
  position: UnityVec3;
  rotation: UnityVec3;
  scale: UnityVec3;
  components: UnityComponentDetails[];
}

export interface UnitySceneSnapshot {
  sceneName: string;
  selectedId: number;
  nodes: UnityFlatSceneNode[];
  selectedDetails?: UnitySelectedObjectDetails | null;
}

export interface UnityPlanResponse {
  summary: string;
  actions: UnityAction[];
}

export interface UnitySessionLog {
  id: string;
  timestamp: number;
  summary: string;
  logs: string[];
  ok: boolean;
}

export interface UnityBridgeSession {
  sessionId: string;
  tokenHash: string;
  createdAt: number;
  lastPollAt: number | null;
  sceneName: string;
  selectedObjectId: number;
  selectedObjectDetails: UnitySelectedObjectDetails | null;
  sceneHierarchy: string;
  sceneNodes: UnityHierarchyNode[];
  pendingPlans: Array<{ id: string; prompt: string; plan: UnityPlanResponse }>;
  reports: UnitySessionLog[];
}

const sessions = new Map<string, UnityBridgeSession>();

function hashToken(token: string): string {
  return crypto.createHash("sha256").update(token).digest("hex");
}

export function createUnitySession(): { sessionId: string; bridgeToken: string } {
  // Prune stale sessions older than 24 hours
  const cutoff = Date.now() - 24 * 60 * 60 * 1000;
  for (const [id, sess] of sessions.entries()) {
    if (sess.createdAt < cutoff) sessions.delete(id);
  }

  const sessionId = crypto.randomBytes(6).toString("hex");
  const bridgeToken = crypto.randomBytes(18).toString("hex");
  sessions.set(sessionId, {
    sessionId,
    tokenHash: hashToken(bridgeToken),
    createdAt: Date.now(),
    lastPollAt: null,
    sceneName: "",
    selectedObjectId: 0,
    selectedObjectDetails: null,
    sceneHierarchy: "",
    sceneNodes: [],
    pendingPlans: [],
    reports: [],
  });
  return { sessionId, bridgeToken };
}

function sanitizeVec3(raw: unknown, fallback: UnityVec3): UnityVec3 {
  if (!raw || typeof raw !== "object") return fallback;
  const v = raw as Partial<UnityVec3>;
  return {
    x: typeof v.x === "number" && Number.isFinite(v.x) ? Number(v.x.toFixed(3)) : fallback.x,
    y: typeof v.y === "number" && Number.isFinite(v.y) ? Number(v.y.toFixed(3)) : fallback.y,
    z: typeof v.z === "number" && Number.isFinite(v.z) ? Number(v.z.toFixed(3)) : fallback.z,
  };
}

export function buildHierarchyTree(flatNodes: UnityFlatSceneNode[]): UnityHierarchyNode[] {
  const byId = new Map<number, UnityHierarchyNode>();
  const roots: UnityHierarchyNode[] = [];

  for (const raw of flatNodes.slice(0, 600)) {
    if (!raw || typeof raw.id !== "number") continue;
    const node: UnityHierarchyNode = {
      id: raw.id,
      name: String(raw.name || "GameObject").slice(0, 120),
      path: String(raw.path || raw.name || "GameObject").slice(0, 300),
      active: raw.active !== false,
      tag: String(raw.tag || "Untagged").slice(0, 64),
      layer: String(raw.layer || "Default").slice(0, 64),
      isStatic: Boolean(raw.isStatic),
      position: sanitizeVec3(raw.position, { x: 0, y: 0, z: 0 }),
      rotation: sanitizeVec3(raw.rotation, { x: 0, y: 0, z: 0 }),
      scale: sanitizeVec3(raw.scale, { x: 1, y: 1, z: 1 }),
      components: Array.isArray(raw.components)
        ? raw.components.slice(0, 24).map((c) => String(c).slice(0, 80))
        : [],
      children: [],
    };
    byId.set(raw.id, node);
  }

  for (const raw of flatNodes.slice(0, 600)) {
    if (!raw || typeof raw.id !== "number") continue;
    const node = byId.get(raw.id);
    if (!node) continue;
    const parent = raw.parentId ? byId.get(raw.parentId) : undefined;
    if (parent && parent !== node) {
      parent.children.push(node);
    } else {
      roots.push(node);
    }
  }

  return roots;
}

export function applySceneSnapshotToSession(
  session: UnityBridgeSession,
  snapshot: unknown
): void {
  if (!snapshot || typeof snapshot !== "object") return;
  const data = snapshot as Partial<UnitySceneSnapshot>;
  if (typeof data.sceneName === "string") {
    session.sceneName = data.sceneName.slice(0, 120);
  }
  if (typeof data.selectedId === "number" && Number.isFinite(data.selectedId)) {
    session.selectedObjectId = data.selectedId;
    if (data.selectedId === 0) {
      session.selectedObjectDetails = null;
    }
  }
  if (Array.isArray(data.nodes)) {
    session.sceneNodes = buildHierarchyTree(data.nodes);
  }
  if (data.selectedDetails && typeof data.selectedDetails === "object" && data.selectedDetails.id) {
    const det = data.selectedDetails;
    session.selectedObjectDetails = {
      id: typeof det.id === "number" ? det.id : 0,
      name: String(det.name || "GameObject").slice(0, 120),
      path: String(det.path || det.name || "GameObject").slice(0, 300),
      active: det.active !== false,
      tag: String(det.tag || "Untagged").slice(0, 64),
      layer: String(det.layer || "Default").slice(0, 64),
      isStatic: Boolean(det.isStatic),
      position: sanitizeVec3(det.position, { x: 0, y: 0, z: 0 }),
      rotation: sanitizeVec3(det.rotation, { x: 0, y: 0, z: 0 }),
      scale: sanitizeVec3(det.scale, { x: 1, y: 1, z: 1 }),
      components: Array.isArray(det.components)
        ? det.components.slice(0, 24).map((comp) => ({
            name: String(comp?.name || "Component").slice(0, 80),
            enabled: comp?.enabled !== false,
            properties: Array.isArray(comp?.properties)
              ? comp.properties.slice(0, 20).map((p) => ({
                  name: String(p?.name || "").slice(0, 80),
                  value: String(p?.value ?? "").slice(0, 240),
                  type: String(p?.type || "string").slice(0, 32),
                }))
              : [],
          }))
        : [],
    };
  }
}

export function createZeroActionDefaults(): Omit<UnityAction, "type"> {
  return {
    name: "",
    targetName: "",
    objectPath: "",
    instanceId: 0,
    parentName: "",
    primitiveType: "",
    lightType: "",
    componentName: "",
    assetPath: "",
    attachTo: "",
    colorHex: "",
    emissionHex: "",
    metallic: 0,
    smoothness: 0,
    intensity: 0,
    fieldOfView: 0,
    startSpeed: 0,
    startSize: 0,
    rateOverTime: 0,
    duration: 0,
    play: false,
    code: "",
    message: "",
    position: { x: 0, y: 0, z: 0 },
    rotation: { x: 0, y: 0, z: 0 },
    scale: { x: 1, y: 1, z: 1 },
  };
}

export function verifyUnitySession(sessionId: string, token: string): UnityBridgeSession | null {
  if (!sessionId || !token || !/^[a-f0-9]{8,32}$/i.test(sessionId)) {
    return null;
  }
  const session = sessions.get(sessionId);
  if (!session) return null;

  const incomingHash = Buffer.from(hashToken(token), "hex");
  const expectedHash = Buffer.from(session.tokenHash, "hex");
  if (incomingHash.length !== expectedHash.length) return null;
  if (!crypto.timingSafeEqual(incomingHash, expectedHash)) return null;
  return session;
}

const VEC3_SCHEMA: Schema = {
  type: Type.OBJECT,
  properties: {
    x: { type: Type.NUMBER },
    y: { type: Type.NUMBER },
    z: { type: Type.NUMBER },
  },
  required: ["x", "y", "z"],
};

export const UNITY_PLAN_SCHEMA: Schema = {
  type: Type.OBJECT,
  properties: {
    summary: {
      type: Type.STRING,
      description: "Short plain-language summary of what this Unity action plan builds or modifies (in user's language).",
    },
    actions: {
      type: Type.ARRAY,
      items: {
        type: Type.OBJECT,
        properties: {
          type: {
            type: Type.STRING,
            description:
              "One of: create_primitive, create_empty, create_light, create_camera, create_particle_vfx, set_transform, add_component, create_material, create_script, create_prefab, save_scene, enter_play_mode, delete_object, select_object, refresh_scene, log_message",
          },
          name: { type: Type.STRING, description: "Name for newly created GameObject." },
          targetName: { type: Type.STRING, description: "Existing GameObject name to modify, select, assign material, or delete." },
          objectPath: { type: Type.STRING, description: "Optional full hierarchy path like Parent/Child for exact lookup." },
          instanceId: { type: Type.NUMBER, description: "Optional Unity InstanceID (0 if selecting by name/path)." },
          parentName: { type: Type.STRING, description: "Optional parent GameObject name (empty string if root)." },
          primitiveType: { type: Type.STRING, description: "For create_primitive: Cube, Sphere, Capsule, Cylinder, Plane, or Quad." },
          lightType: { type: Type.STRING, description: "For create_light: Directional, Point, or Spot." },
          componentName: { type: Type.STRING, description: "For add_component: e.g. Rigidbody, BoxCollider, CharacterController, AudioSource, or script class name." },
          assetPath: { type: Type.STRING, description: "Unity asset path starting with Assets/, e.g. Assets/Scripts/PlayerController.cs, Assets/Materials/Hero.mat, Assets/Prefabs/Hero.prefab, Assets/Scenes/Arena.unity." },
          attachTo: { type: Type.STRING, description: "For create_script: optional existing GameObject name to attach the script to after compilation." },
          colorHex: { type: Type.STRING, description: "Hex color like #2563EB or #FFFFFF." },
          emissionHex: { type: Type.STRING, description: "Optional emission hex color like #000000 or #38BDF8." },
          metallic: { type: Type.NUMBER, description: "0.0 to 1.0" },
          smoothness: { type: Type.NUMBER, description: "0.0 to 1.0" },
          intensity: { type: Type.NUMBER, description: "Light intensity (e.g. 1.2)." },
          fieldOfView: { type: Type.NUMBER, description: "Camera FOV (e.g. 60)." },
          startSpeed: { type: Type.NUMBER, description: "Particle start speed (e.g. 4)." },
          startSize: { type: Type.NUMBER, description: "Particle start size (e.g. 0.25)." },
          rateOverTime: { type: Type.NUMBER, description: "Particle emission rate (e.g. 30)." },
          duration: { type: Type.NUMBER, description: "Particle duration in seconds (e.g. 5)." },
          play: { type: Type.BOOLEAN, description: "For enter_play_mode: true to enter Play mode, false to exit." },
          code: { type: Type.STRING, description: "For create_script: complete valid Unity 2022.3 C# script matching the class name in assetPath." },
          message: { type: Type.STRING, description: "For log_message: status log text." },
          position: VEC3_SCHEMA,
          rotation: VEC3_SCHEMA,
          scale: VEC3_SCHEMA,
        },
        required: [
          "type",
          "name",
          "targetName",
          "objectPath",
          "instanceId",
          "parentName",
          "primitiveType",
          "lightType",
          "componentName",
          "assetPath",
          "attachTo",
          "colorHex",
          "emissionHex",
          "metallic",
          "smoothness",
          "intensity",
          "fieldOfView",
          "startSpeed",
          "startSize",
          "rateOverTime",
          "duration",
          "play",
          "code",
          "message",
          "position",
          "rotation",
          "scale",
        ],
      },
    },
  },
  required: ["summary", "actions"],
};

export async function generateUnityActionPlan(
  ai: GoogleGenAI,
  prompt: string,
  sceneHierarchy = "",
  isTransient: (err: unknown) => boolean = () => false
): Promise<UnityPlanResponse> {
  const systemInstruction =
    "You are Varta Unity 2022.3 Autonomous Editor Agent. " +
    "Convert the user's request (in Hindi, Hinglish, or English) into a complete, ordered list of Unity Editor actions that build or modify their Unity 2022.3 LTS scene, scripts, materials, lighting, VFX, prefabs, and play state. " +
    "Rules: " +
    "1) Always fill every field in each action object (use '' for unused strings, 0 for unused numbers, false for unused booleans, {x:0,y:0,z:0} for position/rotation, and {x:1,y:1,z:1} for scale unless scaling). " +
    "2) For create_script, the C# class name MUST exactly match the filename in assetPath (e.g. Assets/Scripts/PlayerController.cs -> public class PlayerController : MonoBehaviour). Use Unity 2022.3 compatible C# (using UnityEngine;). Never use unsafe/external packages. " +
    "3) Always create objects BEFORE assigning materials, adding components, or creating prefabs from them. " +
    "4) Keep assetPath strictly inside Assets/ (e.g. Assets/Scripts/..., Assets/Materials/..., Assets/Prefabs/..., Assets/Scenes/...). " +
    "5) Only use enter_play_mode(play: true) if the user explicitly asks to run/play/test the game.";

  const fullPrompt = sceneHierarchy
    ? `Current Unity Scene Hierarchy:\n${sceneHierarchy}\n\nUser Command:\n${prompt}`
    : `User Command:\n${prompt}`;

  const models = ["gemini-4-hydrogen", "gemini-3.5-flash", "gemini-3.5-flash-lite"];
  let lastErr: unknown;

  for (const model of models) {
    try {
      const response = await ai.models.generateContent({
        model,
        contents: fullPrompt,
        config: {
          systemInstruction,
          responseMimeType: "application/json",
          responseSchema: UNITY_PLAN_SCHEMA,
        },
      });
      const parsed = JSON.parse((response.text ?? "{}").trim()) as UnityPlanResponse;
      if (!parsed || !Array.isArray(parsed.actions)) {
        throw new Error("Unity planner returned an invalid action plan.");
      }
      return parsed;
    } catch (err) {
      lastErr = err;
      if (!isTransient(err)) throw err;
    }
  }
  throw lastErr || new Error("Could not generate Unity action plan.");
}

export function buildUnityEditorPluginScript(defaultServerUrl: string, defaultSessionId = "", defaultToken = ""): string {
  const safeUrl = defaultServerUrl.replace(/"/g, "");
  const safeSession = defaultSessionId.replace(/"/g, "");
  const safeToken = defaultToken.replace(/"/g, "");

  return `// Varta Unity 2022.3 LTS Autonomous AI Agent Plugin
// Place this file at: Assets/Editor/VartaUnityAgent.cs
// Open in Unity: Window -> Varta AI Agent

using System;
using System.Collections;
using System.Collections.Generic;
using System.IO;
using System.Reflection;
using System.Text;
using UnityEditor;
using UnityEditor.SceneManagement;
using UnityEngine;
using UnityEngine.Networking;

namespace VartaUnityBridge
{
    [Serializable]
    public class Vec3Data
    {
        public float x;
        public float y;
        public float z;
        public Vector3 ToVector3() => new Vector3(x, y, z);
    }

    [Serializable]
    public class UnityActionData
    {
        public string type;
        public string name;
        public string targetName;
        public string objectPath;
        public int instanceId;
        public string parentName;
        public string primitiveType;
        public string lightType;
        public string componentName;
        public string assetPath;
        public string attachTo;
        public string colorHex;
        public string emissionHex;
        public float metallic;
        public float smoothness;
        public float intensity;
        public float fieldOfView;
        public float startSpeed;
        public float startSize;
        public float rateOverTime;
        public float duration;
        public bool play;
        public string code;
        public string message;
        public Vec3Data position;
        public Vec3Data rotation;
        public Vec3Data scale;
    }

    [Serializable]
    public class UnityPlanData
    {
        public string summary;
        public UnityActionData[] actions;
    }

    [Serializable]
    public class FlatSceneNode
    {
        public int id;
        public int parentId;
        public string name;
        public string path;
        public bool active;
        public string tag;
        public string layer;
        public bool isStatic;
        public Vec3Data position;
        public Vec3Data rotation;
        public Vec3Data scale;
        public string[] components;
    }

    [Serializable]
    public class InspectorPropertyData
    {
        public string name;
        public string value;
        public string type;
    }

    [Serializable]
    public class ComponentInspectorData
    {
        public string name;
        public bool enabled;
        public InspectorPropertyData[] properties;
    }

    [Serializable]
    public class SelectedObjectData
    {
        public int id;
        public string name;
        public string path;
        public bool active;
        public string tag;
        public string layer;
        public bool isStatic;
        public Vec3Data position;
        public Vec3Data rotation;
        public Vec3Data scale;
        public ComponentInspectorData[] components;
    }

    [Serializable]
    public class SceneSnapshotData
    {
        public string sceneName;
        public int selectedId;
        public FlatSceneNode[] nodes;
        public SelectedObjectData selectedDetails;
    }

    [Serializable]
    public class PendingAttachItem
    {
        public string targetName;
        public string className;
    }

    [Serializable]
    public class PendingState
    {
        public List<UnityActionData> remainingActions = new List<UnityActionData>();
        public List<PendingAttachItem> pendingAttachments = new List<PendingAttachItem>();
        public string activeBatchId = "";
        public string summary = "";
    }

    [Serializable]
    public class PollPlanWrapper
    {
        public string id;
        public string prompt;
        public UnityPlanData plan;
    }

    [Serializable]
    public class PollRequestBody
    {
        public string sessionId;
        public string sceneHierarchy;
        public SceneSnapshotData sceneSnapshot;
    }

    [Serializable]
    public class PollResponse
    {
        public PollPlanWrapper[] plans;
        public string error;
    }

    [Serializable]
    public class PlanRequestBody
    {
        public string sessionId;
        public string prompt;
        public string sceneSummary;
    }

    [Serializable]
    public class ReportBody
    {
        public string sessionId;
        public string summary;
        public bool ok;
        public string[] logs;
        public string sceneHierarchy;
        public SceneSnapshotData sceneSnapshot;
    }

    [InitializeOnLoad]
    public static class VartaDomainResume
    {
        private const string StateKey = "Varta_Pending_State";

        static VartaDomainResume()
        {
            EditorApplication.delayCall += ResumeAfterCompile;
        }

        public static void SaveState(PendingState state)
        {
            SessionState.SetString(StateKey, JsonUtility.ToJson(state));
        }

        public static PendingState LoadState()
        {
            string raw = SessionState.GetString(StateKey, "");
            if (string.IsNullOrEmpty(raw)) return null;
            return JsonUtility.FromJson<PendingState>(raw);
        }

        public static void ClearState()
        {
            SessionState.EraseString(StateKey);
        }

        private static void ResumeAfterCompile()
        {
            if (EditorApplication.isCompiling || EditorApplication.isUpdating)
            {
                EditorApplication.delayCall += ResumeAfterCompile;
                return;
            }

            PendingState state = LoadState();
            if (state == null) return;

            ClearState();
            List<string> logs = new List<string>();

            foreach (PendingAttachItem item in state.pendingAttachments)
            {
                if (AttachScriptByClassName(item.targetName, item.className, out string msg))
                    logs.Add("[OK] " + msg);
                else
                    logs.Add("[WARN] " + msg);
            }

            if (state.remainingActions != null && state.remainingActions.Count > 0)
            {
                VartaActionExecutor.ExecuteBatch(state.summary, state.remainingActions.ToArray(), logs);
            }

            if (!string.IsNullOrEmpty(state.activeBatchId))
            {
                VartaUnityAgentWindow.SendReportIfConfigured(state.summary, true, logs.ToArray());
            }
        }

        public static bool AttachScriptByClassName(string targetName, string className, out string message)
        {
            GameObject go = GameObject.Find(targetName);
            if (go == null)
            {
                message = "Target GameObject not found: " + targetName;
                return false;
            }

            Type scriptType = FindTypeInAssemblies(className);
            if (scriptType == null)
            {
                message = "Compiled script type not found yet: " + className;
                return false;
            }

            if (go.GetComponent(scriptType) == null)
            {
                Undo.AddComponent(go, scriptType);
            }
            message = "Attached " + className + " to " + targetName;
            return true;
        }

        public static Type FindTypeInAssemblies(string typeName)
        {
            if (string.IsNullOrEmpty(typeName)) return null;
            foreach (Assembly asm in AppDomain.CurrentDomain.GetAssemblies())
            {
                Type t = asm.GetType(typeName);
                if (t != null) return t;
                Type[] types;
                try
                {
                    types = asm.GetTypes();
                }
                catch (ReflectionTypeLoadException ex)
                {
                    types = ex.Types;
                }
                if (types == null) continue;
                foreach (Type candidate in types)
                {
                    if (candidate != null && candidate.Name == typeName && typeof(Component).IsAssignableFrom(candidate))
                        return candidate;
                }
            }
            return null;
        }
    }

    public static class VartaActionExecutor
    {
        public static void ExecuteBatch(string summary, UnityActionData[] actions, List<string> logs, string batchId = "")
        {
            if (actions == null || actions.Length == 0)
            {
                logs.Add("[INFO] No actions in plan.");
                return;
            }

            for (int i = 0; i < actions.Length; i++)
            {
                UnityActionData act = actions[i];
                if (act == null) continue;

                try
                {
                    if (act.type == "create_script")
                    {
                        string path = ValidateAssetPath(act.assetPath, ".cs");
                        EnsureFolderForAsset(path);
                        File.WriteAllText(path, act.code ?? "", Encoding.UTF8);
                        logs.Add("[OK] Wrote script: " + path);

                        PendingState pending = new PendingState
                        {
                            summary = summary ?? "",
                            activeBatchId = batchId ?? "",
                            remainingActions = new List<UnityActionData>()
                        };

                        for (int j = i + 1; j < actions.Length; j++)
                        {
                            pending.remainingActions.Add(actions[j]);
                        }

                        if (!string.IsNullOrEmpty(act.attachTo))
                        {
                            string className = Path.GetFileNameWithoutExtension(path);
                            pending.pendingAttachments.Add(new PendingAttachItem
                            {
                                targetName = act.attachTo,
                                className = className
                            });
                        }

                        VartaDomainResume.SaveState(pending);
                        AssetDatabase.Refresh();
                        return; // Wait for Unity domain reload to resume remaining actions
                    }

                    string result = ExecuteSingle(act);
                    logs.Add("[OK] " + result);
                }
                catch (Exception ex)
                {
                    logs.Add("[ERR] " + act.type + ": " + ex.Message);
                }
            }
        }

        private static string ExecuteSingle(UnityActionData act)
        {
            switch (act.type)
            {
                case "create_primitive":
                {
                    PrimitiveType pType = PrimitiveType.Cube;
                    if (!string.IsNullOrEmpty(act.primitiveType))
                        Enum.TryParse(act.primitiveType, true, out pType);
                    GameObject go = GameObject.CreatePrimitive(pType);
                    go.name = string.IsNullOrEmpty(act.name) ? pType.ToString() : act.name;
                    Undo.RegisterCreatedObjectUndo(go, "Varta Create " + go.name);
                    ApplyParentAndTransform(go, act);
                    return "Created primitive " + go.name;
                }

                case "create_empty":
                {
                    GameObject go = new GameObject(string.IsNullOrEmpty(act.name) ? "GameObject" : act.name);
                    Undo.RegisterCreatedObjectUndo(go, "Varta Create " + go.name);
                    ApplyParentAndTransform(go, act);
                    return "Created empty " + go.name;
                }

                case "create_light":
                {
                    GameObject go = new GameObject(string.IsNullOrEmpty(act.name) ? "Varta Light" : act.name);
                    Undo.RegisterCreatedObjectUndo(go, "Varta Create Light");
                    Light light = go.AddComponent<Light>();
                    LightType lType = LightType.Directional;
                    if (!string.IsNullOrEmpty(act.lightType))
                        Enum.TryParse(act.lightType, true, out lType);
                    light.type = lType;
                    light.intensity = act.intensity > 0 ? act.intensity : 1.2f;
                    if (ColorUtility.TryParseHtmlString(act.colorHex, out Color col))
                        light.color = col;
                    light.shadows = LightShadows.Soft;
                    ApplyParentAndTransform(go, act);
                    return "Created light " + go.name;
                }

                case "create_camera":
                {
                    GameObject go = new GameObject(string.IsNullOrEmpty(act.name) ? "Varta Camera" : act.name);
                    Undo.RegisterCreatedObjectUndo(go, "Varta Create Camera");
                    Camera cam = go.AddComponent<Camera>();
                    cam.fieldOfView = act.fieldOfView > 5 ? act.fieldOfView : 60f;
                    go.tag = "MainCamera";
                    ApplyParentAndTransform(go, act);
                    return "Created camera " + go.name;
                }

                case "create_particle_vfx":
                {
                    GameObject go = new GameObject(string.IsNullOrEmpty(act.name) ? "Varta VFX" : act.name);
                    Undo.RegisterCreatedObjectUndo(go, "Varta Create VFX");
                    ParticleSystem ps = go.AddComponent<ParticleSystem>();
                    var main = ps.main;
                    main.duration = act.duration > 0 ? act.duration : 5f;
                    main.startSpeed = act.startSpeed > 0 ? act.startSpeed : 4f;
                    main.startSize = act.startSize > 0 ? act.startSize : 0.25f;
                    if (ColorUtility.TryParseHtmlString(act.colorHex, out Color pCol))
                        main.startColor = pCol;
                    var emission = ps.emission;
                    emission.rateOverTime = act.rateOverTime > 0 ? act.rateOverTime : 30f;
                    ApplyParentAndTransform(go, act);
                    return "Created ParticleSystem VFX " + go.name;
                }

                case "set_transform":
                {
                    GameObject go = FindObjectForAction(act);
                    if (go == null) throw new Exception("GameObject not found: " + (string.IsNullOrEmpty(act.objectPath) ? act.targetName : act.objectPath));
                    Undo.RecordObject(go.transform, "Varta Transform");
                    if (act.position != null) go.transform.localPosition = act.position.ToVector3();
                    if (act.rotation != null) go.transform.localEulerAngles = act.rotation.ToVector3();
                    if (act.scale != null && act.scale.ToVector3() != Vector3.zero)
                        go.transform.localScale = act.scale.ToVector3();
                    return "Updated transform on " + go.name;
                }

                case "add_component":
                {
                    GameObject go = FindObjectForAction(act);
                    if (go == null) throw new Exception("GameObject not found: " + (string.IsNullOrEmpty(act.objectPath) ? act.targetName : act.objectPath));
                    Type compType = VartaDomainResume.FindTypeInAssemblies(act.componentName);
                    if (compType == null)
                        throw new Exception("Component type not found: " + act.componentName);
                    if (go.GetComponent(compType) == null)
                        Undo.AddComponent(go, compType);
                    return "Added " + compType.Name + " to " + go.name;
                }

                case "create_material":
                {
                    string path = ValidateAssetPath(act.assetPath, ".mat");
                    EnsureFolderForAsset(path);
                    Shader shader = Shader.Find("Universal Render Pipeline/Lit");
                    if (shader == null) shader = Shader.Find("Standard");
                    Material mat = new Material(shader);
                    if (ColorUtility.TryParseHtmlString(act.colorHex, out Color baseCol))
                    {
                        mat.color = baseCol;
                        if (mat.HasProperty("_BaseColor")) mat.SetColor("_BaseColor", baseCol);
                    }
                    if (mat.HasProperty("_Metallic")) mat.SetFloat("_Metallic", Mathf.Clamp01(act.metallic));
                    if (mat.HasProperty("_Smoothness")) mat.SetFloat("_Smoothness", Mathf.Clamp01(act.smoothness));
                    if (mat.HasProperty("_Glossiness")) mat.SetFloat("_Glossiness", Mathf.Clamp01(act.smoothness));
                    if (!string.IsNullOrEmpty(act.emissionHex) && act.emissionHex != "#000000" &&
                        ColorUtility.TryParseHtmlString(act.emissionHex, out Color emCol))
                    {
                        mat.EnableKeyword("_EMISSION");
                        mat.SetColor("_EmissionColor", emCol * 1.5f);
                    }
                    AssetDatabase.CreateAsset(mat, path);
                    AssetDatabase.SaveAssets();
                    if (!string.IsNullOrEmpty(act.targetName))
                    {
                        GameObject go = GameObject.Find(act.targetName);
                        if (go != null && go.TryGetComponent<Renderer>(out Renderer rend))
                        {
                            Undo.RecordObject(rend, "Assign Material");
                            rend.sharedMaterial = mat;
                        }
                    }
                    return "Created material " + path;
                }

                case "create_prefab":
                {
                    GameObject go = RequireObject(act.targetName);
                    string path = ValidateAssetPath(act.assetPath, ".prefab");
                    EnsureFolderForAsset(path);
                    PrefabUtility.SaveAsPrefabAssetAndConnect(go, path, InteractionMode.UserAction);
                    return "Saved prefab " + path;
                }

                case "save_scene":
                {
                    string path = ValidateAssetPath(act.assetPath, ".unity");
                    EnsureFolderForAsset(path);
                    EditorSceneManager.SaveScene(EditorSceneManager.GetActiveScene(), path);
                    return "Saved scene " + path;
                }

                case "enter_play_mode":
                {
                    EditorApplication.isPlaying = act.play;
                    return act.play ? "Entered Play Mode" : "Exited Play Mode";
                }

                case "delete_object":
                {
                    GameObject go = FindObjectForAction(act);
                    if (go == null) throw new Exception("GameObject not found: " + act.targetName);
                    string oldName = go.name;
                    Undo.DestroyObjectImmediate(go);
                    return "Deleted " + oldName;
                }

                case "select_object":
                {
                    GameObject go = FindObjectForAction(act);
                    if (go == null)
                        throw new Exception("GameObject not found: " + (string.IsNullOrEmpty(act.objectPath) ? act.targetName : act.objectPath));
                    Selection.activeGameObject = go;
                    EditorGUIUtility.PingObject(go);
                    if (SceneView.lastActiveSceneView != null)
                    {
                        SceneView.lastActiveSceneView.FrameSelected();
                    }
                    return "Selected " + go.name;
                }

                case "set_active":
                {
                    GameObject go = FindObjectForAction(act);
                    if (go == null)
                        throw new Exception("GameObject not found: " + (string.IsNullOrEmpty(act.objectPath) ? act.targetName : act.objectPath));
                    Undo.RecordObject(go, "Varta Toggle Active");
                    go.SetActive(act.play);
                    return (act.play ? "Activated " : "Deactivated ") + go.name;
                }

                case "refresh_scene":
                    return "Synced scene hierarchy";

                case "log_message":
                    Debug.Log("[Varta Agent] " + act.message);
                    return act.message;

                default:
                    return "Skipped unknown action: " + act.type;
            }
        }

        private static GameObject RequireObject(string name)
        {
            GameObject go = FindByNameOrPath(name);
            if (go == null) throw new Exception("GameObject not found: " + name);
            return go;
        }

        private static GameObject FindObjectForAction(UnityActionData act)
        {
            if (act.instanceId != 0)
            {
                UnityEngine.Object obj = EditorUtility.InstanceIDToObject(act.instanceId);
                if (obj is GameObject byId) return byId;
            }
            string lookup = !string.IsNullOrEmpty(act.objectPath) ? act.objectPath : act.targetName;
            return FindByNameOrPath(lookup);
        }

        private static GameObject FindByNameOrPath(string lookupPath)
        {
            if (string.IsNullOrEmpty(lookupPath)) return null;
            var scene = EditorSceneManager.GetActiveScene();
            bool hasSlash = lookupPath.Contains("/");
            foreach (GameObject root in scene.GetRootGameObjects())
            {
                GameObject exact = FindRecursive(root, "", lookupPath, true);
                if (exact != null) return exact;
            }
            if (!hasSlash)
            {
                foreach (GameObject root in scene.GetRootGameObjects())
                {
                    GameObject byName = FindRecursive(root, "", lookupPath, false);
                    if (byName != null) return byName;
                }
            }
            return GameObject.Find(lookupPath);
        }

        private static GameObject FindRecursive(GameObject go, string parentPath, string target, bool exactPathOnly)
        {
            string currentPath = string.IsNullOrEmpty(parentPath) ? go.name : parentPath + "/" + go.name;
            if (exactPathOnly ? currentPath == target : go.name == target)
                return go;
            for (int i = 0; i < go.transform.childCount; i++)
            {
                GameObject childMatch = FindRecursive(go.transform.GetChild(i).gameObject, currentPath, target, exactPathOnly);
                if (childMatch != null) return childMatch;
            }
            return null;
        }

        private static void ApplyParentAndTransform(GameObject go, UnityActionData act)
        {
            if (!string.IsNullOrEmpty(act.parentName))
            {
                GameObject parent = GameObject.Find(act.parentName);
                if (parent != null) go.transform.SetParent(parent.transform, false);
            }
            if (act.position != null) go.transform.position = act.position.ToVector3();
            if (act.rotation != null) go.transform.eulerAngles = act.rotation.ToVector3();
            if (act.scale != null && act.scale.ToVector3() != Vector3.zero)
                go.transform.localScale = act.scale.ToVector3();
        }

        private static string ValidateAssetPath(string rawPath, string requiredExt)
        {
            string normalized = (rawPath ?? "").Replace("\\\\", "/").Trim();
            if (!normalized.StartsWith("Assets/") || normalized.Contains(".."))
                throw new Exception("Asset path must stay inside Assets/: " + rawPath);
            if (!normalized.EndsWith(requiredExt, StringComparison.OrdinalIgnoreCase))
                normalized += requiredExt;
            return normalized;
        }

        private static void EnsureFolderForAsset(string assetPath)
        {
            string dir = Path.GetDirectoryName(assetPath);
            if (!string.IsNullOrEmpty(dir) && !Directory.Exists(dir))
            {
                Directory.CreateDirectory(dir);
            }
        }
    }

    public class VartaUnityAgentWindow : EditorWindow
    {
        private string serverUrl = "${safeUrl}";
        private string sessionId = "${safeSession}";
        private string bridgeToken = "${safeToken}";
        private string promptText = "Build a 3D player capsule with Rigidbody, a green ground plane, directional light, and PlayerMovement.cs script.";
        private bool liveLinkActive = false;
        private bool isBusy = false;
        private bool sceneDirty = true;
        private bool showManualJson = false;
        private string manualJsonText = "";
        private double nextPollTime = 0;
        private double lastSnapshotSyncTime = 0;
        private Vector2 logScroll;
        private readonly List<string> logs = new List<string>();

        private const string PrefUrl = "Varta_ServerUrl";
        private const string PrefSession = "Varta_SessionId";
        private const string PrefToken = "Varta_BridgeToken";
        private const string PrefSeed = "Varta_ScriptSeed";

        [MenuItem("Window/Varta AI Agent")]
        public static void ShowWindow()
        {
            GetWindow<VartaUnityAgentWindow>("Varta AI Agent");
        }

        private void OnEnable()
        {
            string seedSession = "${safeSession}";
            string seedUrl = "${safeUrl}";
            string seedToken = "${safeToken}";

            if (!string.IsNullOrEmpty(seedSession) && EditorPrefs.GetString(PrefSeed, "") != seedSession)
            {
                if (!string.IsNullOrEmpty(seedUrl)) EditorPrefs.SetString(PrefUrl, seedUrl);
                EditorPrefs.SetString(PrefSession, seedSession);
                if (!string.IsNullOrEmpty(seedToken)) EditorPrefs.SetString(PrefToken, seedToken);
                EditorPrefs.SetString(PrefSeed, seedSession);
            }

            serverUrl = EditorPrefs.GetString(PrefUrl, string.IsNullOrEmpty(seedUrl) ? "" : seedUrl);
            sessionId = EditorPrefs.GetString(PrefSession, seedSession);
            bridgeToken = EditorPrefs.GetString(PrefToken, seedToken);

            sceneDirty = true;
            EditorApplication.update += OnEditorUpdate;
            EditorApplication.hierarchyChanged += MarkSceneDirty;
            Selection.selectionChanged += MarkSceneDirty;
        }

        private void OnDisable()
        {
            EditorApplication.update -= OnEditorUpdate;
            EditorApplication.hierarchyChanged -= MarkSceneDirty;
            Selection.selectionChanged -= MarkSceneDirty;
        }

        private void MarkSceneDirty()
        {
            sceneDirty = true;
        }

        private void SavePrefs()
        {
            EditorPrefs.SetString(PrefUrl, serverUrl);
            EditorPrefs.SetString(PrefSession, sessionId);
            EditorPrefs.SetString(PrefToken, bridgeToken);
        }

        private void OnGUI()
        {
            GUILayout.Label("Varta AI — Unity 2022.3 Autonomous Agent", EditorStyles.boldLabel);
            EditorGUILayout.Space(4);

            EditorGUI.BeginChangeCheck();
            serverUrl = EditorGUILayout.TextField("Varta Server URL", serverUrl);
            sessionId = EditorGUILayout.TextField("Bridge Session ID", sessionId);
            bridgeToken = EditorGUILayout.PasswordField("Bridge Token", bridgeToken);
            if (EditorGUI.EndChangeCheck()) SavePrefs();

            EditorGUILayout.Space(6);
            EditorGUILayout.BeginHorizontal();
            if (GUILayout.Button(liveLinkActive ? "Stop Live Link (Listening...)" : "Start Web Live Link", GUILayout.Height(28)))
            {
                liveLinkActive = !liveLinkActive;
                nextPollTime = EditorApplication.timeSinceStartup;
                logs.Add(liveLinkActive ? "[INFO] Live Link started. Listening for commands from Varta Web UI..." : "[INFO] Live Link paused.");
            }
            if (GUILayout.Button("Clear Logs", GUILayout.Width(90), GUILayout.Height(28)))
            {
                logs.Clear();
            }
            EditorGUILayout.EndHorizontal();

            EditorGUILayout.Space(8);
            GUILayout.Label("Direct Command to Unity Agent", EditorStyles.boldLabel);
            promptText = EditorGUILayout.TextArea(promptText, GUILayout.Height(64));

            GUI.enabled = !isBusy && !EditorApplication.isCompiling;
            EditorGUILayout.BeginHorizontal();
            if (GUILayout.Button(isBusy ? "Executing..." : "Run Command in Unity", GUILayout.Height(30)))
            {
                SavePrefs();
                ExecuteDirectPrompt(promptText);
            }
            if (GUILayout.Button("Paste & Run Plan JSON", GUILayout.Width(175), GUILayout.Height(30)))
            {
                ExecutePlanJson(GUIUtility.systemCopyBuffer);
            }
            EditorGUILayout.EndHorizontal();

            showManualJson = EditorGUILayout.Foldout(showManualJson, "Manual Plan JSON Runner (Offline / Cookie-Bypass)");
            if (showManualJson)
            {
                manualJsonText = EditorGUILayout.TextArea(manualJsonText, GUILayout.Height(56));
                if (GUILayout.Button("Execute Pasted JSON", GUILayout.Height(24)))
                {
                    ExecutePlanJson(manualJsonText);
                }
            }
            GUI.enabled = true;

            EditorGUILayout.Space(8);
            GUILayout.Label("Execution Log", EditorStyles.boldLabel);
            logScroll = EditorGUILayout.BeginScrollView(logScroll, GUILayout.ExpandHeight(true));
            foreach (string line in logs)
            {
                EditorGUILayout.SelectableLabel(line, EditorStyles.wordWrappedLabel, GUILayout.Height(18));
            }
            EditorGUILayout.EndScrollView();
        }

        private void ExecutePlanJson(string rawJson)
        {
            string trimmed = rawJson != null ? rawJson.Trim() : "";
            if (string.IsNullOrEmpty(trimmed))
            {
                logs.Add("[ERR] Clipboard/JSON input is empty. Click 'Copy Plan JSON' in Varta Web UI first.");
                Repaint();
                return;
            }
            if (trimmed.StartsWith("<"))
            {
                logs.Add("[ERR] Input starts with HTML ('<'), not Plan JSON. Copy Plan JSON from Varta Web UI.");
                Repaint();
                return;
            }
            try
            {
                UnityPlanData plan = JsonUtility.FromJson<UnityPlanData>(trimmed);
                if (plan == null || plan.actions == null)
                {
                    logs.Add("[ERR] Invalid Plan JSON structure (missing actions array).");
                }
                else
                {
                    logs.Add("[PLAN] " + (string.IsNullOrEmpty(plan.summary) ? "Manual Plan" : plan.summary));
                    VartaActionExecutor.ExecuteBatch(plan.summary, plan.actions, logs);
                    sceneDirty = true;
                }
            }
            catch (Exception ex)
            {
                logs.Add("[ERR] Plan JSON parse error: " + ex.Message);
            }
            Repaint();
        }

        private static bool TryParseJsonResponse<T>(UnityWebRequest req, out T parsed, out string errorMsg) where T : class
        {
            parsed = null;
            string raw = req.downloadHandler != null && req.downloadHandler.text != null
                ? req.downloadHandler.text.Trim()
                : "";
            if (string.IsNullOrEmpty(raw))
            {
                errorMsg = "Server returned an empty response (HTTP " + req.responseCode + ").";
                return false;
            }
            if (raw.StartsWith("<") || (req.url != null && req.url.Contains("__cookie_check")))
            {
                errorMsg = "Server URL returned an HTML/Auth page instead of JSON (AI Studio dev preview URLs require browser cookies). Use 'Copy Plan JSON' in Varta Web UI + 'Paste & Run Plan JSON' here, or set Varta Server URL to your published/local URL.";
                return false;
            }
            try
            {
                parsed = JsonUtility.FromJson<T>(raw);
                if (parsed == null)
                {
                    errorMsg = "Server JSON decoded to null.";
                    return false;
                }
                errorMsg = "";
                return true;
            }
            catch (Exception ex)
            {
                string preview = raw.Length > 120 ? raw.Substring(0, 120) + "..." : raw;
                errorMsg = "JSON parse error (" + ex.Message + "): " + preview;
                return false;
            }
        }

        private void OnEditorUpdate()
        {
            if (!liveLinkActive || isBusy || EditorApplication.isCompiling || EditorApplication.isUpdating)
                return;

            if (string.IsNullOrEmpty(sessionId) || string.IsNullOrEmpty(bridgeToken))
                return;

            if (EditorApplication.timeSinceStartup >= nextPollTime)
            {
                nextPollTime = EditorApplication.timeSinceStartup + 0.9;
                PollServerForCommands();
            }
        }

        private async void ExecuteDirectPrompt(string prompt)
        {
            if (string.IsNullOrWhiteSpace(prompt)) return;
            isBusy = true;
            logs.Add("> " + prompt);
            Repaint();

            try
            {
                if (string.IsNullOrEmpty(sessionId) || string.IsNullOrEmpty(bridgeToken))
                {
                    logs.Add("[ERR] Bridge Session ID and Bridge Token are required. Copy them from Varta -> Unity 2022.3 tab.");
                    return;
                }

                string url = serverUrl.TrimEnd('/') + "/api/unity/plan";
                PlanRequestBody reqBody = new PlanRequestBody
                {
                    sessionId = sessionId,
                    prompt = prompt,
                    sceneSummary = CollectSceneHierarchy()
                };
                string json = JsonUtility.ToJson(reqBody);

                using (UnityWebRequest req = new UnityWebRequest(url, "POST"))
                {
                    req.uploadHandler = new UploadHandlerRaw(Encoding.UTF8.GetBytes(json));
                    req.downloadHandler = new DownloadHandlerBuffer();
                    req.SetRequestHeader("Content-Type", "application/json");
                    req.SetRequestHeader("X-Varta-Bridge-Token", bridgeToken);
                    var op = req.SendWebRequest();
                    while (!op.isDone) await System.Threading.Tasks.Task.Delay(40);

                    if (req.result != UnityWebRequest.Result.Success)
                    {
                        logs.Add("[ERR] " + req.error + " " + req.downloadHandler.text);
                    }
                    else if (!TryParseJsonResponse(req, out UnityPlanData plan, out string parseErr))
                    {
                        logs.Add("[ERR] " + parseErr);
                    }
                    else
                    {
                        logs.Add("[PLAN] " + plan.summary);
                        VartaActionExecutor.ExecuteBatch(plan.summary, plan.actions, logs);
                    }
                }
            }
            catch (Exception ex)
            {
                logs.Add("[ERR] " + ex.Message);
            }
            finally
            {
                isBusy = false;
                Repaint();
            }
        }

        private async void PollServerForCommands()
        {
            isBusy = true;
            try
            {
                bool shouldSyncScene = sceneDirty || (EditorApplication.timeSinceStartup - lastSnapshotSyncTime >= 5.0);
                string url = serverUrl.TrimEnd('/') + "/api/unity/poll?sessionId=" + UnityWebRequest.EscapeURL(sessionId);

                PollRequestBody reqBody = new PollRequestBody
                {
                    sessionId = sessionId,
                    sceneHierarchy = shouldSyncScene ? CollectSceneHierarchy() : "",
                    sceneSnapshot = shouldSyncScene ? CollectSceneSnapshot() : null
                };
                string json = JsonUtility.ToJson(reqBody);

                using (UnityWebRequest req = new UnityWebRequest(url, "POST"))
                {
                    req.uploadHandler = new UploadHandlerRaw(Encoding.UTF8.GetBytes(json));
                    req.downloadHandler = new DownloadHandlerBuffer();
                    req.SetRequestHeader("Content-Type", "application/json");
                    req.SetRequestHeader("X-Varta-Bridge-Token", bridgeToken);
                    var op = req.SendWebRequest();
                    while (!op.isDone) await System.Threading.Tasks.Task.Delay(40);

                    if (req.result == UnityWebRequest.Result.Success)
                    {
                        if (!TryParseJsonResponse(req, out PollResponse resp, out string pollErr))
                        {
                            liveLinkActive = false;
                            logs.Add("[WARN] Live Link paused: " + pollErr);
                            Repaint();
                        }
                        else
                        {
                            if (shouldSyncScene)
                            {
                                sceneDirty = false;
                                lastSnapshotSyncTime = EditorApplication.timeSinceStartup;
                            }

                            if (resp.plans != null && resp.plans.Length > 0)
                            {
                                foreach (PollPlanWrapper item in resp.plans)
                                {
                                    List<string> batchLogs = new List<string>();
                                    logs.Add("> [Web Command] " + item.prompt);
                                    if (item.plan != null)
                                    {
                                        logs.Add("[PLAN] " + item.plan.summary);
                                        VartaActionExecutor.ExecuteBatch(item.plan.summary, item.plan.actions, batchLogs, item.id);
                                        logs.AddRange(batchLogs);
                                        sceneDirty = true;
                                        SendReportIfConfigured(item.plan.summary, true, batchLogs.ToArray());
                                    }
                                }
                                Repaint();
                            }
                        }
                    }
                }
            }
            catch
            {
                // Silent poll retry on transient errors
            }
            finally
            {
                isBusy = false;
            }
        }

        public static string CollectSceneHierarchy()
        {
            StringBuilder sb = new StringBuilder();
            var scene = EditorSceneManager.GetActiveScene();
            sb.AppendLine("Scene: " + scene.name);
            foreach (GameObject root in scene.GetRootGameObjects())
            {
                AppendHierarchyLine(sb, root, 0);
            }
            return sb.ToString();
        }

        private static void AppendHierarchyLine(StringBuilder sb, GameObject go, int depth)
        {
            sb.Append(' ', depth * 2).Append("- ").Append(go.name).Append(" (");
            var comps = go.GetComponents<Component>();
            for (int i = 0; i < comps.Length; i++)
            {
                if (comps[i] != null)
                {
                    if (i > 0) sb.Append(", ");
                    sb.Append(comps[i].GetType().Name);
                }
            }
            sb.AppendLine(")");
            for (int c = 0; c < go.transform.childCount; c++)
            {
                AppendHierarchyLine(sb, go.transform.GetChild(c).gameObject, depth + 1);
            }
        }

        public static SceneSnapshotData CollectSceneSnapshot()
        {
            var scene = EditorSceneManager.GetActiveScene();
            List<FlatSceneNode> list = new List<FlatSceneNode>();
            foreach (GameObject root in scene.GetRootGameObjects())
            {
                CollectNodeRecursive(root, 0, "", list);
            }
            GameObject activeGo = Selection.activeGameObject;
            int selectedId = activeGo != null ? activeGo.GetInstanceID() : 0;
            return new SceneSnapshotData
            {
                sceneName = string.IsNullOrEmpty(scene.name) ? "Untitled" : scene.name,
                selectedId = selectedId,
                nodes = list.ToArray(),
                selectedDetails = CollectSelectedObjectDetails(activeGo)
            };
        }

        private static Vec3Data ToVec3Data(Vector3 v)
        {
            return new Vec3Data
            {
                x = (float)Math.Round(v.x, 3),
                y = (float)Math.Round(v.y, 3),
                z = (float)Math.Round(v.z, 3)
            };
        }

        private static string GetHierarchyPath(GameObject go)
        {
            if (go == null) return "";
            string path = go.name;
            Transform t = go.transform.parent;
            while (t != null)
            {
                path = t.name + "/" + path;
                t = t.parent;
            }
            return path;
        }

        private static SelectedObjectData CollectSelectedObjectDetails(GameObject go)
        {
            if (go == null) return null;
            List<ComponentInspectorData> compDetails = new List<ComponentInspectorData>();
            var comps = go.GetComponents<Component>();
            for (int i = 0; i < comps.Length; i++)
            {
                Component comp = comps[i];
                if (comp == null) continue;

                bool compEnabled = true;
                if (comp is Behaviour beh) compEnabled = beh.enabled;
                else if (comp is Renderer ren) compEnabled = ren.enabled;
                else if (comp is Collider col) compEnabled = col.enabled;

                List<InspectorPropertyData> props = new List<InspectorPropertyData>();
                try
                {
                    SerializedObject so = new SerializedObject(comp);
                    SerializedProperty prop = so.GetIterator();
                    bool enterChildren = true;
                    while (prop.NextVisible(enterChildren) && props.Count < 18)
                    {
                        enterChildren = false;
                        if (prop.name == "m_Script") continue;
                        props.Add(new InspectorPropertyData
                        {
                            name = prop.displayName,
                            value = FormatSerializedProperty(prop),
                            type = prop.propertyType.ToString()
                        });
                    }
                }
                catch
                {
                    // Skip non-serializable editor fields
                }

                compDetails.Add(new ComponentInspectorData
                {
                    name = comp.GetType().Name,
                    enabled = compEnabled,
                    properties = props.ToArray()
                });
            }

            string layerName = LayerMask.LayerToName(go.layer);
            return new SelectedObjectData
            {
                id = go.GetInstanceID(),
                name = go.name,
                path = GetHierarchyPath(go),
                active = go.activeSelf,
                tag = string.IsNullOrEmpty(go.tag) ? "Untagged" : go.tag,
                layer = string.IsNullOrEmpty(layerName) ? ("Layer " + go.layer) : layerName,
                isStatic = go.isStatic,
                position = ToVec3Data(go.transform.localPosition),
                rotation = ToVec3Data(go.transform.localEulerAngles),
                scale = ToVec3Data(go.transform.localScale),
                components = compDetails.ToArray()
            };
        }

        private static string FormatSerializedProperty(SerializedProperty prop)
        {
            switch (prop.propertyType)
            {
                case SerializedPropertyType.Integer:
                    return prop.intValue.ToString();
                case SerializedPropertyType.Boolean:
                    return prop.boolValue ? "true" : "false";
                case SerializedPropertyType.Float:
                    return prop.floatValue.ToString("0.###");
                case SerializedPropertyType.String:
                    return prop.stringValue ?? "";
                case SerializedPropertyType.Color:
                    return "#" + ColorUtility.ToHtmlStringRGBA(prop.colorValue);
                case SerializedPropertyType.Vector2:
                    return $"({prop.vector2Value.x:0.##}, {prop.vector2Value.y:0.##})";
                case SerializedPropertyType.Vector3:
                    return $"({prop.vector3Value.x:0.##}, {prop.vector3Value.y:0.##}, {prop.vector3Value.z:0.##})";
                case SerializedPropertyType.Enum:
                    if (prop.enumDisplayNames != null && prop.enumValueIndex >= 0 && prop.enumValueIndex < prop.enumDisplayNames.Length)
                        return prop.enumDisplayNames[prop.enumValueIndex];
                    return prop.enumValueIndex.ToString();
                case SerializedPropertyType.ObjectReference:
                    return prop.objectReferenceValue != null ? prop.objectReferenceValue.name : "None";
                case SerializedPropertyType.LayerMask:
                    return prop.intValue.ToString();
                default:
                    return prop.type;
            }
        }

        private static void CollectNodeRecursive(GameObject go, int parentId, string parentPath, List<FlatSceneNode> list)
        {
            string currentPath = string.IsNullOrEmpty(parentPath) ? go.name : parentPath + "/" + go.name;
            var comps = go.GetComponents<Component>();
            List<string> compNames = new List<string>();
            for (int i = 0; i < comps.Length; i++)
            {
                if (comps[i] != null) compNames.Add(comps[i].GetType().Name);
            }
            int myId = go.GetInstanceID();
            string layerName = LayerMask.LayerToName(go.layer);
            list.Add(new FlatSceneNode
            {
                id = myId,
                parentId = parentId,
                name = go.name,
                path = currentPath,
                active = go.activeSelf,
                tag = string.IsNullOrEmpty(go.tag) ? "Untagged" : go.tag,
                layer = string.IsNullOrEmpty(layerName) ? ("Layer " + go.layer) : layerName,
                isStatic = go.isStatic,
                position = ToVec3Data(go.transform.localPosition),
                rotation = ToVec3Data(go.transform.localEulerAngles),
                scale = ToVec3Data(go.transform.localScale),
                components = compNames.ToArray()
            });
            for (int i = 0; i < go.transform.childCount; i++)
            {
                CollectNodeRecursive(go.transform.GetChild(i).gameObject, myId, currentPath, list);
            }
        }

        public static async void SendReportIfConfigured(string summary, bool ok, string[] reportLogs)
        {
            string url = EditorPrefs.GetString(PrefUrl, "").TrimEnd('/') + "/api/unity/report";
            string sid = EditorPrefs.GetString(PrefSession, "");
            string tok = EditorPrefs.GetString(PrefToken, "");
            if (string.IsNullOrEmpty(sid) || string.IsNullOrEmpty(tok) || !url.StartsWith("http")) return;

            ReportBody body = new ReportBody
            {
                sessionId = sid,
                summary = summary ?? "Completed",
                ok = ok,
                logs = reportLogs ?? Array.Empty<string>(),
                sceneHierarchy = CollectSceneHierarchy(),
                sceneSnapshot = CollectSceneSnapshot()
            };

            string json = JsonUtility.ToJson(body);
            using (UnityWebRequest req = new UnityWebRequest(url, "POST"))
            {
                req.uploadHandler = new UploadHandlerRaw(Encoding.UTF8.GetBytes(json));
                req.downloadHandler = new DownloadHandlerBuffer();
                req.SetRequestHeader("Content-Type", "application/json");
                req.SetRequestHeader("X-Varta-Bridge-Token", tok);
                var op = req.SendWebRequest();
                while (!op.isDone) await System.Threading.Tasks.Task.Delay(40);
            }
        }
    }
}
`;
}
