import * as THREE from 'three';
import { CatSimulation, type PointerInput } from './cat-ai.ts';
import { createCatMesh, type CatMeshHandle } from './cat-mesh.ts';
import { createSnowEffects } from './effects.ts';
import { createCourtyardProps } from './props.ts';
import { ARENA_RADIUS, createSnowTerrain, getSnowHeight, getSnowNormal } from './terrain.ts';

export interface SnowCourtyardOptions {
  /** Invoked once the initial WebGL frame has rendered so CSS fallbacks can fade out cleanly. */
  onReady?: () => void;
  /** Optional reduced-motion override; defaults to the browser media query. */
  reducedMotion?: boolean;
}

export interface SnowCourtyardController {
  destroy: () => void;
  setPaused: (paused: boolean) => void;
}

const NOOP_CONTROLLER: SnowCourtyardController = {
  destroy() {},
  setPaused() {},
};

const INTERACTIVE_SELECTOR = 'a, button, input, textarea, select, label, [data-snow-ignore]';

function clamp(value: number, min: number, max: number): number {
  if (value < min) return min;
  if (value > max) return max;
  return value;
}

function readDocumentDarkState(): number {
  if (typeof document === 'undefined') return 0;
  return document.documentElement.dataset.theme === 'dark' ? 1 : 0;
}

/**
 * Mounts the interactive "阳光下的雪地与雪白小猫" procedural Three.js diorama inside `container`.
 * Gracefully degrades to a no-op controller if WebGL cannot be initialized.
 */
export function mountSnowCourtyard(
  container: HTMLElement,
  options: SnowCourtyardOptions = {},
): SnowCourtyardController {
  if (typeof window === 'undefined' || !container) {
    return NOOP_CONTROLLER;
  }

  let renderer: THREE.WebGLRenderer;
  try {
    renderer = new THREE.WebGLRenderer({
      antialias: true,
      alpha: false,
      powerPreference: 'high-performance',
    });
    if (!renderer.getContext()) {
      renderer.dispose();
      return NOOP_CONTROLLER;
    }
  } catch {
    return NOOP_CONTROLLER;
  }

  const canvas = renderer.domElement;
  canvas.style.position = 'absolute';
  canvas.style.inset = '0';
  canvas.style.width = '100%';
  canvas.style.height = '100%';
  canvas.style.display = 'block';
  canvas.style.touchAction = 'pan-y';
  canvas.setAttribute('aria-hidden', 'true');
  container.appendChild(canvas);

  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFShadowMap;
  renderer.toneMapping = THREE.NeutralToneMapping;
  renderer.toneMappingExposure = 1.12;
  renderer.outputColorSpace = THREE.SRGBColorSpace;

  // ---------------------------------------------------------------------------
  // Scene, Atmosphere & Theme-Responsive Sky/Moon Lighting
  // ---------------------------------------------------------------------------
  const scene = new THREE.Scene();
  const daySkyColor = new THREE.Color(0xedf7fe);
  const nightSkyColor = new THREE.Color(0x0f1b30);
  const currentSkyColor = daySkyColor.clone();

  scene.background = currentSkyColor;
  const fog = new THREE.FogExp2(currentSkyColor.getHex(), 0.017);
  scene.fog = fog;

  // Main Sun / Moon DirectionalLight casting crisp soft winter shadows
  const sunDayPos = new THREE.Vector3(-12.5, 15.5, 11.0);
  const moonNightPos = new THREE.Vector3(-10.0, 15.2, -9.2);
  const sunDayCol = new THREE.Color(0xfff6e8);
  const moonNightCol = new THREE.Color(0xa2cafc);

  const mainLight = new THREE.DirectionalLight(sunDayCol.clone(), 3.15);
  mainLight.position.copy(sunDayPos);
  mainLight.castShadow = true;
  const initialW = container.clientWidth || window.innerWidth || 1024;
  const shadowRes = initialW < 640 ? 1024 : 2048;
  mainLight.shadow.mapSize.set(shadowRes, shadowRes);
  mainLight.shadow.camera.near = 2;
  mainLight.shadow.camera.far = 46;
  const shadowExtent = 14.5;
  mainLight.shadow.camera.left = -shadowExtent;
  mainLight.shadow.camera.right = shadowExtent;
  mainLight.shadow.camera.top = shadowExtent;
  mainLight.shadow.camera.bottom = -shadowExtent;
  mainLight.shadow.bias = -0.0004;
  mainLight.shadow.normalBias = 0.028;
  mainLight.shadow.radius = 2.6;
  scene.add(mainLight);

  // Sky-blue HemisphereLight gives crisp #b9dbf5 / #7bb8e8 editorial shadows in daylight
  // and serene legible moonlit navy snow at night
  const hemiSkyDay = new THREE.Color(0x82c6f7);
  const hemiGroundDay = new THREE.Color(0xfff5e8);
  const hemiSkyNight = new THREE.Color(0x4e7ab8);
  const hemiGroundNight = new THREE.Color(0x1f355c);

  const hemiLight = new THREE.HemisphereLight(hemiSkyDay.clone(), hemiGroundDay.clone(), 1.82);
  scene.add(hemiLight);

  // Delicate back-side rim fill keeps white cats cleanly separated from snow in day & night
  const rimDayCol = new THREE.Color(0xdcf0ff);
  const rimNightCol = new THREE.Color(0x7eb4f6);
  const rimLight = new THREE.DirectionalLight(rimDayCol.clone(), 0.44);
  rimLight.position.set(10.5, 6.4, -12.0);
  scene.add(rimLight);

  // ---------------------------------------------------------------------------
  // Camera (38°-40° Oblique Diorama Perspective, Responsive Desktop + Mobile)
  // ---------------------------------------------------------------------------
  const camera = new THREE.PerspectiveCamera(39, 16 / 9, 0.25, 95);
  const baseCamPos = new THREE.Vector3(0.35, 11.8, 14.8);
  const baseCamTarget = new THREE.Vector3(0.15, 0.65, -0.75);
  const curCamPos = baseCamPos.clone();
  const curCamTarget = baseCamTarget.clone();

  let sceneInitialized = false;

  const updateViewportSize = () => {
    const width = Math.max(1, container.clientWidth || window.innerWidth || 800);
    const height = Math.max(1, container.clientHeight || window.innerHeight || 600);
    const aspect = width / height;

    renderer.setSize(width, height, false);
    camera.aspect = aspect;

    // Gracefully adapt FOV & framing on portrait mobile so all 5 cats sit centered in the
    // lower open clearing below the editorial card without clipping the bench at the edge
    if (aspect < 1.15) {
      const narrow = clamp((1.15 - aspect) / 0.65, 0, 1);
      camera.fov = 39 + narrow * 7.0;
      baseCamPos.set(0.35 - narrow * 0.2, 11.8 + narrow * 1.6, 14.8 + narrow * 2.7);
      baseCamTarget.set(0.15, 0.65 + narrow * 0.95, -0.75 - narrow * 0.85);
    } else {
      camera.fov = 39;
      baseCamPos.set(0.35, 11.8, 14.8);
      baseCamTarget.set(0.15, 0.65, -0.75);
    }
    camera.updateProjectionMatrix();

    if (sceneInitialized && !shouldRun()) {
      renderStaticFrame();
    }
  };

  // ---------------------------------------------------------------------------
  // World Modules: Terrain, Courtyard Props, 5 Cats, Pooled Effects
  // ---------------------------------------------------------------------------
  const terrain = createSnowTerrain(THREE);
  scene.add(terrain.mesh);

  const props = createCourtyardProps(THREE, getSnowHeight);
  scene.add(props.group);

  const effects = createSnowEffects(THREE, getSnowHeight, getSnowNormal);
  scene.add(effects.group);

  const simulation = new CatSimulation({ seed: 20261128 });
  const catMeshes: CatMeshHandle[] = simulation.cats.map((cat) => {
    const mesh = createCatMesh(THREE, cat.trait);
    scene.add(mesh.root);
    return mesh;
  });

  // ---------------------------------------------------------------------------
  // Theme Sync (smooth ~650ms transition between Sunny Day & Moonlit Night)
  // ---------------------------------------------------------------------------
  let targetDarkMix = readDocumentDarkState();
  let darkMix = targetDarkMix;

  const applyThemeFrame = (mix: number, time: number) => {
    const smooth = mix * mix * (3 - 2 * mix);

    currentSkyColor.copy(daySkyColor).lerp(nightSkyColor, smooth);
    scene.background = currentSkyColor;
    fog.color.copy(currentSkyColor);
    fog.density = 0.016 + smooth * 0.006;

    mainLight.position.lerpVectors(sunDayPos, moonNightPos, smooth);
    mainLight.color.copy(sunDayCol).lerp(moonNightCol, smooth);
    mainLight.intensity = 3.15 - smooth * 1.65;

    hemiLight.color.copy(hemiSkyDay).lerp(hemiSkyNight, smooth);
    hemiLight.groundColor.copy(hemiGroundDay).lerp(hemiGroundNight, smooth);
    hemiLight.intensity = 1.82 - smooth * 0.72;

    rimLight.color.copy(rimDayCol).lerp(rimNightCol, smooth);
    rimLight.intensity = 0.44 + smooth * 0.06;

    renderer.toneMappingExposure = 1.12 + smooth * 0.04;

    terrain.updateTheme(smooth, time, mainLight.position);
    props.updateTheme(smooth, time);
  };

  // ---------------------------------------------------------------------------
  // Pointer Herding, Click-to-Summon & Subtle Camera Parallax
  // ---------------------------------------------------------------------------
  const reducedMotionQuery =
    typeof window.matchMedia === 'function'
      ? window.matchMedia('(prefers-reduced-motion: reduce)')
      : null;
  let reducedMotion = options.reducedMotion ?? Boolean(reducedMotionQuery?.matches);

  const pointer: PointerInput = { active: false, x: 0, z: 0, vx: 0, vz: 0 };
  let normPointerX = 0;
  let normPointerY = 0;
  let hasPrevHit = false;
  let prevHitX = 0;
  let prevHitZ = 0;
  let prevHitTime = 0;

  let downClientX = 0;
  let downClientY = 0;
  let downTime = 0;
  let downInteractive = false;

  const raycaster = new THREE.Raycaster();
  const ndcVec = new THREE.Vector2();
  const rayHit = new THREE.Vector3();

  /**
   * Fast analytical ray-heightfield intersection (3 Newton refinements, ~0.002ms,
   * avoiding expensive triangle BVH raycasts on the 144x144 snow mesh).
   */
  const raycastSnow = (clientX: number, clientY: number): { x: number; z: number } | null => {
    const rect = container.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return null;

    const nx = ((clientX - rect.left) / rect.width) * 2 - 1;
    const ny = -((clientY - rect.top) / rect.height) * 2 + 1;
    normPointerX = clamp(nx, -1, 1);
    normPointerY = clamp(ny, -1, 1);

    ndcVec.set(nx, ny);
    raycaster.setFromCamera(ndcVec, camera);
    const { origin, direction } = raycaster.ray;
    if (direction.y >= -0.025) return null;

    let t = (0.15 - origin.y) / direction.y;
    if (t <= 0) return null;

    for (let iter = 0; iter < 3; iter++) {
      rayHit.copy(origin).addScaledVector(direction, t);
      const err = rayHit.y - getSnowHeight(rayHit.x, rayHit.z);
      t -= err / direction.y;
      if (t <= 0) return null;
    }

    rayHit.copy(origin).addScaledVector(direction, t);
    if (!Number.isFinite(rayHit.x) || !Number.isFinite(rayHit.z)) return null;
    if (Math.hypot(rayHit.x, rayHit.z) > ARENA_RADIUS + 3.5) return null;
    return { x: rayHit.x, z: rayHit.z };
  };

  const isInteractiveTarget = (target: EventTarget | null): boolean => {
    if (!(target instanceof Element)) return false;
    return Boolean(target.closest(INTERACTIVE_SELECTOR));
  };

  const onPointerMove = (event: PointerEvent) => {
    const hit = raycastSnow(event.clientX, event.clientY);
    if (!hit) {
      pointer.active = false;
      effects.setCursorTarget(false, 0, 0);
      return;
    }

    const now = performance.now();
    if (hasPrevHit) {
      const dtSec = Math.max(0.008, (now - prevHitTime) / 1000);
      const rawVx = (hit.x - prevHitX) / dtSec;
      const rawVz = (hit.z - prevHitZ) / dtSec;
      const speed = Math.hypot(rawVx, rawVz);
      const clampedScale = speed > 14 ? 14 / speed : 1;
      pointer.vx = pointer.vx * 0.45 + rawVx * clampedScale * 0.55;
      pointer.vz = pointer.vz * 0.45 + rawVz * clampedScale * 0.55;
    } else {
      pointer.vx = 0;
      pointer.vz = 0;
      hasPrevHit = true;
    }

    prevHitX = hit.x;
    prevHitZ = hit.z;
    prevHitTime = now;

    pointer.active = true;
    pointer.x = hit.x;
    pointer.z = hit.z;

    const overInteractive = isInteractiveTarget(event.target);
    effects.setCursorTarget(!overInteractive, hit.x, hit.z);
  };

  const onPointerLeave = () => {
    pointer.active = false;
    pointer.vx = 0;
    pointer.vz = 0;
    hasPrevHit = false;
    normPointerX = 0;
    normPointerY = 0;
    effects.setCursorTarget(false, 0, 0);
  };

  const onPointerDown = (event: PointerEvent) => {
    downClientX = event.clientX;
    downClientY = event.clientY;
    downTime = performance.now();
    downInteractive = isInteractiveTarget(event.target);

    if (event.pointerType === 'touch' && !downInteractive) {
      const hit = raycastSnow(event.clientX, event.clientY);
      if (hit) {
        pointer.active = true;
        pointer.x = hit.x;
        pointer.z = hit.z;
        pointer.vx = 0;
        pointer.vz = 0;
      }
    }
  };

  const onPointerUp = (event: PointerEvent) => {
    const elapsedMs = performance.now() - downTime;
    const travel = Math.hypot(event.clientX - downClientX, event.clientY - downClientY);
    const interactive = downInteractive || isInteractiveTarget(event.target);

    if (!interactive && elapsedMs < 450 && travel < 14) {
      const hit = raycastSnow(event.clientX, event.clientY);
      if (hit && Math.hypot(hit.x, hit.z) <= ARENA_RADIUS + 0.5) {
        // Momentarily deactivate herding check for this tap so nearby cats happily come inspect
        const summonPointer: PointerInput =
          event.pointerType === 'touch'
            ? { active: false, x: hit.x, z: hit.z, vx: 0, vz: 0 }
            : pointer;
        simulation.triggerSummon(hit.x, hit.z, summonPointer);
        effects.triggerSummonRipple(hit.x, hit.z);
      }
    }

    if (event.pointerType === 'touch') {
      pointer.active = false;
      effects.setCursorTarget(false, 0, 0);
    }
  };

  // ---------------------------------------------------------------------------
  // Lifecycle, Auto-Pause Observers & Event Listeners
  // ---------------------------------------------------------------------------
  let destroyed = false;
  let rafId = 0;
  let isInViewport = true;
  let isTabVisible = typeof document === 'undefined' ? true : !document.hidden;
  let isExternalPaused = false;
  let isContextLost = false;
  let lastTimestamp = performance.now();
  let simTime = 0;

  const shouldRun = () =>
    !destroyed && isInViewport && isTabVisible && !isExternalPaused && !isContextLost;

  const stopLoop = () => {
    if (rafId) {
      window.cancelAnimationFrame(rafId);
      rafId = 0;
    }
  };

  const renderFrame = (dt: number) => {
    simTime += dt;

    // Smooth ~650ms transition when user switches light/dark theme
    if (darkMix !== targetDarkMix) {
      const maxStep = dt / 0.65;
      const diff = targetDarkMix - darkMix;
      if (Math.abs(diff) <= maxStep) {
        darkMix = targetDarkMix;
      } else {
        darkMix += Math.sign(diff) * maxStep;
      }
    }

    // Decay pointer sweep velocity smoothly when cursor pauses
    const velDecay = Math.exp(-9 * dt);
    pointer.vx *= velDecay;
    pointer.vz *= velDecay;

    const motionScale = reducedMotion ? 0.35 : 1.0;
    const pawEvents = simulation.step(dt * motionScale, pointer, darkMix);
    for (const ev of pawEvents) {
      effects.addPawPrint(ev.x, ev.z, ev.angle, ev.side);
      if (ev.running && !reducedMotion) {
        effects.emitSnowPuffs(ev.x, ev.z, ev.angle, 2);
      }
    }

    applyThemeFrame(darkMix, simTime);
    effects.update(dt, darkMix, simTime, reducedMotion);

    for (let i = 0; i < simulation.cats.length; i++) {
      catMeshes[i].update(simulation.cats[i], getSnowHeight, getSnowNormal, darkMix, simTime);
    }

    // Subtle smooth camera parallax following mouse position
    const parallaxFactor = reducedMotion ? 0 : 1;
    const desiredCamX = baseCamPos.x + normPointerX * 0.65 * parallaxFactor;
    const desiredCamY = baseCamPos.y + normPointerY * 0.28 * parallaxFactor;
    const desiredCamZ = baseCamPos.z;
    const desiredTargetX = baseCamTarget.x + normPointerX * 0.38 * parallaxFactor;
    const desiredTargetY = baseCamTarget.y + normPointerY * 0.12 * parallaxFactor;
    const desiredTargetZ = baseCamTarget.z - normPointerY * 0.22 * parallaxFactor;

    const camEase = 1 - Math.exp(-3.4 * dt);
    curCamPos.x += (desiredCamX - curCamPos.x) * camEase;
    curCamPos.y += (desiredCamY - curCamPos.y) * camEase;
    curCamPos.z += (desiredCamZ - curCamPos.z) * camEase;
    curCamTarget.x += (desiredTargetX - curCamTarget.x) * camEase;
    curCamTarget.y += (desiredTargetY - curCamTarget.y) * camEase;
    curCamTarget.z += (desiredTargetZ - curCamTarget.z) * camEase;

    camera.position.copy(curCamPos);
    camera.lookAt(curCamTarget);

    renderer.render(scene, camera);
  };

  const tick = (now: number) => {
    rafId = 0;
    if (!shouldRun()) return;
    const dt = clamp((now - lastTimestamp) / 1000, 0, 0.05);
    lastTimestamp = now;
    renderFrame(dt);
    rafId = window.requestAnimationFrame(tick);
  };

  const renderStaticFrame = () => {
    if (destroyed || isContextLost) return;
    darkMix = targetDarkMix;
    applyThemeFrame(darkMix, simTime);
    effects.update(0, darkMix, simTime, reducedMotion);
    for (let i = 0; i < simulation.cats.length; i++) {
      catMeshes[i].update(simulation.cats[i], getSnowHeight, getSnowNormal, darkMix, simTime);
    }
    curCamPos.copy(baseCamPos);
    curCamTarget.copy(baseCamTarget);
    camera.position.copy(curCamPos);
    camera.lookAt(curCamTarget);
    renderer.render(scene, camera);
  };

  const syncLoopState = () => {
    if (shouldRun()) {
      if (!rafId) {
        lastTimestamp = performance.now();
        rafId = window.requestAnimationFrame(tick);
      }
    } else {
      stopLoop();
    }
  };

  const syncThemeTarget = (nextTarget: number) => {
    targetDarkMix = nextTarget;
    if (!shouldRun() && sceneInitialized) {
      renderStaticFrame();
    }
  };

  const onThemeChange = (event: Event) => {
    const detail = (event as CustomEvent<{ theme?: string }>).detail;
    if (detail?.theme === 'dark' || detail?.theme === 'light') {
      syncThemeTarget(detail.theme === 'dark' ? 1 : 0);
    } else {
      syncThemeTarget(readDocumentDarkState());
    }
  };

  const onVisibilityChange = () => {
    isTabVisible = !document.hidden;
    syncLoopState();
  };

  const onReducedMotionChange = (event: MediaQueryListEvent) => {
    if (options.reducedMotion === undefined) {
      reducedMotion = event.matches;
    }
  };

  const onContextLost = (event: Event) => {
    event.preventDefault();
    isContextLost = true;
    stopLoop();
  };

  const onContextRestored = () => {
    isContextLost = false;
    if (shouldRun()) {
      syncLoopState();
    } else if (sceneInitialized) {
      renderStaticFrame();
    }
  };

  // Bind listeners & observers
  container.addEventListener('pointermove', onPointerMove, { passive: true });
  container.addEventListener('pointerleave', onPointerLeave, { passive: true });
  container.addEventListener('pointercancel', onPointerLeave, { passive: true });
  container.addEventListener('pointerdown', onPointerDown, { passive: true });
  container.addEventListener('pointerup', onPointerUp, { passive: true });
  window.addEventListener('theme-change', onThemeChange);
  document.addEventListener('visibilitychange', onVisibilityChange);
  canvas.addEventListener('webglcontextlost', onContextLost);
  canvas.addEventListener('webglcontextrestored', onContextRestored);
  reducedMotionQuery?.addEventListener('change', onReducedMotionChange);

  const resizeObserver =
    typeof ResizeObserver !== 'undefined'
      ? new ResizeObserver(() => {
          if (destroyed) return;
          updateViewportSize();
        })
      : null;
  resizeObserver?.observe(container);
  window.addEventListener('resize', updateViewportSize, { passive: true });

  const intersectionObserver =
    typeof IntersectionObserver !== 'undefined'
      ? new IntersectionObserver(
          (entries) => {
            const entry = entries[entries.length - 1];
            if (!entry) return;
            isInViewport = entry.isIntersecting;
            syncLoopState();
          },
          { threshold: 0.02 },
        )
      : null;
  intersectionObserver?.observe(container);

  // Backup observer in case Astro View Transitions swaps data-theme directly
  const themeMutationObserver =
    typeof MutationObserver !== 'undefined'
      ? new MutationObserver(() => {
          syncThemeTarget(readDocumentDarkState());
        })
      : null;
  themeMutationObserver?.observe(document.documentElement, {
    attributes: true,
    attributeFilter: ['data-theme'],
  });

  // Initial layout, synchronous first paint, and notify ready
  updateViewportSize();
  curCamPos.copy(baseCamPos);
  curCamTarget.copy(baseCamTarget);
  renderFrame(0.016);
  sceneInitialized = true;
  options.onReady?.();
  syncLoopState();

  const destroy = () => {
    if (destroyed) return;
    destroyed = true;
    stopLoop();

    resizeObserver?.disconnect();
    intersectionObserver?.disconnect();
    themeMutationObserver?.disconnect();

    container.removeEventListener('pointermove', onPointerMove);
    container.removeEventListener('pointerleave', onPointerLeave);
    container.removeEventListener('pointercancel', onPointerLeave);
    container.removeEventListener('pointerdown', onPointerDown);
    container.removeEventListener('pointerup', onPointerUp);
    window.removeEventListener('theme-change', onThemeChange);
    window.removeEventListener('resize', updateViewportSize);
    document.removeEventListener('visibilitychange', onVisibilityChange);
    canvas.removeEventListener('webglcontextlost', onContextLost);
    canvas.removeEventListener('webglcontextrestored', onContextRestored);
    reducedMotionQuery?.removeEventListener('change', onReducedMotionChange);

    terrain.dispose();
    props.dispose();
    effects.dispose();
    for (const catMesh of catMeshes) {
      catMesh.dispose();
    }

    // Defensive disposal sweep for any remaining scene resources
    scene.traverse((obj) => {
      if (obj instanceof THREE.Mesh || obj instanceof THREE.Points || obj instanceof THREE.Sprite) {
        obj.geometry?.dispose?.();
        const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
        for (const mat of mats) {
          if (!mat) continue;
          const record = mat as unknown as Record<string, unknown>;
          for (const value of Object.values(record)) {
            if (value instanceof THREE.Texture) {
              value.dispose();
            }
          }
          mat.dispose();
        }
      }
    });
    scene.clear();

    renderer.dispose();
    if (canvas.parentNode === container) {
      container.removeChild(canvas);
    }
  };

  const setPaused = (paused: boolean) => {
    isExternalPaused = Boolean(paused);
    syncLoopState();
  };

  return { destroy, setPaused };
}
