import { execFile } from "child_process";
import fs from "fs";
import path from "path";
import { promisify } from "util";
import { Type, type FunctionDeclaration } from "@google/genai";

const execFileAsync = promisify(execFile);

export const WORKSPACE_ROOT = path.resolve(process.cwd(), "agent-workspace");

export function ensureWorkspaceRoot(): string {
  if (!fs.existsSync(WORKSPACE_ROOT)) {
    fs.mkdirSync(WORKSPACE_ROOT, { recursive: true });
  }
  return WORKSPACE_ROOT;
}

export function resolveSafeWorkspacePath(rawInputPath: string): {
  resolved: string;
  relative: string;
} {
  const root = ensureWorkspaceRoot();
  const realRoot = fs.realpathSync(root);

  if (typeof rawInputPath !== "string" || rawInputPath.includes("\0")) {
    throw new Error("Invalid file path.");
  }

  const trimmed = rawInputPath.trim().replace(/^\/+/, "");
  const target = trimmed === "" || trimmed === "." ? root : path.resolve(root, trimmed);

  if (target !== root && !target.startsWith(root + path.sep)) {
    throw new Error("Access denied: path must remain inside the agent workspace.");
  }

  // Verify realpath of deepest existing ancestor to prevent symlink traversal
  let checkPath = target;
  while (!fs.existsSync(checkPath)) {
    const parent = path.dirname(checkPath);
    if (parent === checkPath) break;
    checkPath = parent;
  }
  const realCheck = fs.realpathSync(checkPath);
  if (realCheck !== realRoot && !realCheck.startsWith(realRoot + path.sep)) {
    throw new Error("Access denied: symlink escapes the agent workspace.");
  }

  const relative = target === root ? "." : path.relative(root, target).replace(/\\/g, "/");
  return { resolved: target, relative };
}

export interface WorkspaceFileEntry {
  path: string;
  name: string;
  size: number;
  updatedAt: number;
}

export function listWorkspaceFiles(subDir = "."): WorkspaceFileEntry[] {
  const root = ensureWorkspaceRoot();
  const { resolved } = resolveSafeWorkspacePath(subDir);
  if (!fs.existsSync(resolved)) {
    return [];
  }

  const results: WorkspaceFileEntry[] = [];
  const walk = (dir: string) => {
    const entries = fs.readdirSync(dir, { withFileTypes: true });
    for (const entry of entries) {
      if (entry.name.startsWith(".")) continue;
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        walk(full);
      } else if (entry.isFile()) {
        const stat = fs.statSync(full);
        results.push({
          path: path.relative(root, full).replace(/\\/g, "/"),
          name: entry.name,
          size: stat.size,
          updatedAt: stat.mtimeMs,
        });
      }
    }
  };

  const stat = fs.statSync(resolved);
  if (stat.isDirectory()) {
    walk(resolved);
  }
  return results.sort((a, b) => a.path.localeCompare(b.path));
}

export function readWorkspaceFile(filePath: string): { path: string; content: string } {
  const { resolved, relative } = resolveSafeWorkspacePath(filePath);
  if (!fs.existsSync(resolved) || !fs.statSync(resolved).isFile()) {
    throw new Error(`File not found: ${relative}`);
  }
  const content = fs.readFileSync(resolved, "utf-8");
  return {
    path: relative,
    content: content.length > 50000 ? `${content.slice(0, 50000)}\n... [truncated]` : content,
  };
}

export function writeWorkspaceFile(
  filePath: string,
  content: string
): { path: string; bytes: number } {
  if (typeof content !== "string") {
    throw new Error("File content must be a string.");
  }
  if (Buffer.byteLength(content, "utf-8") > 1024 * 1024) {
    throw new Error("File size limit exceeded (max 1 MB per file).");
  }
  const { resolved, relative } = resolveSafeWorkspacePath(filePath);
  if (relative === ".") {
    throw new Error("Cannot overwrite the workspace root directory.");
  }
  fs.mkdirSync(path.dirname(resolved), { recursive: true });
  fs.writeFileSync(resolved, content, "utf-8");
  return { path: relative, bytes: Buffer.byteLength(content, "utf-8") };
}

export function deleteWorkspaceFile(filePath: string): { path: string; deleted: boolean } {
  const { resolved, relative } = resolveSafeWorkspacePath(filePath);
  if (relative === ".") {
    throw new Error("Cannot delete the workspace root directory.");
  }
  if (!fs.existsSync(resolved)) {
    return { path: relative, deleted: false };
  }
  const stat = fs.statSync(resolved);
  if (stat.isDirectory()) {
    fs.rmSync(resolved, { recursive: true, force: true });
  } else {
    fs.unlinkSync(resolved);
  }
  return { path: relative, deleted: true };
}

export function resetWorkspace(): void {
  const root = ensureWorkspaceRoot();
  for (const entry of fs.readdirSync(root)) {
    fs.rmSync(path.join(root, entry), { recursive: true, force: true });
  }
}

const ALLOWED_COMMANDS = new Set([
  "node",
  "python3",
  "ls",
  "cat",
  "wc",
  "head",
  "tail",
  "find",
  "echo",
]);

const BLOCKED_SCRIPT_FLAGS = new Set(["-e", "--eval", "-p", "--print", "-c"]);

export async function runSafeWorkspaceCommand(
  command: string,
  args: string[] = []
): Promise<{ command: string; exitCode: number; stdout: string; stderr: string }> {
  const root = ensureWorkspaceRoot();
  const trimmedCmd = (command || "").trim();

  if (!ALLOWED_COMMANDS.has(trimmedCmd)) {
    throw new Error(
      `Command "${trimmedCmd}" is not permitted. Allowed commands: ${Array.from(
        ALLOWED_COMMANDS
      ).join(", ")}`
    );
  }

  const safeArgs = Array.isArray(args)
    ? args.map((a) => String(a)).filter((a) => a.length > 0)
    : [];

  for (const arg of safeArgs) {
    if (arg.includes("\0")) {
      throw new Error("Invalid command argument.");
    }
    if (arg.includes("..")) {
      throw new Error("Parent directory traversal (..) is not allowed in command arguments.");
    }
    if (path.isAbsolute(arg)) {
      throw new Error("Absolute paths are not allowed in workspace commands.");
    }
    if ((trimmedCmd === "node" || trimmedCmd === "python3") && BLOCKED_SCRIPT_FLAGS.has(arg)) {
      throw new Error(`Flag "${arg}" is disabled; write a file and run it directly instead.`);
    }
  }

  try {
    const { stdout, stderr } = await execFileAsync(trimmedCmd, safeArgs, {
      cwd: root,
      shell: false,
      timeout: 6000,
      maxBuffer: 256 * 1024,
    });
    return {
      command: [trimmedCmd, ...safeArgs].join(" "),
      exitCode: 0,
      stdout: stdout.slice(0, 8000),
      stderr: stderr.slice(0, 4000),
    };
  } catch (err) {
    const execErr = err as { code?: number; stdout?: string; stderr?: string; message?: string };
    return {
      command: [trimmedCmd, ...safeArgs].join(" "),
      exitCode: typeof execErr.code === "number" ? execErr.code : 1,
      stdout: String(execErr.stdout || "").slice(0, 8000),
      stderr: String(execErr.stderr || execErr.message || "Command failed").slice(0, 4000),
    };
  }
}

export const AGENT_TOOL_DECLARATIONS: FunctionDeclaration[] = [
  {
    name: "list_files",
    description:
      "List all files currently in the isolated project workspace. Use this before reading or editing files.",
    parameters: {
      type: Type.OBJECT,
      properties: {
        dirPath: {
          type: Type.STRING,
          description: "Optional subdirectory relative to workspace root. Defaults to '.'",
        },
      },
    },
  },
  {
    name: "read_file",
    description: "Read the text contents of a file inside the project workspace.",
    parameters: {
      type: Type.OBJECT,
      properties: {
        filePath: {
          type: Type.STRING,
          description: "Relative file path inside the workspace, e.g. 'index.html' or 'src/game.js'",
        },
      },
      required: ["filePath"],
    },
  },
  {
    name: "write_file",
    description:
      "Create or overwrite a file in the project workspace. Automatically creates parent directories. Use complete, working code.",
    parameters: {
      type: Type.OBJECT,
      properties: {
        filePath: {
          type: Type.STRING,
          description: "Relative file path inside the workspace, e.g. 'index.html', 'style.css', 'game.js'",
        },
        content: {
          type: Type.STRING,
          description: "Complete file content to write.",
        },
      },
      required: ["filePath", "content"],
    },
  },
  {
    name: "delete_file",
    description: "Delete a file or folder inside the project workspace.",
    parameters: {
      type: Type.OBJECT,
      properties: {
        filePath: {
          type: Type.STRING,
          description: "Relative path to delete.",
        },
      },
      required: ["filePath"],
    },
  },
  {
    name: "run_command",
    description:
      "Run a safe CLI command inside the project workspace to inspect files or test scripts. Allowed commands: node, python3, ls, cat, wc, head, tail, find, echo.",
    parameters: {
      type: Type.OBJECT,
      properties: {
        command: {
          type: Type.STRING,
          description: "Base command name from the allowed list (e.g. 'node', 'python3', 'ls').",
        },
        args: {
          type: Type.ARRAY,
          items: { type: Type.STRING },
          description: "Array of command arguments (e.g. ['game.js']).",
        },
      },
      required: ["command"],
    },
  },
  {
    name: "set_preview_entry",
    description:
      "Set the HTML entry file (e.g. 'index.html') to display in the Live Preview panel for web apps, 2D games, 3D games, sculpting studios, and VFX scenes.",
    parameters: {
      type: Type.OBJECT,
      properties: {
        entryFile: {
          type: Type.STRING,
          description: "Relative path to the HTML entry file inside the workspace, e.g. 'index.html'.",
        },
      },
      required: ["entryFile"],
    },
  },
  {
    name: "get_game_engine_docs",
    description:
      "Get the exact local importmap and API reference for Varta's built-in 2D/3D Game Engine, Three.js, Sculpting, Animation, VFX/Shaders, and Procedural Audio modules.",
    parameters: {
      type: Type.OBJECT,
      properties: {
        topic: {
          type: Type.STRING,
          description:
            "Module topic: 'all', '3d_studio', 'sculpting', 'animation', 'vfx_shaders', '2d_engine', or 'audio'.",
        },
      },
    },
  },
];

export function getGameEngineDocs(topic = "all"): string {
  const header = `REQUIRED HTML IMPORTMAP (use inside <head> of index.html for all 3D/Engine projects; ZERO external CDNs):
<script type="importmap">
{
  "imports": {
    "three": "/engine-vendor/three/build/three.module.js",
    "three/addons/": "/engine-vendor/three/examples/jsm/",
    "varta-engine": "/engine-vendor/varta-engine.js"
  }
}
</script>
Then in <script type="module">:
import { THREE, createStudio3D, SculptToolkit, createCharacterRig, ParticleSystem, createShaderVFX, create2DGameEngine, AudioSynth, Spring, fbm3D } from "varta-engine";
`;

  const sections: Record<string, string> = {
    "3d_studio": `3D STUDIO & RENDERING:
const studio = createStudio3D(container, { bg: 0x0b1020, fogDensity: 0.014, fov: 50, cameraPos: [0, 4.5, 9.5], target: [0, 1, 0], bloom: true, bloomStrength: 0.65, orbit: true });
// studio exposes: { scene, camera, renderer, controls, composer, bloomPass, keyLight, isSoftwareGl, start(fn), stop(), dispose() }
studio.start((dt, elapsed) => { /* update game/animation/VFX */ });
- Always build 3-12 part composite THREE.Group models (never single raw primitives), vary roughness >= 0.25, pivot at bottom-center.`,

    sculpting: `3D MODEL SCULPTING & GLB EXPORT:
const geom = new THREE.IcosahedronGeometry(1.6, 5); // high-res mesh for sculpting
const mat = new THREE.MeshStandardMaterial({ color: 0xc28e70, roughness: 0.45, metalness: 0.1 });
const mesh = SculptToolkit.createSculptMesh(geom, mat);
// Procedural noise displacement (rocks, creatures, terrain):
SculptToolkit.displaceNoise(geom, { scale: 1.6, amplitude: 0.25, octaves: 4 });
// Interactive raycast brush sculpting on pointer drag:
// mode: 'inflate' | 'carve' | 'smooth' | 'flatten' | 'pinch', mirrorX: true
SculptToolkit.applyBrush(mesh, hit.point, { radius: 0.55, strength: 0.08, mode: 'inflate', mirrorX: true });
SculptToolkit.resetSculpt(mesh);
SculptToolkit.exportGLB(studio.scene, 'my-sculpture.glb');`,

    animation: `ANIMATION & SKELETAL RIGGING:
// 1. Articulated Character Rig with built-in state blending:
const rig = createCharacterRig({ primaryColor: 0x2563eb, secondaryColor: 0x1e293b, accentColor: 0x38bdf8 });
studio.scene.add(rig.root);
rig.updateAnimation(dt, 'walk', 1.2); // states: 'idle' | 'walk' | 'run' | 'jump' | 'attack'
// 2. Three.js AnimationMixer + KeyframeTracks:
// THREE.NumberKeyframeTrack, VectorKeyframeTrack, QuaternionKeyframeTrack, THREE.AnimationClip, THREE.AnimationMixer
// 3. Spring kinematics:
const s = new Spring(140, 14, 0); s.target = 1; const val = s.update(dt);`,

    vfx_shaders: `VFX PARTICLES & GLSL SHADERS:
// 1. GPU Particle System (additive glow particles):
const vfx = new ParticleSystem(studio.scene, 800);
vfx.emitBurst(new THREE.Vector3(0, 1, 0), 32, { color: 0x38bdf8, speed: 5, spread: 1, life: 0.8, gravity: -4 });
vfx.update(dt); // call every frame!
// 2. Ready-made GLSL Shader VFX ('hologram' | 'portal' | 'plasma'):
const shaderMat = createShaderVFX('portal', 0x38bdf8);
// Update shaderMat.uniforms.uTime.value = elapsed; every frame!
// 3. Or write custom THREE.ShaderMaterial / material.onBeforeCompile.`,

    "2d_engine": `2D GAME ENGINE (High-DPI Canvas + Particles + Shake + Input):
const eng = create2DGameEngine(container, { bg: '#090d16' });
// eng exposes: { canvas, ctx, keys, pointer, getSize(), emitParticles(x, y, count, color, speed), triggerShake(amount, duration), start(update, render), stop() }
eng.start(
  (dt, { width, height, keys, pointer }) => { /* physics, collisions, AI */ },
  (ctx, { width, height }) => { /* draw sprites, HUD */ }
);`,

    audio: `PROCEDURAL WEB AUDIO SFX (Zero 404s):
const sfx = new AudioSynth();
sfx.play('jump'); // 'jump' | 'laser' | 'explosion' | 'hit' | 'coin'
sfx.muted = false;`,
  };

  if (topic && sections[topic]) {
    return `${header}\n${sections[topic]}`;
  }
  return `${header}\n${Object.values(sections).join("\n\n")}`;
}

