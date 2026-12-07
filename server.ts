import "dotenv/config";
import crypto from "crypto";
import express from "express";
import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";
import { GoogleGenAI, ThinkingLevel, type Content, type Part } from "@google/genai";
import {
  AGENT_TOOL_DECLARATIONS,
  deleteWorkspaceFile,
  ensureWorkspaceRoot,
  getGameEngineDocs,
  listWorkspaceFiles,
  readWorkspaceFile,
  resetWorkspace,
  resolveSafeWorkspacePath,
  runSafeWorkspaceCommand,
  writeWorkspaceFile,
} from "./server/agentWorkspace.ts";
import {
  applySceneSnapshotToSession,
  buildUnityEditorPluginScript,
  createUnitySession,
  createZeroActionDefaults,
  generateUnityActionPlan,
  verifyUnitySession,
  type UnityPlanResponse,
} from "./server/unityBridge.ts";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const ai = new GoogleGenAI({
  apiKey: process.env.GEMINI_API_KEY,
  httpOptions: {
    headers: {
      "User-Agent": "aistudio-build",
    },
  },
});

const ttsAi = new GoogleGenAI({
  apiKey: process.env.GEMINI_API_KEY,
  apiVersion: "v1beta",
  httpOptions: {
    headers: {
      "User-Agent": "aistudio-build",
    },
  },
});

interface IncomingMessage {
  role: "user" | "model";
  text: string;
  image?: {
    mimeType: string;
    data: string;
  };
}

interface GroundingSource {
  title: string;
  url: string;
}

const ALLOWED_VOICES = new Set(["Kore", "Zephyr", "Puck", "Charon", "Fenrir"]);

function unwrapErrorMessage(raw: string): string {
  let current = raw.trim();
  for (let i = 0; i < 3; i++) {
    if (!current.startsWith("{")) break;
    try {
      const parsed = JSON.parse(current) as {
        error?: { message?: string };
        message?: string;
      };
      const next = parsed?.error?.message || parsed?.message;
      if (typeof next === "string" && next.trim()) {
        current = next.trim();
      } else {
        break;
      }
    } catch {
      break;
    }
  }
  return current;
}

function isTransientUnavailable(err: unknown): boolean {
  const errorObj = err as { status?: number; code?: number; message?: string };
  const status = errorObj?.status ?? errorObj?.code;
  const msg = String(errorObj?.message || "");
  return (
    status === 503 ||
    status === 500 ||
    msg.includes("503") ||
    msg.includes("UNAVAILABLE") ||
    msg.includes("high demand")
  );
}

function formatApiError(err: unknown): { status: number; message: string } {
  const errorObj = err as { status?: number; code?: number; message?: string };
  const rawMessage = errorObj?.message || "An unexpected error occurred while contacting the AI service.";
  const readableMessage = unwrapErrorMessage(rawMessage);
  const status =
    typeof errorObj?.status === "number"
      ? errorObj.status
      : typeof errorObj?.code === "number" && errorObj.code >= 400 && errorObj.code < 600
        ? errorObj.code
        : 500;

  if (!process.env.GEMINI_API_KEY) {
    return {
      status: 500,
      message: "GEMINI_API_KEY is not configured. Please check Settings > Secrets.",
    };
  }
  if (rawMessage.includes("API_KEY_INVALID") || rawMessage.includes("PERMISSION_DENIED") || status === 403) {
    return {
      status: 403,
      message: "API key is invalid or lacks permission. Please verify your key in Settings > Secrets.",
    };
  }
  if (rawMessage.includes("RESOURCE_EXHAUSTED") || status === 429) {
    return {
      status: 429,
      message: "Rate limit or quota reached. Please wait a moment and try again.",
    };
  }
  if (isTransientUnavailable(err)) {
    return {
      status: 503,
      message: "The AI service is experiencing temporary high demand. Please try sending your question again in a moment.",
    };
  }
  return { status, message: readableMessage };
}

function buildSystemInstruction(mode: string): string {
  const base =
    "You are Varta, an intelligent, thoughtful, and dependable conversational AI companion and problem solver. " +
    "Always reply naturally in the same language and style the user uses (Hindi in Devanagari, Hinglish in Roman script, or English). " +
    "Be direct, accurate, respectful, and genuinely helpful.";

  if (mode === "solve") {
    return (
      `${base} ` +
      "You are currently in Step-by-Step Problem Solving mode. For math, coding, logic, science, or life/work challenges: " +
      "1) Briefly restate the core problem, 2) Walk through the exact reasoning or steps clearly using headings or numbered steps, " +
      "3) Provide the final answer or actionable solution cleanly. Use code blocks with language tags for code."
    );
  }

  if (mode === "web") {
    return (
      `${base} ` +
      "You are currently in Live Web Answers mode. Ground your answers with up-to-date facts from Google Search when appropriate, " +
      "and present clear, well-organized summaries."
    );
  }

  if (mode === "agent") {
    return (
      `${base} ` +
      "You are now operating as Varta CLI Agent inside an isolated project workspace with full 2D & 3D Game Engine capabilities, plus a built-in Unity 2022.3 LTS Bridge (accessible in the Workspace -> Unity 2022.3 tab). " +
      "You have real workspace tools: list_files, read_file, write_file, delete_file, run_command, set_preview_entry, and get_game_engine_docs. " +
      "When building 2D games, 3D games, 3D model sculpting studios, skeletal/keyframe animations, or shader/particle VFX: " +
      "1) Call get_game_engine_docs('all') first if you are creating any 2D/3D game, sculpture, animation, or VFX scene so you use the exact local importmap (/engine-vendor/three/... and /engine-vendor/varta-engine.js with ZERO external CDNs). " +
      "2) Build composite 3-12 part procedural 3D models (THREE.Group) or high-resolution sculpted meshes—never single bare primitives—and never reference external unhosted .glb/.png/.mp3 files. " +
      "3) Keep 3D UI overlays compact (minimal top-left HUD + collapsible bottom dock, no backdrop-filter over WebGL, no pulsating dots). " +
      "4) Write complete, modular, working files using write_file, test scripts with run_command if relevant, and call set_preview_entry('index.html') for live preview. " +
      "5) If the user specifically wants you to operate their local Unity 2022.3 Editor directly, guide them to the Workspace -> Unity 2022.3 tab to download VartaUnityAgent.cs and start the Live Link."
    );
  }

  return (
    `${base} ` +
    "You are in Natural Conversation & Q&A mode. Talk smoothly like a smart, friendly partner, answer questions clearly, " +
    "and offer practical follow-ups when useful. Note that Varta also includes a CLI Agent with a 2D/3D Game Engine and a Unity 2022.3 LTS Live Bridge in the Workspace panel."
  );
}

function cleanMarkdownForSpeech(markdown: string): string {
  return markdown
    .replace(/```[\s\S]*?```/g, " Code snippet omitted for speech. ")
    .replace(/`([^`]+)`/g, "$1")
    .replace(/!\[[^\]]*\]\([^)]*\)/g, "")
    .replace(/\[([^\]]+)\]\([^)]*\)/g, "$1")
    .replace(/^#{1,6}\s+/gm, "")
    .replace(/[*_~>-]{1,3}/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 2400);
}

async function startServer() {
  const app = express();
  app.use(express.json({ limit: "20mb" }));

  ensureWorkspaceRoot();

  app.get("/api/health", (_req, res) => {
    res.json({ ok: true });
  });

  app.get("/api/workspace/files", (_req, res) => {
    try {
      res.json({ files: listWorkspaceFiles() });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : "Failed to list workspace files." });
    }
  });

  app.get("/api/workspace/file", (req, res) => {
    try {
      const filePath = typeof req.query.path === "string" ? req.query.path : "";
      if (!filePath) {
        res.status(400).json({ error: "Query parameter 'path' is required." });
        return;
      }
      res.json(readWorkspaceFile(filePath));
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : "Failed to read file." });
    }
  });

  app.delete("/api/workspace/file", (req, res) => {
    try {
      const filePath = typeof req.query.path === "string" ? req.query.path : "";
      if (!filePath) {
        res.status(400).json({ error: "Query parameter 'path' is required." });
        return;
      }
      const result = deleteWorkspaceFile(filePath);
      res.json({ ...result, files: listWorkspaceFiles() });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : "Failed to delete file." });
    }
  });

  app.post("/api/workspace/reset", (_req, res) => {
    try {
      resetWorkspace();
      res.json({ files: [] });
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : "Failed to reset workspace." });
    }
  });

  app.post("/api/workspace/exec", async (req, res) => {
    try {
      const rawLine = typeof req.body?.command === "string" ? req.body.command.trim() : "";
      if (!rawLine) {
        res.status(400).json({ error: "Command cannot be empty." });
        return;
      }
      const parts: string[] = rawLine.match(/(?:[^\s"']+|"[^"]*"|'[^']*')+/g) ?? [];
      const cleaned = parts.map((p: string) => p.replace(/^['"]|['"]$/g, ""));
      const [cmd, ...args] = cleaned;
      const execResult = await runSafeWorkspaceCommand(cmd, args);
      res.json({ ...execResult, files: listWorkspaceFiles() });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : "Command rejected." });
    }
  });

  const resolveRequestOrigin = (req: express.Request): string => {
    const envUrl = process.env.APP_URL?.trim();
    if (envUrl && /^https?:\/\/[a-z0-9.-]+(:\d+)?$/i.test(envUrl)) {
      return envUrl;
    }
    const rawProto = req.headers["x-forwarded-proto"];
    const proto =
      typeof rawProto === "string" && (rawProto.startsWith("https") || rawProto.startsWith("http"))
        ? rawProto.split(",")[0].trim()
        : req.protocol || "https";
    const rawHost = req.headers["x-forwarded-host"] || req.get("host") || "localhost:3000";
    const host = (Array.isArray(rawHost) ? rawHost[0] : rawHost).split(",")[0].trim();
    if (!/^[a-z0-9.-]+(:\d+)?$/i.test(host)) {
      return "http://localhost:3000";
    }
    return `${proto}://${host}`;
  };

  app.post("/api/unity/session", (_req, res) => {
    const { sessionId, bridgeToken } = createUnitySession();
    res.json({ sessionId, bridgeToken });
  });

  app.get("/api/unity/script", (req, res) => {
    const sessionId = typeof req.query.sessionId === "string" ? req.query.sessionId.trim() : "";
    const token = typeof req.query.token === "string" ? req.query.token.trim() : "";
    const origin = resolveRequestOrigin(req);
    const scriptContent = buildUnityEditorPluginScript(origin, sessionId, token);
    res.setHeader("Content-Type", "text/plain; charset=utf-8");
    res.setHeader("Content-Disposition", 'attachment; filename="VartaUnityAgent.cs"');
    res.setHeader("Cache-Control", "no-store");
    res.send(scriptContent);
  });

  app.post("/api/unity/plan", async (req, res) => {
    try {
      const body = req.body as { sessionId?: string; prompt?: string; sceneSummary?: string };
      const sessionId = typeof body?.sessionId === "string" ? body.sessionId.trim() : "";
      const token = req.header("X-Varta-Bridge-Token")?.trim() ?? "";
      const session = verifyUnitySession(sessionId, token);
      if (!session) {
        res.status(401).json({ error: "Invalid or expired Unity Bridge session/token." });
        return;
      }

      const prompt = typeof body?.prompt === "string" ? body.prompt.trim().slice(0, 4000) : "";
      if (!prompt) {
        res.status(400).json({ error: "Prompt is required." });
        return;
      }

      const sceneSummary =
        typeof body?.sceneSummary === "string"
          ? body.sceneSummary.slice(0, 12000)
          : session.sceneHierarchy;

      const plan = await generateUnityActionPlan(ai, prompt, sceneSummary, isTransientUnavailable);
      res.json(plan);
    } catch (err) {
      const formatted = formatApiError(err);
      res.status(formatted.status).json({ error: formatted.message });
    }
  });

  app.post("/api/unity/enqueue", async (req, res) => {
    try {
      const body = req.body as { sessionId?: string; prompt?: string };
      const sessionId = typeof body?.sessionId === "string" ? body.sessionId.trim() : "";
      const token = req.header("X-Varta-Bridge-Token")?.trim() ?? "";
      const session = verifyUnitySession(sessionId, token);
      if (!session) {
        res.status(401).json({ error: "Invalid or expired Unity Bridge session/token." });
        return;
      }

      const prompt = typeof body?.prompt === "string" ? body.prompt.trim().slice(0, 4000) : "";
      if (!prompt) {
        res.status(400).json({ error: "Unity command prompt is required." });
        return;
      }

      const plan = await generateUnityActionPlan(
        ai,
        prompt,
        session.sceneHierarchy,
        isTransientUnavailable
      );
      const id = crypto.randomUUID();
      session.pendingPlans.push({ id, prompt, plan });
      res.json({ id, plan });
    } catch (err) {
      const formatted = formatApiError(err);
      res.status(formatted.status).json({ error: formatted.message });
    }
  });

  const handleUnityPoll = (req: express.Request, res: express.Response) => {
    const body = (req.body ?? {}) as {
      sessionId?: string;
      sceneHierarchy?: string;
      sceneSnapshot?: unknown;
    };
    const sessionId =
      typeof req.query.sessionId === "string"
        ? req.query.sessionId.trim()
        : typeof body?.sessionId === "string"
          ? body.sessionId.trim()
          : "";
    const token = req.header("X-Varta-Bridge-Token")?.trim() ?? "";
    const session = verifyUnitySession(sessionId, token);
    if (!session) {
      res.status(401).json({ error: "Invalid or expired Unity Bridge session/token." });
      return;
    }

    session.lastPollAt = Date.now();
    if (typeof body?.sceneHierarchy === "string" && body.sceneHierarchy.trim()) {
      session.sceneHierarchy = body.sceneHierarchy.slice(0, 12000);
    }
    if (body?.sceneSnapshot) {
      applySceneSnapshotToSession(session, body.sceneSnapshot);
    }

    const plans = session.pendingPlans.splice(0, session.pendingPlans.length);
    res.json({ plans });
  };

  app.get("/api/unity/poll", handleUnityPoll);
  app.post("/api/unity/poll", handleUnityPoll);

  app.post("/api/unity/report", (req, res) => {
    const body = req.body as {
      sessionId?: string;
      summary?: string;
      ok?: boolean;
      logs?: string[];
      sceneHierarchy?: string;
      sceneSnapshot?: unknown;
    };
    const sessionId = typeof body?.sessionId === "string" ? body.sessionId.trim() : "";
    const token = req.header("X-Varta-Bridge-Token")?.trim() ?? "";
    const session = verifyUnitySession(sessionId, token);
    if (!session) {
      res.status(401).json({ error: "Invalid or expired Unity Bridge session/token." });
      return;
    }

    session.lastPollAt = Date.now();
    if (typeof body?.sceneHierarchy === "string" && body.sceneHierarchy.trim()) {
      session.sceneHierarchy = body.sceneHierarchy.slice(0, 12000);
    }
    if (body?.sceneSnapshot) {
      applySceneSnapshotToSession(session, body.sceneSnapshot);
    }

    const safeLogs = Array.isArray(body?.logs)
      ? body.logs.slice(0, 100).map((l) => String(l).slice(0, 500))
      : [];

    session.reports.unshift({
      id: crypto.randomUUID(),
      timestamp: Date.now(),
      summary: typeof body?.summary === "string" ? body.summary.slice(0, 400) : "Unity task completed",
      logs: safeLogs,
      ok: body?.ok !== false,
    });
    if (session.reports.length > 30) {
      session.reports.length = 30;
    }

    res.json({ ok: true });
  });

  app.post("/api/unity/select", (req, res) => {
    const body = req.body as {
      sessionId?: string;
      instanceId?: number;
      objectPath?: string;
      targetName?: string;
    };
    const sessionId = typeof body?.sessionId === "string" ? body.sessionId.trim() : "";
    const token = req.header("X-Varta-Bridge-Token")?.trim() ?? "";
    const session = verifyUnitySession(sessionId, token);
    if (!session) {
      res.status(401).json({ error: "Invalid or expired Unity Bridge session/token." });
      return;
    }

    const instanceId =
      typeof body?.instanceId === "number" && Number.isInteger(body.instanceId)
        ? body.instanceId
        : 0;
    const objectPath =
      typeof body?.objectPath === "string" ? body.objectPath.trim().slice(0, 300) : "";
    const targetName =
      typeof body?.targetName === "string" ? body.targetName.trim().slice(0, 120) : "";

    if (instanceId === 0 && !objectPath && !targetName) {
      res.status(400).json({ error: "Object instanceId, objectPath, or targetName is required." });
      return;
    }

    const displayName = targetName || objectPath || `Object #${instanceId}`;
    const plan: UnityPlanResponse = {
      summary: `Select ${displayName} in Unity`,
      actions: [
        {
          ...createZeroActionDefaults(),
          type: "select_object",
          targetName: displayName,
          objectPath,
          instanceId,
        },
      ],
    };

    if (instanceId !== 0) {
      session.selectedObjectId = instanceId;
    }
    const id = crypto.randomUUID();
    session.pendingPlans.push({ id, prompt: `Select ${displayName}`, plan });
    res.json({ ok: true, id, selectedObjectId: session.selectedObjectId });
  });

  app.post("/api/unity/refresh-scene", (req, res) => {
    const body = req.body as { sessionId?: string };
    const sessionId = typeof body?.sessionId === "string" ? body.sessionId.trim() : "";
    const token = req.header("X-Varta-Bridge-Token")?.trim() ?? "";
    const session = verifyUnitySession(sessionId, token);
    if (!session) {
      res.status(401).json({ error: "Invalid or expired Unity Bridge session/token." });
      return;
    }

    const plan: UnityPlanResponse = {
      summary: "Refresh Unity Scene Hierarchy",
      actions: [
        {
          ...createZeroActionDefaults(),
          type: "refresh_scene",
        },
      ],
    };
    const id = crypto.randomUUID();
    session.pendingPlans.push({ id, prompt: "Sync Scene Hierarchy", plan });
    res.json({ ok: true, id });
  });

  app.post("/api/unity/update-transform", (req, res) => {
    const body = req.body as {
      sessionId?: string;
      instanceId?: number;
      objectPath?: string;
      targetName?: string;
      position?: { x?: number; y?: number; z?: number };
      rotation?: { x?: number; y?: number; z?: number };
      scale?: { x?: number; y?: number; z?: number };
    };
    const sessionId = typeof body?.sessionId === "string" ? body.sessionId.trim() : "";
    const token = req.header("X-Varta-Bridge-Token")?.trim() ?? "";
    const session = verifyUnitySession(sessionId, token);
    if (!session) {
      res.status(401).json({ error: "Invalid or expired Unity Bridge session/token." });
      return;
    }

    const instanceId =
      typeof body?.instanceId === "number" && Number.isInteger(body.instanceId)
        ? body.instanceId
        : 0;
    const objectPath =
      typeof body?.objectPath === "string" ? body.objectPath.trim().slice(0, 300) : "";
    const targetName =
      typeof body?.targetName === "string" ? body.targetName.trim().slice(0, 120) : "";

    if (instanceId === 0 && !objectPath && !targetName) {
      res.status(400).json({ error: "Target object identifier is required." });
      return;
    }

    const parseVec = (
      v: { x?: number; y?: number; z?: number } | undefined,
      fallback: { x: number; y: number; z: number }
    ) => ({
      x: typeof v?.x === "number" && Number.isFinite(v.x) ? v.x : fallback.x,
      y: typeof v?.y === "number" && Number.isFinite(v.y) ? v.y : fallback.y,
      z: typeof v?.z === "number" && Number.isFinite(v.z) ? v.z : fallback.z,
    });

    const position = parseVec(body?.position, { x: 0, y: 0, z: 0 });
    const rotation = parseVec(body?.rotation, { x: 0, y: 0, z: 0 });
    const scale = parseVec(body?.scale, { x: 1, y: 1, z: 1 });
    const displayName = targetName || objectPath || `Object #${instanceId}`;

    const plan: UnityPlanResponse = {
      summary: `Update transform on ${displayName}`,
      actions: [
        {
          ...createZeroActionDefaults(),
          type: "set_transform",
          targetName: displayName,
          objectPath,
          instanceId,
          position,
          rotation,
          scale,
        },
      ],
    };

    const id = crypto.randomUUID();
    session.pendingPlans.push({ id, prompt: `Transform ${displayName}`, plan });
    res.json({ ok: true, id });
  });

  app.post("/api/unity/toggle-active", (req, res) => {
    const body = req.body as {
      sessionId?: string;
      instanceId?: number;
      objectPath?: string;
      targetName?: string;
      active?: boolean;
    };
    const sessionId = typeof body?.sessionId === "string" ? body.sessionId.trim() : "";
    const token = req.header("X-Varta-Bridge-Token")?.trim() ?? "";
    const session = verifyUnitySession(sessionId, token);
    if (!session) {
      res.status(401).json({ error: "Invalid or expired Unity Bridge session/token." });
      return;
    }

    const instanceId =
      typeof body?.instanceId === "number" && Number.isInteger(body.instanceId)
        ? body.instanceId
        : 0;
    const objectPath =
      typeof body?.objectPath === "string" ? body.objectPath.trim().slice(0, 300) : "";
    const targetName =
      typeof body?.targetName === "string" ? body.targetName.trim().slice(0, 120) : "";

    if (instanceId === 0 && !objectPath && !targetName) {
      res.status(400).json({ error: "Target object identifier is required." });
      return;
    }

    const nextActive = Boolean(body?.active);
    const displayName = targetName || objectPath || `Object #${instanceId}`;
    const plan: UnityPlanResponse = {
      summary: `${nextActive ? "Activate" : "Deactivate"} ${displayName}`,
      actions: [
        {
          ...createZeroActionDefaults(),
          type: "set_active",
          targetName: displayName,
          objectPath,
          instanceId,
          play: nextActive,
        },
      ],
    };

    const id = crypto.randomUUID();
    session.pendingPlans.push({ id, prompt: `${nextActive ? "Enable" : "Disable"} ${displayName}`, plan });
    res.json({ ok: true, id });
  });

  app.post("/api/unity/add-component", (req, res) => {
    const body = req.body as {
      sessionId?: string;
      instanceId?: number;
      objectPath?: string;
      targetName?: string;
      componentName?: string;
    };
    const sessionId = typeof body?.sessionId === "string" ? body.sessionId.trim() : "";
    const token = req.header("X-Varta-Bridge-Token")?.trim() ?? "";
    const session = verifyUnitySession(sessionId, token);
    if (!session) {
      res.status(401).json({ error: "Invalid or expired Unity Bridge session/token." });
      return;
    }

    const instanceId =
      typeof body?.instanceId === "number" && Number.isInteger(body.instanceId)
        ? body.instanceId
        : 0;
    const objectPath =
      typeof body?.objectPath === "string" ? body.objectPath.trim().slice(0, 300) : "";
    const targetName =
      typeof body?.targetName === "string" ? body.targetName.trim().slice(0, 120) : "";
    const componentName =
      typeof body?.componentName === "string" ? body.componentName.trim().slice(0, 80) : "";

    if (!componentName || !/^[A-Za-z_][A-Za-z0-9_.]*$/.test(componentName)) {
      res.status(400).json({ error: "Valid Unity component or script class name is required." });
      return;
    }

    if (instanceId === 0 && !objectPath && !targetName) {
      res.status(400).json({ error: "Target object identifier is required." });
      return;
    }

    const displayName = targetName || objectPath || `Object #${instanceId}`;
    const plan: UnityPlanResponse = {
      summary: `Add ${componentName} to ${displayName}`,
      actions: [
        {
          ...createZeroActionDefaults(),
          type: "add_component",
          targetName: displayName,
          objectPath,
          instanceId,
          componentName,
        },
      ],
    };

    const id = crypto.randomUUID();
    session.pendingPlans.push({ id, prompt: `Add ${componentName} to ${displayName}`, plan });
    res.json({ ok: true, id });
  });

  app.post("/api/unity/clear-logs", (req, res) => {
    const body = req.body as { sessionId?: string };
    const sessionId = typeof body?.sessionId === "string" ? body.sessionId.trim() : "";
    const token = req.header("X-Varta-Bridge-Token")?.trim() ?? "";
    const session = verifyUnitySession(sessionId, token);
    if (!session) {
      res.status(401).json({ error: "Invalid or expired Unity Bridge session/token." });
      return;
    }

    session.reports = [];
    res.json({ ok: true });
  });

  app.post("/api/unity/docs-search", async (req, res) => {
    const body = req.body as {
      sessionId?: string;
      query?: string;
      scope?: string;
    };
    const sessionId = typeof body?.sessionId === "string" ? body.sessionId.trim() : "";
    const token = req.header("X-Varta-Bridge-Token")?.trim() ?? "";
    const session = verifyUnitySession(sessionId, token);
    if (!session) {
      res.status(401).json({ error: "Invalid or expired Unity Bridge session/token." });
      return;
    }

    const query = typeof body?.query === "string" ? body.query.trim() : "";
    if (!query || query.length > 400) {
      res.status(400).json({ error: "Documentation search query must be between 1 and 400 characters." });
      return;
    }

    const scope: "2022.3" | "all" = body?.scope === "all" ? "all" : "2022.3";
    const systemInstruction =
      scope === "2022.3"
        ? "You are a technical Unity 2022.3 LTS documentation assistant inside Varta. " +
          "Use Google Search grounding to verify answers against official Unity 2022.3 LTS documentation (docs.unity3d.com/2022.3 Manual & ScriptReference). " +
          "Provide: 1) A concise, accurate summary of how the Unity API, component, or workflow works in 2022.3 LTS, " +
          "2) Exact class/method signatures and key Inspector/scripting notes, and " +
          "3) A short, clean copyable C# example in a ```csharp fenced block when relevant. Do not invent undocumented APIs."
        : "You are a technical Unity documentation assistant inside Varta. " +
          "Use Google Search grounding to verify answers against official Unity documentation (docs.unity3d.com Manual & ScriptReference). " +
          "Provide: 1) A concise, accurate technical summary (mentioning Unity version differences if relevant), " +
          "2) Exact class/method signatures and key notes, and " +
          "3) A short, clean copyable C# example in a ```csharp fenced block when relevant. Do not invent undocumented APIs.";

    const groundedPrompt =
      scope === "2022.3"
        ? `Search official Unity 2022.3 LTS documentation (docs.unity3d.com) for: ${query}`
        : `Search official Unity documentation (docs.unity3d.com) for: ${query}`;

    const attempts: Array<{ model: string; useThinking: boolean; delayMs: number }> = [
      { model: "gemini-4-hydrogen", useThinking: true, delayMs: 0 },
      { model: "gemini-3.5-flash", useThinking: false, delayMs: 0 },
      { model: "gemini-3.5-flash-lite", useThinking: false, delayMs: 200 },
    ];

    try {
      let response = null as Awaited<ReturnType<typeof ai.models.generateContent>> | null;
      let lastErr: unknown;

      for (const attempt of attempts) {
        if (attempt.delayMs > 0) {
          await new Promise((resolve) => setTimeout(resolve, attempt.delayMs));
        }
        try {
          response = await ai.models.generateContent({
            model: attempt.model,
            contents: groundedPrompt,
            config: {
              systemInstruction,
              ...(attempt.useThinking ? { thinkingConfig: { thinkingLevel: ThinkingLevel.LOW } } : {}),
              tools: [{ googleSearch: {} }],
            },
          });
          lastErr = undefined;
          break;
        } catch (err) {
          lastErr = err;
          const errStatus = (err as { status?: number; code?: number })?.status ?? (err as { code?: number })?.code;
          const errMsg = String((err as { message?: string })?.message || "");
          const retryable =
            isTransientUnavailable(err) || errStatus === 429 || errMsg.includes("RESOURCE_EXHAUSTED");
          if (!retryable) {
            throw err;
          }
        }
      }

      if (lastErr || !response) {
        throw lastErr || new Error("Unity documentation search could not reach AI service.");
      }

      const seenUrls = new Set<string>();
      const sources: Array<{ title: string; url: string; isOfficialUnity: boolean }> = [];
      const groundingChunks = response.candidates?.[0]?.groundingMetadata?.groundingChunks;

      if (Array.isArray(groundingChunks)) {
        for (const chunk of groundingChunks) {
          const rawUri = chunk?.web?.uri;
          const rawTitle = chunk?.web?.title;
          if (typeof rawUri !== "string" || !rawUri.trim()) continue;
          try {
            const parsed = new URL(rawUri.trim());
            if (parsed.protocol !== "http:" && parsed.protocol !== "https:") continue;
            const normalizedUrl = parsed.toString();
            if (seenUrls.has(normalizedUrl)) continue;
            seenUrls.add(normalizedUrl);
            const host = parsed.hostname.toLowerCase();
            const isOfficialUnity =
              host === "docs.unity3d.com" ||
              host.endsWith(".docs.unity3d.com") ||
              host === "unity3d.com" ||
              host.endsWith(".unity3d.com") ||
              host === "docs.unity.com" ||
              host === "unity.com" ||
              host.endsWith(".unity.com");
            sources.push({
              title: typeof rawTitle === "string" && rawTitle.trim() ? rawTitle.trim() : parsed.hostname,
              url: normalizedUrl,
              isOfficialUnity,
            });
          } catch {
            // Skip malformed URLs
          }
        }
      }

      sources.sort((a, b) => Number(b.isOfficialUnity) - Number(a.isOfficialUnity));

      res.json({
        query,
        scope,
        answer: (response.text ?? "").trim(),
        sources,
        searchedAt: Date.now(),
      });
    } catch (err) {
      const formatted = formatApiError(err);
      res.status(formatted.status).json({ error: formatted.message });
    }
  });

  app.get("/api/unity/status", (req, res) => {
    const sessionId = typeof req.query.sessionId === "string" ? req.query.sessionId.trim() : "";
    const token = req.header("X-Varta-Bridge-Token")?.trim() ?? "";
    const session = verifyUnitySession(sessionId, token);
    if (!session) {
      res.status(401).json({ error: "Invalid or expired Unity Bridge session/token." });
      return;
    }

    const connected = Boolean(session.lastPollAt && Date.now() - session.lastPollAt < 8000);
    res.json({
      connected,
      lastPollAt: session.lastPollAt,
      sceneName: session.sceneName,
      selectedObjectId: session.selectedObjectId,
      selectedObjectDetails: session.selectedObjectDetails,
      sceneHierarchy: session.sceneHierarchy,
      sceneNodes: session.sceneNodes,
      pendingCount: session.pendingPlans.length,
      reports: session.reports,
    });
  });

  const MIME_BY_EXT: Record<string, string> = {
    ".html": "text/html; charset=utf-8",
    ".htm": "text/html; charset=utf-8",
    ".js": "application/javascript; charset=utf-8",
    ".mjs": "application/javascript; charset=utf-8",
    ".css": "text/css; charset=utf-8",
    ".json": "application/json; charset=utf-8",
    ".svg": "image/svg+xml",
    ".png": "image/png",
    ".jpg": "image/jpeg",
    ".jpeg": "image/jpeg",
    ".webp": "image/webp",
    ".txt": "text/plain; charset=utf-8",
  };

  app.get("/engine-vendor/varta-engine.js", (_req, res) => {
    const enginePath = path.resolve(__dirname, "server/varta-engine.js");
    res.setHeader("Content-Type", "application/javascript; charset=utf-8");
    res.setHeader("Cache-Control", "no-store");
    res.sendFile(enginePath);
  });

  app.use(
    "/engine-vendor/three",
    express.static(path.resolve(__dirname, "node_modules/three"), {
      fallthrough: false,
    })
  );

  app.get("/workspace-preview/*", (req, res) => {
    try {
      const wildcard = (req.params as Record<string, string>)[0] || "index.html";
      const { resolved } = resolveSafeWorkspacePath(wildcard);
      if (!fs.existsSync(resolved) || !fs.statSync(resolved).isFile()) {
        res.status(404).send("File not found in workspace.");
        return;
      }
      const ext = path.extname(resolved).toLowerCase();
      res.setHeader("Content-Type", MIME_BY_EXT[ext] || "application/octet-stream");
      res.setHeader("X-Content-Type-Options", "nosniff");
      res.setHeader("Cache-Control", "no-store");
      res.sendFile(resolved);
    } catch {
      res.status(403).send("Access denied.");
    }
  });

  app.post("/api/chat", async (req, res) => {
    const body = req.body as {
      messages?: IncomingMessage[];
      mode?: string;
      depth?: string;
    };

    const messages = Array.isArray(body?.messages) ? body.messages : [];
    if (messages.length === 0) {
      res.status(400).json({ error: "At least one message is required." });
      return;
    }

    const mode =
      body.mode === "solve" || body.mode === "web" || body.mode === "agent"
        ? body.mode
        : "chat";
    const thinkingLevel =
      body.depth === "low"
        ? ThinkingLevel.LOW
        : body.depth === "high"
          ? ThinkingLevel.HIGH
          : ThinkingLevel.MEDIUM;

    const contents: Content[] = messages
      .filter((m) => m && (m.role === "user" || m.role === "model"))
      .map((m) => {
        const parts: Part[] = [];
        if (m.image?.data && m.image?.mimeType) {
          parts.push({
            inlineData: {
              mimeType: m.image.mimeType,
              data: m.image.data,
            },
          });
        }
        if (m.text && m.text.trim().length > 0) {
          parts.push({ text: m.text });
        } else if (parts.length > 0) {
          parts.push({ text: "Please analyze this image and help solve it." });
        }
        return {
          role: m.role,
          parts,
        };
      })
      .filter((c) => (c.parts?.length ?? 0) > 0);

    if (contents.length === 0) {
      res.status(400).json({ error: "Message content cannot be empty." });
      return;
    }

    res.setHeader("Content-Type", "text/event-stream; charset=utf-8");
    res.setHeader("Cache-Control", "no-cache, no-transform");
    res.setHeader("Connection", "keep-alive");

    const sendEvent = (payload: Record<string, unknown>) => {
      res.write(`data: ${JSON.stringify(payload)}\n\n`);
    };

    const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
    const systemInstruction = buildSystemInstruction(mode);
    const attempts: Array<{ model: string; useThinking: boolean; delayMs: number }> = [
      { model: "gemini-4-hydrogen", useThinking: true, delayMs: 0 },
      { model: "gemini-3.5-flash", useThinking: false, delayMs: 0 },
      { model: "gemini-3.5-flash-lite", useThinking: false, delayMs: 200 },
    ];

    try {
      if (mode === "agent") {
        const loopContents: Content[] = [...contents];
        const MAX_STEPS = 12;
        let stepCounter = 0;
        let explicitPreview: string | null = null;
        let wroteIndexHtml = false;
        let finalSent = false;

        for (let step = 0; step < MAX_STEPS; step++) {
          let response = null as Awaited<ReturnType<typeof ai.models.generateContent>> | null;
          let stepErr: unknown;

          for (const attempt of attempts) {
            if (attempt.delayMs > 0) {
              await sleep(attempt.delayMs);
            }
            try {
              response = await ai.models.generateContent({
                model: attempt.model,
                contents: loopContents,
                config: {
                  systemInstruction,
                  ...(attempt.useThinking ? { thinkingConfig: { thinkingLevel } } : {}),
                  tools: [{ functionDeclarations: AGENT_TOOL_DECLARATIONS }],
                },
              });
              stepErr = undefined;
              break;
            } catch (err) {
              stepErr = err;
              if (!isTransientUnavailable(err)) {
                throw err;
              }
            }
          }

          if (stepErr || !response) {
            throw stepErr || new Error("Agent could not reach AI service.");
          }

          const functionCalls = response.functionCalls;
          const modelContent = response.candidates?.[0]?.content;

          if (!functionCalls || functionCalls.length === 0) {
            const finalText = (response.text ?? "").trim();
            if (finalText) {
              sendEvent({ type: "chunk", text: finalText });
              finalSent = true;
            }
            break;
          }

          if (modelContent) {
            loopContents.push(modelContent);
          }

          const functionResponseParts: Part[] = [];

          for (const fc of functionCalls) {
            stepCounter += 1;
            const stepId = `tool-${Date.now()}-${stepCounter}`;
            const toolName = fc.name || "unknown";
            const args = (fc.args ?? {}) as Record<string, unknown>;

            let summary = toolName;
            if (toolName === "write_file") summary = `write ${String(args.filePath || "")}`;
            else if (toolName === "read_file") summary = `read ${String(args.filePath || "")}`;
            else if (toolName === "delete_file") summary = `delete ${String(args.filePath || "")}`;
            else if (toolName === "list_files") summary = `list ${String(args.dirPath || ".")}`;
            else if (toolName === "run_command") {
              const cmdArgs = Array.isArray(args.args) ? args.args.join(" ") : "";
              summary = `${String(args.command || "")} ${cmdArgs}`.trim();
            } else if (toolName === "set_preview_entry") {
              summary = `preview ${String(args.entryFile || "index.html")}`;
            } else if (toolName === "get_game_engine_docs") {
              summary = `engine docs (${String(args.topic || "all")})`;
            }

            sendEvent({ type: "tool_start", id: stepId, tool: toolName, summary });

            let resultPayload: Record<string, unknown> = {};
            let status: "done" | "error" = "done";
            let outputPreview = "";

            try {
              if (toolName === "list_files") {
                const files = listWorkspaceFiles(
                  typeof args.dirPath === "string" ? args.dirPath : "."
                );
                resultPayload = { files };
                outputPreview =
                  files.length === 0
                    ? "(empty workspace)"
                    : files.map((f) => f.path).join("\n");
              } else if (toolName === "read_file") {
                const file = readWorkspaceFile(String(args.filePath || ""));
                resultPayload = file;
                outputPreview = `Read ${file.path} (${file.content.length} chars)`;
              } else if (toolName === "write_file") {
                const wrote = writeWorkspaceFile(
                  String(args.filePath || ""),
                  String(args.content ?? "")
                );
                resultPayload = wrote;
                outputPreview = `Wrote ${wrote.path} (${wrote.bytes} bytes)`;
                if (wrote.path.toLowerCase() === "index.html") {
                  wroteIndexHtml = true;
                }
                sendEvent({ type: "workspace_updated", files: listWorkspaceFiles() });
              } else if (toolName === "delete_file") {
                const deleted = deleteWorkspaceFile(String(args.filePath || ""));
                resultPayload = deleted;
                outputPreview = deleted.deleted
                  ? `Deleted ${deleted.path}`
                  : `Not found: ${deleted.path}`;
                sendEvent({ type: "workspace_updated", files: listWorkspaceFiles() });
              } else if (toolName === "run_command") {
                const cmdArgs = Array.isArray(args.args)
                  ? args.args.map((a) => String(a))
                  : [];
                const execRes = await runSafeWorkspaceCommand(
                  String(args.command || ""),
                  cmdArgs
                );
                resultPayload = execRes;
                outputPreview = [execRes.stdout, execRes.stderr].filter(Boolean).join("\n") ||
                  `Exit code ${execRes.exitCode}`;
                if (execRes.exitCode !== 0) {
                  status = "error";
                }
              } else if (toolName === "set_preview_entry") {
                const { relative } = resolveSafeWorkspacePath(
                  String(args.entryFile || "index.html")
                );
                explicitPreview = relative;
                resultPayload = { entryFile: relative };
                outputPreview = `Preview entry set to ${relative}`;
                sendEvent({ type: "preview_entry", entryFile: relative });
              } else if (toolName === "get_game_engine_docs") {
                const docs = getGameEngineDocs(
                  typeof args.topic === "string" ? args.topic : "all"
                );
                resultPayload = { docs };
                outputPreview = `Loaded engine reference (${docs.length} chars)`;
              } else {
                throw new Error(`Unknown tool: ${toolName}`);
              }
            } catch (toolErr) {
              status = "error";
              const errMsg =
                toolErr instanceof Error ? toolErr.message : "Tool execution failed.";
              resultPayload = { error: errMsg };
              outputPreview = errMsg;
            }

            sendEvent({
              type: "tool_result",
              id: stepId,
              tool: toolName,
              status,
              summary,
              output: outputPreview.slice(0, 1200),
            });

            functionResponseParts.push({
              functionResponse: {
                id: fc.id,
                name: toolName,
                response: resultPayload,
              },
            });
          }

          loopContents.push({
            role: "user",
            parts: functionResponseParts,
          });
        }

        if (!explicitPreview && wroteIndexHtml) {
          sendEvent({ type: "preview_entry", entryFile: "index.html" });
        }

        if (!finalSent) {
          sendEvent({
            type: "chunk",
            text: "Workspace tasks completed. You can inspect the generated files, run commands in the Terminal tab, or interact with the Live Preview.",
          });
        }

        sendEvent({ type: "done" });
        res.end();
        return;
      }

      let sentAnyChunk = false;
      const seenUrls = new Set<string>();
      const collectedSources: GroundingSource[] = [];
      let lastErr: unknown;

      for (const attempt of attempts) {
        if (attempt.delayMs > 0) {
          await sleep(attempt.delayMs);
        }
        try {
          const responseStream = await ai.models.generateContentStream({
            model: attempt.model,
            contents,
            config: {
              systemInstruction,
              ...(attempt.useThinking ? { thinkingConfig: { thinkingLevel } } : {}),
              ...(mode === "web" ? { tools: [{ googleSearch: {} }] } : {}),
            },
          });

          for await (const chunk of responseStream) {
            if (chunk.text) {
              sentAnyChunk = true;
              sendEvent({ type: "chunk", text: chunk.text });
            }

            const groundingChunks = chunk.candidates?.[0]?.groundingMetadata?.groundingChunks;
            if (Array.isArray(groundingChunks)) {
              for (const gChunk of groundingChunks) {
                const uri = gChunk?.web?.uri;
                const title = gChunk?.web?.title;
                if (uri && !seenUrls.has(uri)) {
                  seenUrls.add(uri);
                  collectedSources.push({
                    title: title || uri,
                    url: uri,
                  });
                }
              }
            }
          }

          lastErr = undefined;
          break;
        } catch (err) {
          lastErr = err;
          if (sentAnyChunk || !isTransientUnavailable(err)) {
            throw err;
          }
        }
      }

      if (lastErr) {
        throw lastErr;
      }

      if (collectedSources.length > 0) {
        sendEvent({ type: "sources", sources: collectedSources });
      }
      sendEvent({ type: "done" });
      res.end();
    } catch (err) {
      const formatted = formatApiError(err);
      sendEvent({ type: "error", message: formatted.message, status: formatted.status });
      res.end();
    }
  });

  app.post("/api/transcribe", async (req, res) => {
    try {
      const body = req.body as { audioData?: string; mimeType?: string };
      if (!body?.audioData || !body?.mimeType) {
        res.status(400).json({ error: "Audio data and mimeType are required." });
        return;
      }

      const response = await ai.models.generateContent({
        model: "gemini-3.5-transcribe",
        contents: {
          parts: [
            {
              inlineData: {
                mimeType: body.mimeType,
                data: body.audioData,
              },
            },
            {
              text: "Transcribe this audio accurately in its original language (Hindi, Hinglish, or English). Return only the transcribed words without extra commentary.",
            },
          ],
        },
      });

      res.json({ text: (response.text ?? "").trim() });
    } catch (err) {
      const formatted = formatApiError(err);
      res.status(formatted.status).json({ error: formatted.message });
    }
  });

  app.post("/api/tts", async (req, res) => {
    try {
      const body = req.body as { text?: string; voice?: string };
      const rawText = typeof body?.text === "string" ? body.text : "";
      const spokenText = cleanMarkdownForSpeech(rawText);

      if (!spokenText) {
        res.status(400).json({ error: "Text for speech synthesis cannot be empty." });
        return;
      }

      const voiceName = body?.voice && ALLOWED_VOICES.has(body.voice) ? body.voice : "Kore";

      const response = await ttsAi.models.generateContent({
        model: "gemini-3.8-flash-lite-tts",
        contents: [
          {
            role: "user",
            parts: [
              {
                text: spokenText,
                speechMetadata: {
                  style: "Warm, natural, clear conversational assistant",
                },
              },
            ],
          },
        ],
        config: {
          responseModalities: ["AUDIO"],
          speechConfig: {
            voiceConfig: {
              prebuiltVoiceConfig: { voiceName },
            },
          },
        },
      });

      const audioBase64 = response.candidates?.[0]?.content?.parts?.[0]?.inlineData?.data;
      if (!audioBase64) {
        res.status(502).json({ error: "Speech generation did not return audio data." });
        return;
      }

      res.json({ audioBase64, mimeType: "audio/wav" });
    } catch (err) {
      const formatted = formatApiError(err);
      res.status(formatted.status).json({ error: formatted.message });
    }
  });

  if (process.env.NODE_ENV !== "production") {
    const { createServer: createViteServer } = await import("vite");
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: "spa",
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, "dist");
    if (fs.existsSync(distDir)) {
      app.use(express.static(distDir));
      app.get("*", (_req, res) => {
        res.sendFile(path.join(distDir, "index.html"));
      });
    }
  }

  const port = Number(process.env.PORT) || 3000;
  app.listen(port, "0.0.0.0", () => {
    console.log(`Varta server listening on http://0.0.0.0:${port}`);
  });
}

startServer().catch((err) => {
  console.error("Failed to start Varta server:", err);
  process.exit(1);
});
