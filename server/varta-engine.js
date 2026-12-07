import * as THREE from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";
import { RoomEnvironment } from "three/addons/environments/RoomEnvironment.js";
import { EffectComposer } from "three/addons/postprocessing/EffectComposer.js";
import { RenderPass } from "three/addons/postprocessing/RenderPass.js";
import { UnrealBloomPass } from "three/addons/postprocessing/UnrealBloomPass.js";
import { GLTFExporter } from "three/addons/exporters/GLTFExporter.js";

export { THREE, OrbitControls, GLTFExporter };

export function detectSoftwareWebGL() {
  try {
    const canvas = document.createElement("canvas");
    const gl = canvas.getContext("webgl2") || canvas.getContext("webgl");
    if (!gl) return true;
    const ext = gl.getExtension("WEBGL_debug_renderer_info");
    const param = ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER;
    const gpu = String(gl.getParameter(param) || "");
    gl.getExtension("WEBGL_lose_context")?.loseContext();
    return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
  } catch {
    return true;
  }
}

export function createStudio3D(container, options = {}) {
  const {
    bg = 0x0b1020,
    fogDensity = 0.014,
    fov = 50,
    cameraPos = [0, 4.5, 9.5],
    target = [0, 1, 0],
    bloom = false,
    bloomStrength = 0.65,
    bloomThreshold = 0.82,
    orbit = true,
  } = options;

  const isSoftwareGl = detectSoftwareWebGL();
  const width = container.clientWidth || window.innerWidth;
  const height = container.clientHeight || window.innerHeight;

  const scene = new THREE.Scene();
  scene.background = new THREE.Color(bg);
  if (fogDensity > 0) {
    scene.fog = new THREE.FogExp2(bg, fogDensity);
  }

  const camera = new THREE.PerspectiveCamera(fov, width / height, 0.1, 400);
  camera.position.set(cameraPos[0], cameraPos[1], cameraPos[2]);

  const renderer = new THREE.WebGLRenderer({
    antialias: !isSoftwareGl,
    powerPreference: "high-performance",
  });
  renderer.setSize(width, height);
  renderer.setPixelRatio(isSoftwareGl ? 1 : Math.min(window.devicePixelRatio || 1, 2));
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.1;
  renderer.shadowMap.enabled = !isSoftwareGl;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  container.appendChild(renderer.domElement);

  // Studio environment reflections
  const pmrem = new THREE.PMREMGenerator(renderer);
  scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
  pmrem.dispose();

  // 3-point warm/cool lighting rig
  const hemi = new THREE.HemisphereLight(0xdbeafe, 0x1e293b, 0.75);
  scene.add(hemi);

  const keyLight = new THREE.DirectionalLight(0xfff4e6, 2.1);
  keyLight.position.set(8, 14, 9);
  if (!isSoftwareGl) {
    keyLight.castShadow = true;
    keyLight.shadow.mapSize.set(1024, 1024);
    keyLight.shadow.camera.left = -16;
    keyLight.shadow.camera.right = 16;
    keyLight.shadow.camera.top = 16;
    keyLight.shadow.camera.bottom = -16;
    keyLight.shadow.bias = -0.0005;
    keyLight.shadow.normalBias = 0.02;
  }
  scene.add(keyLight);

  const rimLight = new THREE.DirectionalLight(0x60a5fa, 0.85);
  rimLight.position.set(-9, 6, -10);
  scene.add(rimLight);

  let controls = null;
  if (orbit) {
    controls = new OrbitControls(camera, renderer.domElement);
    controls.target.set(target[0], target[1], target[2]);
    controls.enableDamping = !isSoftwareGl;
    controls.dampingFactor = 0.07;
    controls.update();
  }

  let composer = null;
  let bloomPass = null;
  if (bloom && !isSoftwareGl) {
    composer = new EffectComposer(renderer);
    composer.addPass(new RenderPass(scene, camera));
    bloomPass = new UnrealBloomPass(
      new THREE.Vector2(width, height),
      bloomStrength,
      0.45,
      bloomThreshold
    );
    composer.addPass(bloomPass);
  }

  const onResize = () => {
    const w = container.clientWidth || window.innerWidth;
    const h = container.clientHeight || window.innerHeight;
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
    renderer.setSize(w, h);
    if (composer) composer.setSize(w, h);
  };
  window.addEventListener("resize", onResize);

  let frameId = 0;
  let running = false;
  const clock = new THREE.Clock();

  function afterDraw(cb) {
    const gl = renderer.getContext();
    if (!gl || typeof gl.fenceSync !== "function") {
      frameId = window.setTimeout(cb, 80);
      return;
    }
    const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
    gl.flush();
    const poll = () => {
      if (!running) {
        if (sync) gl.deleteSync(sync);
        return;
      }
      const state = sync && gl.getSyncParameter(sync, gl.SYNC_STATUS);
      if (state === gl.UNSIGNALED) {
        frameId = window.setTimeout(poll, 5);
      } else {
        if (sync) gl.deleteSync(sync);
        frameId = window.setTimeout(cb, 80);
      }
    };
    frameId = window.setTimeout(poll, 5);
  }

  function start(onFrame) {
    if (running) return;
    running = true;
    clock.start();
    const tick = () => {
      if (!running) return;
      const dt = Math.min(clock.getDelta(), 0.05);
      const elapsed = clock.getElapsedTime();
      if (onFrame) onFrame(dt, elapsed);
      if (controls) controls.update();
      if (composer) composer.render();
      else renderer.render(scene, camera);
      if (isSoftwareGl) afterDraw(tick);
      else frameId = requestAnimationFrame(tick);
    };
    tick();
  }

  function stop() {
    running = false;
    cancelAnimationFrame(frameId);
    clearTimeout(frameId);
  }

  function dispose() {
    stop();
    window.removeEventListener("resize", onResize);
    controls?.dispose();
    composer?.dispose();
    renderer.dispose();
  }

  return {
    scene,
    camera,
    renderer,
    controls,
    composer,
    bloomPass,
    keyLight,
    isSoftwareGl,
    start,
    stop,
    dispose,
  };
}

// ============================================================================
// Procedural 3D Noise & Sculpting Toolkit
// ============================================================================
function hash3(x, y, z) {
  const n = Math.sin(x * 127.1 + y * 311.7 + z * 74.7) * 43758.5453123;
  return n - Math.floor(n);
}

export function noise3D(x, y, z) {
  const ix = Math.floor(x);
  const iy = Math.floor(y);
  const iz = Math.floor(z);
  const fx = x - ix;
  const fy = y - iy;
  const fz = z - iz;
  const ux = fx * fx * (3 - 2 * fx);
  const uy = fy * fy * (3 - 2 * fy);
  const uz = fz * fz * (3 - 2 * fz);

  const n000 = hash3(ix, iy, iz);
  const n100 = hash3(ix + 1, iy, iz);
  const n010 = hash3(ix, iy + 1, iz);
  const n110 = hash3(ix + 1, iy + 1, iz);
  const n001 = hash3(ix, iy, iz + 1);
  const n101 = hash3(ix + 1, iy, iz + 1);
  const n011 = hash3(ix, iy + 1, iz + 1);
  const n111 = hash3(ix + 1, iy + 1, iz + 1);

  const nx00 = n000 + (n100 - n000) * ux;
  const nx10 = n010 + (n110 - n010) * ux;
  const nx01 = n001 + (n101 - n001) * ux;
  const nx11 = n011 + (n111 - n011) * ux;
  const nxy0 = nx00 + (nx10 - nx00) * uy;
  const nxy1 = nx01 + (nx11 - nx01) * uy;
  return (nxy0 + (nxy1 - nxy0) * uz) * 2 - 1;
}

export function fbm3D(x, y, z, octaves = 4) {
  let value = 0;
  let amp = 0.5;
  let freq = 1;
  for (let i = 0; i < octaves; i++) {
    value += amp * noise3D(x * freq, y * freq, z * freq);
    freq *= 2.02;
    amp *= 0.5;
  }
  return value;
}

export const SculptToolkit = {
  createSculptMesh(geometry, material) {
    const pos = geometry.attributes.position;
    geometry.userData.basePositions = new Float32Array(pos.array);
    geometry.computeVertexNormals();
    const mesh = new THREE.Mesh(geometry, material);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    return mesh;
  },

  displaceNoise(geometry, { scale = 1.6, amplitude = 0.25, octaves = 4 } = {}) {
    const pos = geometry.attributes.position;
    const norm = geometry.attributes.normal;
    for (let i = 0; i < pos.count; i++) {
      const vx = pos.getX(i);
      const vy = pos.getY(i);
      const vz = pos.getZ(i);
      const d = fbm3D(vx * scale, vy * scale, vz * scale, octaves) * amplitude;
      pos.setXYZ(
        i,
        vx + norm.getX(i) * d,
        vy + norm.getY(i) * d,
        vz + norm.getZ(i) * d
      );
    }
    pos.needsUpdate = true;
    geometry.computeVertexNormals();
    return geometry;
  },

  applyBrush(mesh, worldPoint, { radius = 0.55, strength = 0.08, mode = "inflate", mirrorX = true } = {}) {
    const geom = mesh.geometry;
    const pos = geom.attributes.position;
    const norm = geom.attributes.normal;
    const localPt = mesh.worldToLocal(worldPoint.clone());
    const points = mirrorX && Math.abs(localPt.x) > 0.02
      ? [localPt, new THREE.Vector3(-localPt.x, localPt.y, localPt.z)]
      : [localPt];

    const v = new THREE.Vector3();
    const n = new THREE.Vector3();
    const r2 = radius * radius;

    for (const pt of points) {
      for (let i = 0; i < pos.count; i++) {
        v.fromBufferAttribute(pos, i);
        const d2 = v.distanceToSquared(pt);
        if (d2 >= r2) continue;
        const dist = Math.sqrt(d2);
        const falloff = Math.pow(1 - dist / radius, 2);
        n.fromBufferAttribute(norm, i);

        if (mode === "inflate") {
          v.addScaledVector(n, strength * falloff);
        } else if (mode === "carve") {
          v.addScaledVector(n, -strength * falloff);
        } else if (mode === "pinch") {
          v.lerp(pt, Math.min(0.45, Math.abs(strength) * falloff * 2));
        } else if (mode === "flatten") {
          const offset = v.clone().sub(pt).dot(n);
          v.addScaledVector(n, -offset * Math.min(0.5, Math.abs(strength) * 2.5) * falloff);
        } else if (mode === "smooth") {
          const base = geom.userData.basePositions;
          if (base) {
            const bx = base[i * 3];
            const by = base[i * 3 + 1];
            const bz = base[i * 3 + 2];
            v.lerp(new THREE.Vector3(bx, by, bz), Math.min(0.3, Math.abs(strength) * 1.5) * falloff);
          }
        }
        pos.setXYZ(i, v.x, v.y, v.z);
      }
    }
    pos.needsUpdate = true;
    geom.computeVertexNormals();
  },

  resetSculpt(mesh) {
    const geom = mesh.geometry;
    const base = geom.userData.basePositions;
    if (!base) return;
    geom.attributes.position.array.set(base);
    geom.attributes.position.needsUpdate = true;
    geom.computeVertexNormals();
  },

  exportGLB(object3D, filename = "varta-model.glb") {
    const exporter = new GLTFExporter();
    exporter.parse(
      object3D,
      (result) => {
        const blob =
          result instanceof ArrayBuffer
            ? new Blob([result], { type: "model/gltf-binary" })
            : new Blob([JSON.stringify(result, null, 2)], { type: "application/json" });
        const url = URL.createObjectURL(blob);
        const a = document.createElement("a");
        a.href = url;
        a.download = filename;
        a.click();
        window.setTimeout(() => URL.revokeObjectURL(url), 1000);
      },
      (err) => {
        console.error("GLB export failed:", err);
      },
      { binary: true }
    );
  },
};

// ============================================================================
// Skeletal & Procedural Animation Module
// ============================================================================
export class Spring {
  constructor(stiffness = 140, damping = 14, initial = 0) {
    this.stiffness = stiffness;
    this.damping = damping;
    this.position = initial;
    this.velocity = 0;
    this.target = initial;
  }
  update(dt) {
    const force = -this.stiffness * (this.position - this.target);
    const damp = -this.damping * this.velocity;
    this.velocity += (force + damp) * dt;
    this.position += this.velocity * dt;
    return this.position;
  }
}

export function createCharacterRig({
  primaryColor = 0x2563eb,
  secondaryColor = 0x1e293b,
  accentColor = 0x38bdf8,
} = {}) {
  const root = new THREE.Group();
  const matPrimary = new THREE.MeshStandardMaterial({ color: primaryColor, roughness: 0.35, metalness: 0.25 });
  const matSecondary = new THREE.MeshStandardMaterial({ color: secondaryColor, roughness: 0.65, metalness: 0.15 });
  const matAccent = new THREE.MeshStandardMaterial({
    color: accentColor,
    emissive: accentColor,
    emissiveIntensity: 0.55,
    roughness: 0.2,
  });

  const pelvis = new THREE.Group();
  pelvis.position.y = 0.95;
  root.add(pelvis);

  const pelvisMesh = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.2, 0.28), matSecondary);
  pelvisMesh.castShadow = true;
  pelvis.add(pelvisMesh);

  const torso = new THREE.Group();
  torso.position.y = 0.12;
  pelvis.add(torso);

  const chest = new THREE.Mesh(new THREE.BoxGeometry(0.56, 0.58, 0.32), matPrimary);
  chest.position.y = 0.3;
  chest.castShadow = true;
  torso.add(chest);

  const core = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.08, 0.06, 16), matAccent);
  core.rotation.x = Math.PI / 2;
  core.position.set(0, 0.34, 0.16);
  torso.add(core);

  const head = new THREE.Group();
  head.position.y = 0.64;
  torso.add(head);

  const helm = new THREE.Mesh(new THREE.BoxGeometry(0.36, 0.36, 0.36), matPrimary);
  helm.position.y = 0.18;
  helm.castShadow = true;
  head.add(helm);

  const visor = new THREE.Mesh(new THREE.BoxGeometry(0.3, 0.11, 0.04), matAccent);
  visor.position.set(0, 0.2, 0.18);
  head.add(visor);

  function makeLimb(w, h, d, offsetY, mat) {
    const pivot = new THREE.Group();
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
    mesh.position.y = offsetY;
    mesh.castShadow = true;
    pivot.add(mesh);
    return pivot;
  }

  const leftArm = makeLimb(0.16, 0.56, 0.18, -0.24, matSecondary);
  leftArm.position.set(-0.39, 0.54, 0);
  torso.add(leftArm);

  const rightArm = makeLimb(0.16, 0.56, 0.18, -0.24, matSecondary);
  rightArm.position.set(0.39, 0.54, 0);
  torso.add(rightArm);

  const leftLeg = makeLimb(0.2, 0.82, 0.22, -0.41, matSecondary);
  leftLeg.position.set(-0.14, -0.06, 0);
  pelvis.add(leftLeg);

  const rightLeg = makeLimb(0.2, 0.82, 0.22, -0.41, matSecondary);
  rightLeg.position.set(0.14, -0.06, 0);
  pelvis.add(rightLeg);

  let animTime = 0;
  function updateAnimation(dt, state = "idle", speed = 1) {
    animTime += dt * speed;
    if (state === "walk" || state === "run") {
      const freq = state === "run" ? 11 : 6.5;
      const amp = state === "run" ? 0.85 : 0.48;
      const s = Math.sin(animTime * freq);
      leftLeg.rotation.x = s * amp;
      rightLeg.rotation.x = -s * amp;
      leftArm.rotation.x = -s * amp * 0.85;
      rightArm.rotation.x = s * amp * 0.85;
      torso.rotation.x = state === "run" ? 0.2 : 0.08;
      pelvis.position.y = 0.95 + Math.abs(Math.cos(animTime * freq)) * (state === "run" ? 0.1 : 0.05);
      head.rotation.y = Math.sin(animTime * freq * 0.5) * 0.05;
    } else if (state === "jump") {
      leftLeg.rotation.x = -0.35;
      rightLeg.rotation.x = 0.25;
      leftArm.rotation.x = -2.2;
      rightArm.rotation.x = -2.2;
      torso.rotation.x = 0.1;
    } else if (state === "attack") {
      rightArm.rotation.x = -1.6 + Math.sin(animTime * 12) * 0.6;
      torso.rotation.y = Math.sin(animTime * 12) * 0.35;
    } else {
      const b = Math.sin(animTime * 2.2);
      pelvis.position.y = 0.95 + b * 0.025;
      torso.rotation.x = b * 0.02;
      torso.rotation.y = THREE.MathUtils.damp(torso.rotation.y, 0, 8, dt);
      leftArm.rotation.x = THREE.MathUtils.damp(leftArm.rotation.x, b * 0.05, 8, dt);
      rightArm.rotation.x = THREE.MathUtils.damp(rightArm.rotation.x, -b * 0.05, 8, dt);
      leftLeg.rotation.x = THREE.MathUtils.damp(leftLeg.rotation.x, 0, 8, dt);
      rightLeg.rotation.x = THREE.MathUtils.damp(rightLeg.rotation.x, 0, 8, dt);
    }
  }

  return {
    root,
    parts: { pelvis, torso, head, leftArm, rightArm, leftLeg, rightLeg, visor, core },
    updateAnimation,
  };
}

// ============================================================================
// VFX & Custom Shader Engine
// ============================================================================
function createRadialSpriteTexture() {
  const canvas = document.createElement("canvas");
  canvas.width = 64;
  canvas.height = 64;
  const ctx = canvas.getContext("2d");
  const grad = ctx.createRadialGradient(32, 32, 0, 32, 32, 32);
  grad.addColorStop(0, "rgba(255,255,255,1)");
  grad.addColorStop(0.35, "rgba(255,255,255,0.75)");
  grad.addColorStop(1, "rgba(255,255,255,0)");
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 64, 64);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export class ParticleSystem {
  constructor(scene, maxParticles = 800) {
    this.max = maxParticles;
    this.particles = [];
    this.positions = new Float32Array(maxParticles * 3);
    this.colors = new Float32Array(maxParticles * 3);

    this.geometry = new THREE.BufferGeometry();
    this.geometry.setAttribute("position", new THREE.BufferAttribute(this.positions, 3));
    this.geometry.setAttribute("color", new THREE.BufferAttribute(this.colors, 3));

    this.material = new THREE.PointsMaterial({
      size: 0.35,
      map: createRadialSpriteTexture(),
      vertexColors: true,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });

    this.points = new THREE.Points(this.geometry, this.material);
    this.points.frustumCulled = false;
    scene.add(this.points);
  }

  emitBurst(origin, count = 24, {
    color = 0x38bdf8,
    speed = 4,
    spread = 1,
    life = 0.8,
    gravity = -4,
  } = {}) {
    const col = new THREE.Color(color);
    for (let i = 0; i < count; i++) {
      if (this.particles.length >= this.max) this.particles.shift();
      const theta = Math.random() * Math.PI * 2;
      const phi = Math.acos(2 * Math.random() - 1);
      const mag = speed * (0.4 + Math.random() * 0.8);
      this.particles.push({
        x: origin.x + (Math.random() - 0.5) * 0.1 * spread,
        y: origin.y + (Math.random() - 0.5) * 0.1 * spread,
        z: origin.z + (Math.random() - 0.5) * 0.1 * spread,
        vx: Math.sin(phi) * Math.cos(theta) * mag * spread,
        vy: Math.abs(Math.cos(phi)) * mag + 0.5,
        vz: Math.sin(phi) * Math.sin(theta) * mag * spread,
        gravity,
        life: life * (0.7 + Math.random() * 0.6),
        maxLife: life,
        r: col.r,
        g: col.g,
        b: col.b,
      });
    }
  }

  update(dt) {
    for (let i = this.particles.length - 1; i >= 0; i--) {
      const p = this.particles[i];
      p.life -= dt;
      if (p.life <= 0) {
        this.particles.splice(i, 1);
        continue;
      }
      p.vy += p.gravity * dt;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.z += p.vz * dt;
    }

    for (let i = 0; i < this.max; i++) {
      const p = this.particles[i];
      if (p) {
        const fade = Math.max(0, p.life / p.maxLife);
        this.positions[i * 3] = p.x;
        this.positions[i * 3 + 1] = p.y;
        this.positions[i * 3 + 2] = p.z;
        this.colors[i * 3] = p.r * fade;
        this.colors[i * 3 + 1] = p.g * fade;
        this.colors[i * 3 + 2] = p.b * fade;
      } else {
        this.positions[i * 3] = 0;
        this.positions[i * 3 + 1] = -9999;
        this.positions[i * 3 + 2] = 0;
      }
    }
    this.geometry.attributes.position.needsUpdate = true;
    this.geometry.attributes.color.needsUpdate = true;
  }
}

export function createShaderVFX(preset = "hologram", colorHex = 0x38bdf8) {
  const baseColor = new THREE.Color(colorHex);
  const shaders = {
    hologram: {
      vertexShader: `
        varying vec3 vNormal;
        varying vec3 vWorldPos;
        varying vec2 vUv;
        uniform float uTime;
        void main() {
          vUv = uv;
          vec3 pos = position;
          pos.x += sin(pos.y * 8.0 + uTime * 5.0) * 0.015;
          vNormal = normalize(normalMatrix * normal);
          vec4 wp = modelMatrix * vec4(pos, 1.0);
          vWorldPos = wp.xyz;
          gl_Position = projectionMatrix * viewMatrix * wp;
        }
      `,
      fragmentShader: `
        varying vec3 vNormal;
        varying vec3 vWorldPos;
        varying vec2 vUv;
        uniform float uTime;
        uniform vec3 uColor;
        void main() {
          vec3 viewDir = normalize(cameraPosition - vWorldPos);
          float fresnel = pow(1.0 - abs(dot(viewDir, vNormal)), 2.2);
          float scan = sin(vWorldPos.y * 28.0 - uTime * 6.0) * 0.5 + 0.5;
          float alpha = clamp(fresnel * 0.85 + scan * 0.25, 0.12, 0.95);
          gl_FragColor = vec4(uColor * (1.1 + scan * 0.5), alpha);
        }
      `,
    },
    portal: {
      vertexShader: `
        varying vec2 vUv;
        void main() {
          vUv = uv;
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }
      `,
      fragmentShader: `
        varying vec2 vUv;
        uniform float uTime;
        uniform vec3 uColor;
        void main() {
          vec2 p = vUv - 0.5;
          float r = length(p) * 2.0;
          float a = atan(p.y, p.x);
          float swirl = sin(a * 5.0 - r * 12.0 + uTime * 4.0) * 0.5 + 0.5;
          float ring = smoothstep(1.0, 0.2, r) * (0.4 + 0.6 * swirl);
          vec3 col = mix(uColor, vec3(1.0), smoothstep(0.65, 1.0, swirl) * 0.45);
          gl_FragColor = vec4(col * 1.4, ring * (1.0 - smoothstep(0.85, 1.0, r)));
        }
      `,
    },
    plasma: {
      vertexShader: `
        varying vec2 vUv;
        varying vec3 vNormal;
        uniform float uTime;
        void main() {
          vUv = uv;
          vNormal = normalize(normalMatrix * normal);
          vec3 pos = position + normal * sin(position.x * 4.0 + uTime * 3.0) * 0.05;
          gl_Position = projectionMatrix * modelViewMatrix * vec4(pos, 1.0);
        }
      `,
      fragmentShader: `
        varying vec2 vUv;
        varying vec3 vNormal;
        uniform float uTime;
        uniform vec3 uColor;
        void main() {
          float w1 = sin(vUv.x * 12.0 + uTime * 2.2);
          float w2 = cos(vUv.y * 12.0 - uTime * 1.8);
          float v = (w1 + w2) * 0.25 + 0.5;
          vec3 hot = mix(uColor, vec3(1.0, 0.9, 0.5), pow(v, 2.0));
          gl_FragColor = vec4(hot, 0.95);
        }
      `,
    },
  };

  const selected = shaders[preset] || shaders.hologram;
  return new THREE.ShaderMaterial({
    uniforms: {
      uTime: { value: 0 },
      uColor: { value: baseColor },
    },
    vertexShader: selected.vertexShader,
    fragmentShader: selected.fragmentShader,
    transparent: true,
    side: THREE.DoubleSide,
    blending: preset === "plasma" ? THREE.NormalBlending : THREE.AdditiveBlending,
    depthWrite: preset === "plasma",
  });
}

// ============================================================================
// 2D Game Engine Module
// ============================================================================
export function create2DGameEngine(container, { bg = "#090d16" } = {}) {
  const canvas = document.createElement("canvas");
  canvas.style.width = "100%";
  canvas.style.height = "100%";
  canvas.style.display = "block";
  container.appendChild(canvas);

  const ctx = canvas.getContext("2d");
  const keys = new Set();
  const pointer = { x: 0, y: 0, down: false };
  const particles = [];
  let shakeTime = 0;
  let shakeAmp = 0;

  let width = 800;
  let height = 600;

  const resize = () => {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    width = container.clientWidth || window.innerWidth;
    height = container.clientHeight || window.innerHeight;
    canvas.width = Math.floor(width * dpr);
    canvas.height = Math.floor(height * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  };
  resize();
  window.addEventListener("resize", resize);

  window.addEventListener("keydown", (e) => keys.add(e.code));
  window.addEventListener("keyup", (e) => keys.delete(e.code));
  canvas.addEventListener("pointermove", (e) => {
    const rect = canvas.getBoundingClientRect();
    pointer.x = e.clientX - rect.left;
    pointer.y = e.clientY - rect.top;
  });
  canvas.addEventListener("pointerdown", (e) => {
    const rect = canvas.getBoundingClientRect();
    pointer.x = e.clientX - rect.left;
    pointer.y = e.clientY - rect.top;
    pointer.down = true;
  });
  window.addEventListener("pointerup", () => {
    pointer.down = false;
  });

  function emitParticles(x, y, count = 16, color = "#38bdf8", speed = 180) {
    for (let i = 0; i < count; i++) {
      const a = Math.random() * Math.PI * 2;
      const s = speed * (0.3 + Math.random() * 0.7);
      particles.push({
        x,
        y,
        vx: Math.cos(a) * s,
        vy: Math.sin(a) * s,
        r: 2 + Math.random() * 3,
        life: 0.4 + Math.random() * 0.4,
        maxLife: 0.8,
        color,
      });
    }
  }

  function triggerShake(amount = 8, duration = 0.18) {
    shakeAmp = amount;
    shakeTime = duration;
  }

  let raf = 0;
  let last = performance.now();
  function start(update, render) {
    const tick = (now) => {
      const dt = Math.min((now - last) / 1000, 0.05);
      last = now;

      for (let i = particles.length - 1; i >= 0; i--) {
        const p = particles[i];
        p.life -= dt;
        if (p.life <= 0) {
          particles.splice(i, 1);
          continue;
        }
        p.x += p.vx * dt;
        p.y += p.vy * dt;
        p.vx *= 0.96;
        p.vy *= 0.96;
      }

      if (shakeTime > 0) shakeTime = Math.max(0, shakeTime - dt);

      update(dt, { width, height, keys, pointer });

      ctx.save();
      ctx.fillStyle = bg;
      ctx.fillRect(0, 0, width, height);

      if (shakeTime > 0) {
        ctx.translate(
          (Math.random() - 0.5) * shakeAmp * 2,
          (Math.random() - 0.5) * shakeAmp * 2
        );
      }

      render(ctx, { width, height, keys, pointer });

      for (const p of particles) {
        ctx.globalAlpha = Math.max(0, p.life / p.maxLife);
        ctx.fillStyle = p.color;
        ctx.beginPath();
        ctx.arc(p.x, p.y, p.r, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.globalAlpha = 1;
      ctx.restore();

      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
  }

  function stop() {
    cancelAnimationFrame(raf);
  }

  return {
    canvas,
    ctx,
    keys,
    pointer,
    getSize: () => ({ width, height }),
    emitParticles,
    triggerShake,
    start,
    stop,
  };
}

// ============================================================================
// Procedural Web Audio SFX Synthesizer
// ============================================================================
export class AudioSynth {
  constructor() {
    this.ctx = null;
    this.muted = false;
  }

  _ensure() {
    if (!this.ctx && typeof window !== "undefined") {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (AC) this.ctx = new AC();
    }
    if (this.ctx && this.ctx.state === "suspended") {
      this.ctx.resume().catch(() => {});
    }
    return this.ctx;
  }

  play(effect = "coin") {
    if (this.muted) return;
    const ctx = this._ensure();
    if (!ctx) return;

    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.connect(gain);
    gain.connect(ctx.destination);

    if (effect === "jump") {
      osc.type = "sine";
      osc.frequency.setValueAtTime(220, now);
      osc.frequency.exponentialRampToValueAtTime(520, now + 0.14);
      gain.gain.setValueAtTime(0.16, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.16);
      osc.start(now);
      osc.stop(now + 0.16);
    } else if (effect === "laser") {
      osc.type = "sawtooth";
      osc.frequency.setValueAtTime(880, now);
      osc.frequency.exponentialRampToValueAtTime(180, now + 0.12);
      gain.gain.setValueAtTime(0.12, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.13);
      osc.start(now);
      osc.stop(now + 0.13);
    } else if (effect === "explosion" || effect === "hit") {
      osc.type = "triangle";
      osc.frequency.setValueAtTime(140, now);
      osc.frequency.exponentialRampToValueAtTime(36, now + 0.28);
      gain.gain.setValueAtTime(0.24, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.3);
      osc.start(now);
      osc.stop(now + 0.3);
    } else {
      osc.type = "sine";
      osc.frequency.setValueAtTime(587, now);
      osc.frequency.setValueAtTime(880, now + 0.06);
      gain.gain.setValueAtTime(0.14, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.2);
      osc.start(now);
      osc.stop(now + 0.2);
    }
  }
}
