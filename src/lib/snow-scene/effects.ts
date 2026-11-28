import type * as ThreeNS from 'three';
import type { Vec3 } from './terrain.ts';

export interface SnowEffectsHandle {
  group: ThreeNS.Group;
  addPawPrint: (x: number, z: number, angle: number, side: -1 | 1) => void;
  emitSnowPuffs: (x: number, z: number, angle: number, count?: number) => void;
  setCursorTarget: (active: boolean, x: number, z: number) => void;
  triggerSummonRipple: (x: number, z: number) => void;
  update: (dt: number, darkMix: number, time: number, reducedMotion?: boolean) => void;
  dispose: () => void;
}

const MAX_PAW_PRINTS = 160;
const PAW_LIFETIME = 10.5;
const MAX_PUFFS = 72;
const MOTE_COUNT = 46;
const MAX_RIPPLES = 4;

function clamp01(value: number): number {
  if (value <= 0) return 0;
  if (value >= 1) return 1;
  return value;
}

/**
 * Procedural paw-pad decal texture (1 main plump pad + 3 tiny toe beans).
 * Drawn pointing toward canvas bottom (+Z after -90° X plane rotation).
 */
function createPawTexture(THREE: typeof ThreeNS): ThreeNS.Texture | null {
  if (typeof document === 'undefined') return null;
  const size = 128;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;

  ctx.clearRect(0, 0, size, size);

  const drawSoftPad = (cx: number, cy: number, rx: number, ry: number, rot = 0) => {
    ctx.save();
    ctx.translate(cx, cy);
    ctx.rotate(rot);
    ctx.scale(rx, ry);
    const g = ctx.createRadialGradient(0, 0, 0.25, 0, 0, 1);
    g.addColorStop(0.0, 'rgba(255, 255, 255, 1.0)');
    g.addColorStop(0.72, 'rgba(255, 255, 255, 0.88)');
    g.addColorStop(1.0, 'rgba(255, 255, 255, 0.0)');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(0, 0, 1, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  };

  // Main metacarpal pad (slightly toward heel)
  drawSoftPad(64, 48, 26, 22, 0);
  // 3 tiny toe beans pointing toward +Z (canvas bottom)
  drawSoftPad(32, 84, 13.5, 16, 0.24);
  drawSoftPad(64, 96, 14, 17, 0);
  drawSoftPad(96, 84, 13.5, 16, -0.24);

  const texture = new THREE.CanvasTexture(canvas);
  texture.needsUpdate = true;
  return texture;
}

function createSoftDotTexture(THREE: typeof ThreeNS): ThreeNS.Texture | null {
  if (typeof document === 'undefined') return null;
  const size = 64;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;

  const half = size / 2;
  const grad = ctx.createRadialGradient(half, half, 0.5, half, half, half);
  grad.addColorStop(0.0, 'rgba(255, 255, 255, 0.92)');
  grad.addColorStop(0.28, 'rgba(255, 255, 255, 0.42)');
  grad.addColorStop(0.62, 'rgba(255, 255, 255, 0.1)');
  grad.addColorStop(1.0, 'rgba(255, 255, 255, 0.0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);

  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.needsUpdate = true;
  return texture;
}

export function createSnowEffects(
  THREE: typeof ThreeNS,
  getHeight: (x: number, z: number) => number,
  getNormal: (x: number, z: number) => Vec3,
): SnowEffectsHandle {
  const group = new THREE.Group();
  group.name = 'snow-effects';

  const geometries: ThreeNS.BufferGeometry[] = [];
  const materials: ThreeNS.Material[] = [];
  const textures: ThreeNS.Texture[] = [];

  const trackGeo = <T extends ThreeNS.BufferGeometry>(g: T): T => {
    geometries.push(g);
    return g;
  };
  const trackMat = <T extends ThreeNS.Material>(m: T): T => {
    materials.push(m);
    return m;
  };

  // Shared math scratch objects (zero hot-loop GC)
  const worldUp = new THREE.Vector3(0, 1, 0);
  const tmpNormal = new THREE.Vector3();
  const tmpPos = new THREE.Vector3();
  const tmpScale = new THREE.Vector3();
  const tmpQuat = new THREE.Quaternion();
  const tmpYaw = new THREE.Quaternion();
  const tmpMatrix = new THREE.Matrix4();
  const zeroMatrix = new THREE.Matrix4().makeScale(0, 0, 0);

  // ---------------------------------------------------------------------------
  // 1. Pooled Fading Sky-Blue Paw Prints (160 slots, 1 InstancedMesh draw call)
  // ---------------------------------------------------------------------------
  const pawGeo = trackGeo(new THREE.PlaneGeometry(1, 1));
  pawGeo.rotateX(-Math.PI / 2);

  const pawAlphas = new Float32Array(MAX_PAW_PRINTS);
  const pawAlphaAttr = new THREE.InstancedBufferAttribute(pawAlphas, 1);
  pawAlphaAttr.setUsage(THREE.DynamicDrawUsage);
  pawGeo.setAttribute('aAlpha', pawAlphaAttr);

  const pawTex = createPawTexture(THREE);
  if (pawTex) textures.push(pawTex);

  const pawDayColor = new THREE.Color(0x559ed8);
  const pawNightColor = new THREE.Color(0x4c76ad);
  const pawUniforms = {
    uMap: { value: pawTex },
    uColor: { value: pawDayColor.clone() },
    uBaseOpacity: { value: 0.84 },
  };

  const pawMat = trackMat(
    new THREE.ShaderMaterial({
      uniforms: pawUniforms,
      vertexShader: `
attribute float aAlpha;
varying vec2 vUv;
varying float vAlpha;
void main() {
  vUv = uv;
  vAlpha = aAlpha;
  vec4 mvPos = vec4(position, 1.0);
  #ifdef USE_INSTANCING
    mvPos = instanceMatrix * mvPos;
  #endif
  gl_Position = projectionMatrix * modelViewMatrix * mvPos;
}`,
      fragmentShader: `
uniform sampler2D uMap;
uniform vec3 uColor;
uniform float uBaseOpacity;
varying vec2 vUv;
varying float vAlpha;
void main() {
  if (vAlpha <= 0.005) discard;
  float mask = texture2D(uMap, vUv).a;
  float alpha = mask * vAlpha * uBaseOpacity;
  if (alpha <= 0.008) discard;
  gl_FragColor = vec4(uColor, alpha);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`,
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
      polygonOffset: true,
      polygonOffsetFactor: -2,
    }),
  );

  const pawMesh = new THREE.InstancedMesh(pawGeo, pawMat, MAX_PAW_PRINTS);
  pawMesh.frustumCulled = false;
  pawMesh.renderOrder = 1;
  for (let i = 0; i < MAX_PAW_PRINTS; i++) {
    pawMesh.setMatrixAt(i, zeroMatrix);
    pawAlphas[i] = 0;
  }
  pawMesh.instanceMatrix.needsUpdate = true;
  group.add(pawMesh);

  const pawAges = new Float32Array(MAX_PAW_PRINTS).fill(PAW_LIFETIME + 1);
  let pawCursor = 0;

  const addPawPrint = (x: number, z: number, angle: number, side: -1 | 1) => {
    const idx = pawCursor;
    pawCursor = (pawCursor + 1) % MAX_PAW_PRINTS;

    const y = getHeight(x, z) + 0.022;
    const n = getNormal(x, z);
    tmpNormal.set(n.x, n.y, n.z);
    tmpQuat.setFromUnitVectors(worldUp, tmpNormal);
    tmpYaw.setFromAxisAngle(worldUp, angle + side * 0.055);
    tmpQuat.multiply(tmpYaw);

    tmpPos.set(x, y, z);
    tmpScale.set(0.3, 1, 0.32);
    tmpMatrix.compose(tmpPos, tmpQuat, tmpScale);

    pawMesh.setMatrixAt(idx, tmpMatrix);
    pawMesh.instanceMatrix.needsUpdate = true;
    pawAges[idx] = 0;
    pawAlphas[idx] = 1;
    pawAlphaAttr.needsUpdate = true;
  };

  // ---------------------------------------------------------------------------
  // 2. Pooled Scurry Snow Puffs (72 soft clay-snow puffs, 1 InstancedMesh call)
  // ---------------------------------------------------------------------------
  const puffGeo = trackGeo(new THREE.IcosahedronGeometry(0.068, 1));
  const puffDayCol = new THREE.Color(0xfffdf9);
  const puffNightCol = new THREE.Color(0x6d8eb8);
  const puffMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: puffDayCol.clone(),
      roughness: 0.9,
      metalness: 0.0,
    }),
  );
  const puffMesh = new THREE.InstancedMesh(puffGeo, puffMat, MAX_PUFFS);
  puffMesh.frustumCulled = false;
  for (let i = 0; i < MAX_PUFFS; i++) {
    puffMesh.setMatrixAt(i, zeroMatrix);
  }
  puffMesh.instanceMatrix.needsUpdate = true;
  group.add(puffMesh);

  interface PuffSlot {
    active: boolean;
    x: number;
    y: number;
    z: number;
    vx: number;
    vy: number;
    vz: number;
    age: number;
    life: number;
    maxScale: number;
  }

  const puffs: PuffSlot[] = Array.from({ length: MAX_PUFFS }, () => ({
    active: false,
    x: 0,
    y: 0,
    z: 0,
    vx: 0,
    vy: 0,
    vz: 0,
    age: 0,
    life: 0.5,
    maxScale: 1,
  }));
  let puffCursor = 0;
  let puffSeed = 1337;
  const nextRand = () => {
    puffSeed = (puffSeed * 1664525 + 1013904223) >>> 0;
    return puffSeed / 4294967296;
  };

  const emitSnowPuffs = (x: number, z: number, angle: number, count = 2) => {
    const baseY = getHeight(x, z) + 0.05;
    const backX = -Math.sin(angle);
    const backZ = -Math.cos(angle);
    for (let c = 0; c < count; c++) {
      const slot = puffs[puffCursor];
      puffCursor = (puffCursor + 1) % MAX_PUFFS;

      const spread = (nextRand() - 0.5) * 1.1;
      const kick = 0.75 + nextRand() * 0.95;
      slot.active = true;
      slot.x = x + (nextRand() - 0.5) * 0.1;
      slot.y = baseY + nextRand() * 0.04;
      slot.z = z + (nextRand() - 0.5) * 0.1;
      slot.vx = backX * kick + Math.cos(angle) * spread * 0.55;
      slot.vy = 0.95 + nextRand() * 0.85;
      slot.vz = backZ * kick - Math.sin(angle) * spread * 0.55;
      slot.age = 0;
      slot.life = 0.42 + nextRand() * 0.28;
      slot.maxScale = 0.7 + nextRand() * 0.65;
    }
  };

  // ---------------------------------------------------------------------------
  // 3. Sunlit Air Motes (46 gentle slow-drifting winter light motes)
  // ---------------------------------------------------------------------------
  const moteGeo = trackGeo(new THREE.BufferGeometry());
  const moteBasePositions = new Float32Array(MOTE_COUNT * 3);
  const motePositions = new Float32Array(MOTE_COUNT * 3);
  const motePhases = new Float32Array(MOTE_COUNT);

  for (let i = 0; i < MOTE_COUNT; i++) {
    const mx = (nextRand() - 0.5) * 20;
    const my = 0.75 + nextRand() * 4.8;
    const mz = (nextRand() - 0.5) * 16 - 0.8;
    moteBasePositions[i * 3] = mx;
    moteBasePositions[i * 3 + 1] = my;
    moteBasePositions[i * 3 + 2] = mz;
    motePositions[i * 3] = mx;
    motePositions[i * 3 + 1] = my;
    motePositions[i * 3 + 2] = mz;
    motePhases[i] = nextRand() * Math.PI * 2;
  }

  const motePosAttr = new THREE.BufferAttribute(motePositions, 3);
  motePosAttr.setUsage(THREE.DynamicDrawUsage);
  moteGeo.setAttribute('position', motePosAttr);

  const dotTex = createSoftDotTexture(THREE);
  if (dotTex) textures.push(dotTex);

  const moteDayCol = new THREE.Color(0xfff7e0);
  const moteNightCol = new THREE.Color(0xbcdbff);
  const moteMat = trackMat(
    new THREE.PointsMaterial({
      ...(dotTex ? { map: dotTex } : {}),
      color: moteDayCol.clone(),
      size: 0.13,
      sizeAttenuation: true,
      transparent: true,
      opacity: 0.26,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    }),
  );
  const motePoints = new THREE.Points(moteGeo, moteMat);
  motePoints.frustumCulled = false;
  group.add(motePoints);

  // ---------------------------------------------------------------------------
  // 4. Cursor Snow Ring & Pooled Click Summon Ripples
  // ---------------------------------------------------------------------------
  const cursorRingGroup = new THREE.Group();
  const cursorOuterGeo = trackGeo(new THREE.RingGeometry(0.24, 0.305, 36));
  cursorOuterGeo.rotateX(-Math.PI / 2);
  const cursorInnerGeo = trackGeo(new THREE.CircleGeometry(0.22, 28));
  cursorInnerGeo.rotateX(-Math.PI / 2);

  const cursorDayCol = new THREE.Color(0x38bdf8);
  const cursorNightCol = new THREE.Color(0xffc073);

  const cursorRingMat = trackMat(
    new THREE.MeshBasicMaterial({
      color: cursorDayCol.clone(),
      transparent: true,
      opacity: 0,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -3,
    }),
  );
  const cursorGlowMat = trackMat(
    new THREE.MeshBasicMaterial({
      color: cursorDayCol.clone(),
      transparent: true,
      opacity: 0,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -2,
    }),
  );

  const cursorOuterMesh = new THREE.Mesh(cursorOuterGeo, cursorRingMat);
  const cursorInnerMesh = new THREE.Mesh(cursorInnerGeo, cursorGlowMat);
  cursorRingGroup.add(cursorOuterMesh, cursorInnerMesh);
  cursorRingGroup.renderOrder = 2;
  group.add(cursorRingGroup);

  let cursorActive = false;
  let cursorTargetX = 0;
  let cursorTargetZ = 0;
  let cursorCurX = 0;
  let cursorCurZ = 0;
  let cursorAlpha = 0;
  let cursorInitialized = false;

  const setCursorTarget = (active: boolean, x: number, z: number) => {
    cursorActive = active;
    if (active) {
      cursorTargetX = x;
      cursorTargetZ = z;
      if (!cursorInitialized) {
        cursorCurX = x;
        cursorCurZ = z;
        cursorInitialized = true;
      }
    }
  };

  // Pooled click summon ripples (delicate slim expanding ring)
  const rippleGeo = trackGeo(new THREE.RingGeometry(0.89, 0.98, 48));
  rippleGeo.rotateX(-Math.PI / 2);
  const rippleDayCol = new THREE.Color(0x0ea5e9);
  const rippleNightCol = new THREE.Color(0xffba68);

  interface RippleSlot {
    mesh: ThreeNS.Mesh;
    mat: ThreeNS.MeshBasicMaterial;
    active: boolean;
    age: number;
    life: number;
  }

  const ripples: RippleSlot[] = Array.from({ length: MAX_RIPPLES }, () => {
    const mat = trackMat(
      new THREE.MeshBasicMaterial({
        color: rippleDayCol.clone(),
        transparent: true,
        opacity: 0,
        depthWrite: false,
        polygonOffset: true,
        polygonOffsetFactor: -4,
      }),
    );
    const mesh = new THREE.Mesh(rippleGeo, mat);
    mesh.visible = false;
    mesh.renderOrder = 3;
    group.add(mesh);
    return { mesh, mat, active: false, age: 0, life: 1.15 };
  });
  let rippleCursor = 0;

  const triggerSummonRipple = (x: number, z: number) => {
    const slot = ripples[rippleCursor];
    rippleCursor = (rippleCursor + 1) % MAX_RIPPLES;

    const y = getHeight(x, z) + 0.036;
    const n = getNormal(x, z);
    tmpNormal.set(n.x, n.y, n.z);
    slot.mesh.position.set(x, y, z);
    slot.mesh.quaternion.setFromUnitVectors(worldUp, tmpNormal);
    slot.mesh.scale.setScalar(0.22);
    slot.mesh.visible = true;
    slot.active = true;
    slot.age = 0;
    slot.life = 1.15;
    slot.mat.opacity = 0.78;
  };

  // ---------------------------------------------------------------------------
  // Per-Frame Update
  // ---------------------------------------------------------------------------
  const update = (dt: number, darkMix: number, time: number, reducedMotion = false) => {
    const t = clamp01(darkMix);

    // 1. Update paw-print fade outs
    pawUniforms.uColor.value.copy(pawDayColor).lerp(pawNightColor, t);
    pawUniforms.uBaseOpacity.value = 0.84 - t * 0.1;
    let pawDirty = false;
    let pawMatrixDirty = false;
    for (let i = 0; i < MAX_PAW_PRINTS; i++) {
      if (pawAges[i] <= PAW_LIFETIME) {
        pawAges[i] += dt;
        const progress = pawAges[i] / PAW_LIFETIME;
        if (progress >= 1) {
          pawAlphas[i] = 0;
          pawMesh.setMatrixAt(i, zeroMatrix);
          pawMatrixDirty = true;
        } else {
          pawAlphas[i] = Math.pow(1 - progress, 1.4);
        }
        pawDirty = true;
      }
    }
    if (pawDirty) pawAlphaAttr.needsUpdate = true;
    if (pawMatrixDirty) pawMesh.instanceMatrix.needsUpdate = true;

    // 2. Update scurry snow puffs
    puffMat.color.copy(puffDayCol).lerp(puffNightCol, t * 0.72);
    let puffDirty = false;
    for (let i = 0; i < MAX_PUFFS; i++) {
      const p = puffs[i];
      if (!p.active) continue;
      p.age += dt;
      if (p.age >= p.life) {
        p.active = false;
        puffMesh.setMatrixAt(i, zeroMatrix);
        puffDirty = true;
        continue;
      }
      const drag = Math.exp(-3.2 * dt);
      p.vx *= drag;
      p.vz *= drag;
      p.vy -= 3.8 * dt;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.z += p.vz * dt;

      const floorY = getHeight(p.x, p.z) + 0.02;
      if (p.y < floorY) {
        p.y = floorY;
        p.vy = Math.abs(p.vy) * 0.18;
      }

      const normAge = p.age / p.life;
      const scaleCurve = Math.sin(normAge * Math.PI) * p.maxScale;
      tmpPos.set(p.x, p.y, p.z);
      tmpQuat.identity();
      tmpScale.setScalar(Math.max(0.001, scaleCurve));
      tmpMatrix.compose(tmpPos, tmpQuat, tmpScale);
      puffMesh.setMatrixAt(i, tmpMatrix);
      puffDirty = true;
    }
    if (puffDirty) puffMesh.instanceMatrix.needsUpdate = true;

    // 3. Update sunlit air motes
    moteMat.color.copy(moteDayCol).lerp(moteNightCol, t);
    moteMat.opacity = 0.26 + t * 0.12;
    const driftScale = reducedMotion ? 0.2 : 1.0;
    for (let i = 0; i < MOTE_COUNT; i++) {
      const ph = motePhases[i];
      const bx = moteBasePositions[i * 3];
      const by = moteBasePositions[i * 3 + 1];
      const bz = moteBasePositions[i * 3 + 2];
      motePositions[i * 3] = bx + Math.sin(time * 0.32 * driftScale + ph) * 0.65;
      motePositions[i * 3 + 1] = by + Math.sin(time * 0.45 * driftScale + ph * 1.3) * 0.28;
      motePositions[i * 3 + 2] = bz + Math.cos(time * 0.28 * driftScale + ph * 0.8) * 0.55;
    }
    motePosAttr.needsUpdate = true;

    // 4. Update cursor snow ring
    const targetAlpha = cursorActive ? 1 : 0;
    cursorAlpha += (targetAlpha - cursorAlpha) * (1 - Math.exp(-10 * dt));
    if (cursorAlpha > 0.006) {
      const follow = 1 - Math.exp(-18 * dt);
      cursorCurX += (cursorTargetX - cursorCurX) * follow;
      cursorCurZ += (cursorTargetZ - cursorCurZ) * follow;

      const cy = getHeight(cursorCurX, cursorCurZ) + 0.032;
      const n = getNormal(cursorCurX, cursorCurZ);
      tmpNormal.set(n.x, n.y, n.z);

      cursorRingGroup.visible = true;
      cursorRingGroup.position.set(cursorCurX, cy, cursorCurZ);
      cursorRingGroup.quaternion.setFromUnitVectors(worldUp, tmpNormal);

      const pulse = 1 + Math.sin(time * 3.4) * 0.05;
      cursorRingGroup.scale.setScalar(pulse);
      cursorRingMat.color.copy(cursorDayCol).lerp(cursorNightCol, t);
      cursorGlowMat.color.copy(cursorRingMat.color);
      cursorRingMat.opacity = cursorAlpha * (0.62 + t * 0.12);
      cursorGlowMat.opacity = cursorAlpha * (0.14 + t * 0.08);
    } else {
      cursorRingGroup.visible = false;
    }

    // 5. Update expanding summon ripples
    for (const r of ripples) {
      if (!r.active) continue;
      r.age += dt;
      if (r.age >= r.life) {
        r.active = false;
        r.mesh.visible = false;
        continue;
      }
      const p = r.age / r.life;
      const easeOut = 1 - Math.pow(1 - p, 3);
      const radius = 0.22 + easeOut * 1.68;
      r.mesh.scale.setScalar(radius);
      r.mat.color.copy(rippleDayCol).lerp(rippleNightCol, t);
      r.mat.opacity = Math.pow(1 - p, 1.6) * 0.78;
    }
  };

  const dispose = () => {
    for (const g of geometries) g.dispose();
    for (const m of materials) m.dispose();
    for (const t of textures) t.dispose();
  };

  return {
    group,
    addPawPrint,
    emitSnowPuffs,
    setCursorTarget,
    triggerSummonRipple,
    update,
    dispose,
  };
}
