import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';

export interface WebGLCapabilities {
  supported: boolean;
  isSoftwareGl: boolean;
  isMobileViewport: boolean;
  isLowPower: boolean;
  prefersReducedMotion: boolean;
}

let cachedSupport: { supported: boolean; isSoftwareGl: boolean } | null = null;

/**
 * Probes WebGL2/WebGL capability and detects software renderers (SwiftShader, llvmpipe, WARP)
 * from the GPU renderer string rather than User-Agent, releasing the probe context immediately.
 */
export function probeWebGL(): { supported: boolean; isSoftwareGl: boolean } {
  if (typeof window === 'undefined') return { supported: false, isSoftwareGl: true };
  if (cachedSupport) return cachedSupport;
  try {
    const canvas = document.createElement('canvas');
    const gl = canvas.getContext('webgl2') || canvas.getContext('webgl');
    if (!gl) {
      cachedSupport = { supported: false, isSoftwareGl: true };
      return cachedSupport;
    }
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    const param = ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER;
    const gpu = String(gl.getParameter(param) ?? '');
    gl.getExtension('WEBGL_lose_context')?.loseContext();
    const isSoftwareGl = /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
    cachedSupport = { supported: true, isSoftwareGl };
    return cachedSupport;
  } catch {
    cachedSupport = { supported: false, isSoftwareGl: true };
    return cachedSupport;
  }
}

export function getWebGLCapabilities(): WebGLCapabilities {
  if (typeof window === 'undefined') {
    return { supported: false, isSoftwareGl: true, isMobileViewport: false, isLowPower: false, prefersReducedMotion: false };
  }
  const { supported, isSoftwareGl } = probeWebGL();
  const prefersReducedMotion = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;
  const isMobileViewport = window.innerWidth < 768;
  const nav = navigator as Navigator & { connection?: { saveData?: boolean }; deviceMemory?: number };
  const isLowPower = Boolean(nav.connection?.saveData) || (nav.hardwareConcurrency ?? 8) <= 2 || (nav.deviceMemory ?? 8) <= 2;
  return { supported, isSoftwareGl, isMobileViewport, isLowPower, prefersReducedMotion };
}

/**
 * Creates a calibrated PBR WebGLRenderer using software-WebGL cost guardrails
 * while preserving identical scene composition and lighting across GPU and CPU renderers.
 */
export function createIndustrialRenderer(container: HTMLElement, isSoftwareGl: boolean, alpha = false): THREE.WebGLRenderer {
  const renderer = new THREE.WebGLRenderer({
    antialias: !isSoftwareGl,
    alpha,
    powerPreference: 'high-performance',
  });
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.12;
  renderer.setPixelRatio(isSoftwareGl ? 1 : Math.min(window.devicePixelRatio || 1, 2));
  renderer.shadowMap.enabled = !isSoftwareGl;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  const width = Math.max(container.clientWidth, 1);
  const height = Math.max(container.clientHeight, 1);
  renderer.setSize(width, height, false);
  renderer.domElement.style.width = '100%';
  renderer.domElement.style.height = '100%';
  renderer.domElement.style.display = 'block';
  container.appendChild(renderer.domElement);
  return renderer;
}

/**
 * Generates a zero-dependency procedural studio environment map via RoomEnvironment
 * so metallic warehouse trusses and reflective industrial surfaces catch rich highlights.
 */
export function applyStudioEnvironment(renderer: THREE.WebGLRenderer, scene: THREE.Scene): THREE.Texture {
  const pmrem = new THREE.PMREMGenerator(renderer);
  const envTex = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
  scene.environment = envTex;
  pmrem.dispose();
  return envTex;
}

/**
 * Paces continuous render loops cleanly: full rAF on hardware GPUs, fenceSync + 80ms pause
 * on software WebGL so CPU rendering never starves DOM layout or input events.
 */
export function createPacedRenderLoop(
  renderer: THREE.WebGLRenderer,
  onTick: (dt: number, elapsed: number) => void,
  isSoftwareGl: boolean,
) {
  let active = true;
  let paused = false;
  let frameId = 0;
  let lastTime = performance.now();
  const startTime = lastTime;

  function afterDraw(cb: () => void) {
    const gl = renderer.getContext();
    if ('fenceSync' in gl && typeof gl.fenceSync === 'function') {
      const gl2 = gl as WebGL2RenderingContext;
      const sync = gl2.fenceSync(gl2.SYNC_GPU_COMMANDS_COMPLETE, 0);
      gl2.flush();
      const poll = () => {
        if (!active || paused) {
          if (sync) gl2.deleteSync(sync);
          return;
        }
        const status = sync ? gl2.getSyncParameter(sync, gl2.SYNC_STATUS) : gl2.SIGNALED;
        if (status === gl2.UNSIGNALED) {
          frameId = window.setTimeout(poll, 8);
        } else {
          if (sync) gl2.deleteSync(sync);
          frameId = window.setTimeout(cb, 80);
        }
      };
      frameId = window.setTimeout(poll, 8);
    } else {
      frameId = window.setTimeout(cb, 90);
    }
  }

  function step() {
    if (!active || paused) return;
    const now = performance.now();
    const dt = Math.min(0.05, Math.max(0.001, (now - lastTime) / 1000));
    lastTime = now;
    const elapsed = (now - startTime) / 1000;
    onTick(dt, elapsed);
    if (!active || paused) return;
    if (isSoftwareGl) afterDraw(step);
    else frameId = requestAnimationFrame(step);
  }

  function start() {
    if (!active) return;
    paused = false;
    lastTime = performance.now();
    step();
  }

  function pause() {
    paused = true;
    cancelAnimationFrame(frameId);
    clearTimeout(frameId);
  }

  function stop() {
    active = false;
    paused = true;
    cancelAnimationFrame(frameId);
    clearTimeout(frameId);
  }

  return { start, pause, stop };
}

/**
 * Properly disposes all geometries, materials, and textures in a scene graph and tears down WebGL.
 */
export function disposeSceneGraph(scene: THREE.Scene, renderer: THREE.WebGLRenderer, envTex?: THREE.Texture | null) {
  scene.traverse((obj) => {
    if (obj instanceof THREE.Mesh || obj instanceof THREE.Line || obj instanceof THREE.Points) {
      obj.geometry?.dispose();
      const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
      for (const mat of mats) {
        if (!mat) continue;
        for (const value of Object.values(mat)) {
          if (value instanceof THREE.Texture) value.dispose();
        }
        mat.dispose();
      }
    }
  });
  if (envTex) envTex.dispose();
  renderer.dispose();
  if (renderer.domElement.parentNode) {
    renderer.domElement.parentNode.removeChild(renderer.domElement);
  }
}
