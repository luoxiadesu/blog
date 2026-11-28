import { COURTYARD_OBSTACLES, type Obstacle } from './props.ts';
import { ARENA_RADIUS } from './terrain.ts';

export type CatBehaviorState = 'loaf' | 'sit' | 'wander' | 'alert' | 'herded' | 'curious';

export type CatVariant = 'scarf' | 'fold' | 'kitten' | 'oddeye' | 'bobtail';

export type CatRestStyle = 'loaf' | 'sit' | 'mixed';

export interface CatTrait {
  id: number;
  name: string;
  variant: CatVariant;
  scale: number;
  eyeColorHex: number;
  leftEyeColorHex: number;
  rightEyeColorHex: number;
  earPinkHex: number;
  furTintHex: number;
  blushIntensity: number;
  restStyle: CatRestStyle;
  loafPreference: number;
  speedFactor: number;
  curiosity: number;
  lampAffinity: number;
}

export interface CatAgentState {
  id: number;
  trait: CatTrait;
  x: number;
  z: number;
  vx: number;
  vz: number;
  angle: number;
  speed: number;
  state: CatBehaviorState;
  stateTimer: number;
  herdGraceTimer: number;
  wanderAngle: number;
  headYaw: number;
  headPitch: number;
  earPerk: number;
  loafBlend: number;
  sitBlend: number;
  walkCycle: number;
  tailPhase: number;
  blinkPhase: number;
  stepAccum: number;
  nextFootSide: -1 | 1;
  summonTarget: { x: number; z: number } | null;
  summonInspectTimer: number;
}

export interface PointerInput {
  active: boolean;
  x: number;
  z: number;
  vx: number;
  vz: number;
}

export interface PawStepEvent {
  catId: number;
  x: number;
  z: number;
  angle: number;
  side: -1 | 1;
  running: boolean;
}

export interface CatSimulationOptions {
  seed?: number;
  obstacles?: readonly Obstacle[];
  arenaRadius?: number;
}

export const CAT_COUNT = 5;
export const CAT_BODY_RADIUS = 0.48;
export const AWARENESS_RADIUS = 3.5;
export const HERD_RADIUS = 2.45;
export const SUMMON_STOP_DISTANCE = 0.92;

const LAMP_COZY_SPOT = { x: 3.6, z: -2.0 };

export const CAT_TRAITS: readonly CatTrait[] = [
  {
    id: 0,
    name: '雪团',
    variant: 'scarf', // Sky-Scarf Explorer
    scale: 1.04,
    eyeColorHex: 0x3ca2e8,
    leftEyeColorHex: 0x3ca2e8,
    rightEyeColorHex: 0x3ca2e8,
    earPinkHex: 0xf9a4be,
    furTintHex: 0xfffdf9,
    blushIntensity: 0.5,
    restStyle: 'mixed',
    loafPreference: 0.36,
    speedFactor: 1.05,
    curiosity: 1.1,
    lampAffinity: 0.42,
  },
  {
    id: 1,
    name: '奶泡',
    variant: 'fold', // Folded-Ear Cream-Tipped Napper
    scale: 1.0,
    eyeColorHex: 0xd9872d,
    leftEyeColorHex: 0xd9872d,
    rightEyeColorHex: 0xd9872d,
    earPinkHex: 0xf7a4bc,
    furTintHex: 0xfffaf2,
    blushIntensity: 0.56,
    restStyle: 'loaf',
    loafPreference: 0.68,
    speedFactor: 0.94,
    curiosity: 0.92,
    lampAffinity: 0.88,
  },
  {
    id: 2,
    name: '云朵',
    variant: 'kitten', // Bell-Collar Fluffy Kitten
    scale: 0.91,
    eyeColorHex: 0x4ca898,
    leftEyeColorHex: 0x4ca898,
    rightEyeColorHex: 0x4ca898,
    earPinkHex: 0xfaa9c2,
    furTintHex: 0xfffefb,
    blushIntensity: 0.58,
    restStyle: 'mixed',
    loafPreference: 0.42,
    speedFactor: 1.09,
    curiosity: 1.32,
    lampAffinity: 0.55,
  },
  {
    id: 3,
    name: '小糖',
    variant: 'oddeye', // Odd-Eyed Graceful Cat
    scale: 1.02,
    eyeColorHex: 0x3aa0ea,
    leftEyeColorHex: 0x3aa0ea, // clear sky-blue left eye
    rightEyeColorHex: 0xe3962c, // warm golden-amber right eye
    earPinkHex: 0xf8a7c0,
    furTintHex: 0xfefeff,
    blushIntensity: 0.46,
    restStyle: 'sit',
    loafPreference: 0.58,
    speedFactor: 0.98,
    curiosity: 1.04,
    lampAffinity: 0.62,
  },
  {
    id: 4,
    name: '白露',
    variant: 'bobtail', // Bobtail Blush Snowball with Ahoge
    scale: 1.07,
    eyeColorHex: 0x8f573d,
    leftEyeColorHex: 0x8f573d,
    rightEyeColorHex: 0x8f573d,
    earPinkHex: 0xf89bb8,
    furTintHex: 0xfffcf6,
    blushIntensity: 0.72,
    restStyle: 'mixed',
    loafPreference: 0.48,
    speedFactor: 1.0,
    curiosity: 1.06,
    lampAffinity: 0.65,
  },
] as const;

const INITIAL_PLACEMENTS: ReadonlyArray<{
  x: number;
  z: number;
  angle: number;
  state: CatBehaviorState;
  timer: number;
}> = [
  { x: -1.3, z: 2.85, angle: 0.42, state: 'wander', timer: 5.5 }, // scarf explorer
  { x: 2.15, z: -0.45, angle: -0.32, state: 'loaf', timer: 6.8 }, // fold napper
  { x: 0.48, z: 1.2, angle: 0.24, state: 'wander', timer: 4.8 }, // bell kitten
  { x: 2.85, z: 2.05, angle: -0.46, state: 'sit', timer: 6.4 }, // odd-eye sitter
  { x: -2.85, z: 1.75, angle: 0.62, state: 'wander', timer: 5.8 }, // bobtail snowball
];

function createSeededRng(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function clamp(value: number, min: number, max: number): number {
  if (value < min) return min;
  if (value > max) return max;
  return value;
}

export function normalizeAngle(angle: number): number {
  let a = angle;
  while (a > Math.PI) a -= Math.PI * 2;
  while (a < -Math.PI) a += Math.PI * 2;
  return a;
}

export function angleLerp(current: number, target: number, factor: number): number {
  const diff = normalizeAngle(target - current);
  return normalizeAngle(current + diff * clamp(factor, 0, 1));
}

function projectOutsideObstacles(
  x: number,
  z: number,
  obstacles: readonly Obstacle[],
  clearance: number,
): { x: number; z: number } {
  let px = x;
  let pz = z;
  for (let pass = 0; pass < 2; pass++) {
    for (const obs of obstacles) {
      const dx = px - obs.x;
      const dz = pz - obs.z;
      const minDist = obs.radius + clearance;
      const distSq = dx * dx + dz * dz;
      if (distSq < minDist * minDist) {
        const dist = Math.sqrt(distSq);
        if (dist > 1e-4) {
          px = obs.x + (dx / dist) * minDist;
          pz = obs.z + (dz / dist) * minDist;
        } else {
          px = obs.x - minDist;
        }
      }
    }
  }
  return { x: px, z: pz };
}

export class CatSimulation {
  readonly cats: CatAgentState[];
  readonly obstacles: readonly Obstacle[];
  readonly arenaRadius: number;
  private readonly rng: () => number;
  private elapsed = 0;

  constructor(options: CatSimulationOptions = {}) {
    this.rng = createSeededRng(options.seed ?? 20261128);
    this.obstacles = options.obstacles ?? COURTYARD_OBSTACLES;
    this.arenaRadius = options.arenaRadius ?? ARENA_RADIUS;

    this.cats = CAT_TRAITS.map((trait, idx) => {
      const place = INITIAL_PLACEMENTS[idx];
      const safePos = projectOutsideObstacles(place.x, place.z, this.obstacles, CAT_BODY_RADIUS);
      return {
        id: trait.id,
        trait,
        x: safePos.x,
        z: safePos.z,
        vx: 0,
        vz: 0,
        angle: place.angle,
        speed: 0,
        state: place.state,
        stateTimer: place.timer,
        herdGraceTimer: 0,
        wanderAngle: place.angle,
        headYaw: 0,
        headPitch: 0,
        earPerk: place.state === 'sit' ? 0.55 : 0.2,
        loafBlend: place.state === 'loaf' ? 1 : 0,
        sitBlend: place.state === 'sit' ? 1 : 0,
        walkCycle: idx * 1.35,
        tailPhase: idx * 1.7,
        blinkPhase: idx * 2.1,
        stepAccum: 0,
        nextFootSide: idx % 2 === 0 ? 1 : -1,
        summonTarget: null,
        summonInspectTimer: 0,
      };
    });
  }

  private pickRestState(trait: CatTrait): 'loaf' | 'sit' {
    if (trait.restStyle === 'loaf') {
      return this.rng() < 0.8 ? 'loaf' : 'sit';
    }
    if (trait.restStyle === 'sit') {
      return this.rng() < 0.82 ? 'sit' : 'loaf';
    }
    return this.rng() < 0.5 ? 'loaf' : 'sit';
  }

  /**
   * Click-to-summon curiosity: attracts the 1-2 nearest un-herded cats gently toward (x, z).
   * Returns IDs of cats that responded to the summon.
   */
  triggerSummon(rawX: number, rawZ: number, pointer?: PointerInput): number[] {
    if (!Number.isFinite(rawX) || !Number.isFinite(rawZ)) return [];

    // Clamp summon point comfortably inside arena and outside obstacles
    let tx = rawX;
    let tz = rawZ;
    const maxR = Math.max(1, this.arenaRadius - 0.9);
    const r = Math.hypot(tx, tz);
    if (r > maxR) {
      tx = (tx / r) * maxR;
      tz = (tz / r) * maxR;
    }
    const safeTarget = projectOutsideObstacles(tx, tz, this.obstacles, 0.35);

    const candidates = this.cats
      .filter((cat) => {
        if (cat.state === 'herded' && cat.herdGraceTimer > 0.15) return false;
        if (pointer?.active) {
          const pDist = Math.hypot(cat.x - pointer.x, cat.z - pointer.z);
          if (pDist < HERD_RADIUS * 0.92) return false;
        }
        return true;
      })
      .map((cat) => ({
        cat,
        score: Math.hypot(cat.x - safeTarget.x, cat.z - safeTarget.z) / cat.trait.curiosity,
      }))
      .sort((a, b) => a.score - b.score);

    const chosen: number[] = [];
    const maxSummoned = Math.min(2, candidates.length);
    for (let i = 0; i < maxSummoned; i++) {
      const { cat } = candidates[i];
      if (i === 1 && Math.hypot(cat.x - safeTarget.x, cat.z - safeTarget.z) > 10.5) {
        continue;
      }
      cat.state = 'curious';
      cat.summonTarget = { x: safeTarget.x, z: safeTarget.z };
      cat.summonInspectTimer = 2.1 + this.rng() * 1.1;
      cat.stateTimer = 8.0;
      chosen.push(cat.id);
    }

    return chosen;
  }

  /**
   * Advances all 5 cats by dt seconds and returns emitted paw-print step events.
   */
  step(dtRaw: number, pointer: PointerInput, darkMix = 0): PawStepEvent[] {
    const dt = clamp(Number.isFinite(dtRaw) ? dtRaw : 0, 0, 0.05);
    if (dt <= 0) return [];

    this.elapsed += dt;
    const steps: PawStepEvent[] = [];
    const safeRadius = this.arenaRadius - 0.85;
    const hardRadius = this.arenaRadius - 0.32;
    const nightBias = clamp(darkMix, 0, 1);

    const pointerSpeed = pointer.active ? Math.hypot(pointer.vx, pointer.vz) : 0;
    const hasPointerDir = pointerSpeed > 0.25;
    const pointerDirX = hasPointerDir ? pointer.vx / pointerSpeed : 0;
    const pointerDirZ = hasPointerDir ? pointer.vz / pointerSpeed : 0;
    const pointerSweepWeight = clamp(pointerSpeed / 5.5, 0, 1);

    for (let i = 0; i < this.cats.length; i++) {
      const cat = this.cats[i];
      const prevX = cat.x;
      const prevZ = cat.z;

      let desireX = 0;
      let desireZ = 0;
      let maxSpeed = 0.95 * cat.trait.speedFactor;
      let targetHeadYaw = 0;
      let targetHeadPitch = 0;
      let targetEarPerk = 0.25;

      // -----------------------------------------------------------------------
      // 1. Pointer Awareness & Herding Detection
      // -----------------------------------------------------------------------
      let pDx = 0;
      let pDz = 0;
      let pDist = Infinity;
      if (pointer.active && Number.isFinite(pointer.x) && Number.isFinite(pointer.z)) {
        pDx = cat.x - pointer.x;
        pDz = cat.z - pointer.z;
        pDist = Math.hypot(pDx, pDz);
      }

      if (cat.herdGraceTimer > 0) {
        cat.herdGraceTimer = Math.max(0, cat.herdGraceTimer - dt);
      }

      if (pointer.active && pDist < HERD_RADIUS) {
        cat.state = 'herded';
        cat.herdGraceTimer = 0.48;
        cat.summonTarget = null;
      } else if (cat.state === 'herded' && cat.herdGraceTimer <= 0) {
        if (pointer.active && pDist < AWARENESS_RADIUS) {
          cat.state = 'alert';
          cat.stateTimer = 1.4;
        } else {
          cat.state = 'wander';
          cat.wanderAngle = cat.angle;
          cat.stateTimer = 3.2 + this.rng() * 3.5;
        }
      } else if (
        pointer.active &&
        pDist < AWARENESS_RADIUS &&
        cat.state !== 'herded' &&
        cat.state !== 'curious'
      ) {
        cat.state = 'alert';
        cat.stateTimer = Math.max(cat.stateTimer, 0.9);
      } else if (cat.state === 'alert' && (!pointer.active || pDist >= AWARENESS_RADIUS + 0.4)) {
        cat.stateTimer -= dt;
        if (cat.stateTimer <= 0) {
          const rest = this.rng() < cat.trait.loafPreference * 0.65;
          cat.state = rest ? this.pickRestState(cat.trait) : 'wander';
          cat.stateTimer = rest ? 4.5 + this.rng() * 5.0 : 4.2 + this.rng() * 4.5;
          cat.wanderAngle = cat.angle + (this.rng() - 0.5) * 0.8;
        }
      }

      // -----------------------------------------------------------------------
      // 2. State-Specific Steering Behavior
      // -----------------------------------------------------------------------
      if (cat.state === 'herded') {
        maxSpeed = 3.25 * cat.trait.speedFactor;
        targetEarPerk = 1.0;
        targetHeadPitch = 0.08;

        if (pointer.active && pDist < HERD_RADIUS + 0.9) {
          const t = clamp(1 - pDist / (HERD_RADIUS + 0.35), 0, 1);
          const rx = pDist > 1e-4 ? pDx / pDist : Math.sin(cat.angle);
          const rz = pDist > 1e-4 ? pDz / pDist : Math.cos(cat.angle);

          const radialForce = (0.45 + 1.95 * t * t) * 4.2;
          desireX += rx * radialForce;
          desireZ += rz * radialForce;

          if (hasPointerDir) {
            const sweepForce = (1.35 + 2.15 * t) * pointerSweepWeight * 1.45;
            desireX += pointerDirX * sweepForce;
            desireZ += pointerDirZ * sweepForce;
          }

          const angleToPointer = Math.atan2(pointer.x - cat.x, pointer.z - cat.z);
          targetHeadYaw = clamp(normalizeAngle(angleToPointer - cat.angle) * 0.35, -0.55, 0.55);
        } else {
          desireX += Math.sin(cat.angle) * 1.5;
          desireZ += Math.cos(cat.angle) * 1.5;
        }
      } else if (cat.state === 'curious' && cat.summonTarget) {
        maxSpeed = 1.68 * cat.trait.speedFactor;
        targetEarPerk = 0.88;
        targetHeadPitch = -0.08;
        cat.stateTimer -= dt;

        const sx = cat.summonTarget.x - cat.x;
        const sz = cat.summonTarget.z - cat.z;
        const sDist = Math.hypot(sx, sz);
        const angleToTarget = Math.atan2(sx, sz);

        if (sDist > SUMMON_STOP_DISTANCE + 0.08) {
          const arrivalScale = clamp((sDist - SUMMON_STOP_DISTANCE) / 1.45, 0.22, 1.0);
          desireX += (sx / sDist) * maxSpeed * arrivalScale * 2.4;
          desireZ += (sz / sDist) * maxSpeed * arrivalScale * 2.4;
          targetHeadYaw = clamp(normalizeAngle(angleToTarget - cat.angle) * 0.65, -0.65, 0.65);
        } else {
          cat.angle = angleLerp(cat.angle, angleToTarget, clamp(4.2 * dt, 0, 1));
          targetHeadYaw = Math.sin(this.elapsed * 2.2 + cat.id) * 0.16;
          targetHeadPitch = -0.12;
          cat.summonInspectTimer -= dt;
        }

        if (cat.summonInspectTimer <= 0 || cat.stateTimer <= 0) {
          cat.summonTarget = null;
          const rest = this.rng() < cat.trait.loafPreference;
          cat.state = rest ? this.pickRestState(cat.trait) : 'wander';
          cat.stateTimer = rest ? 4.8 + this.rng() * 5.2 : 4.2 + this.rng() * 4.5;
          cat.wanderAngle = cat.angle + (this.rng() - 0.5) * 1.2;
        }
      } else if (cat.state === 'alert') {
        maxSpeed = 0.25;
        targetEarPerk = 0.95;
        targetHeadPitch = 0.06;
        if (pointer.active) {
          const angleToPointer = Math.atan2(pointer.x - cat.x, pointer.z - cat.z);
          const relYaw = normalizeAngle(angleToPointer - cat.angle);
          targetHeadYaw = clamp(relYaw, -0.78, 0.78);
          if (Math.abs(relYaw) > 1.05 && cat.loafBlend < 0.5 && cat.sitBlend < 0.5) {
            cat.angle = angleLerp(cat.angle, angleToPointer, clamp(2.4 * dt, 0, 1));
          }
        }
      } else if (cat.state === 'loaf' || cat.state === 'sit') {
        maxSpeed = 0;
        const isSitting = cat.state === 'sit';
        targetEarPerk = isSitting ? 0.58 : 0.12;
        targetHeadYaw = Math.sin(this.elapsed * (isSitting ? 0.72 : 0.45) + cat.id * 1.9) * 0.26;
        targetHeadPitch = isSitting
          ? -0.04 + Math.sin(this.elapsed * 0.5 + cat.id) * 0.04
          : Math.sin(this.elapsed * 0.4 + cat.id) * 0.03;
        cat.stateTimer -= dt;
        if (cat.stateTimer <= 0) {
          cat.state = 'wander';
          cat.wanderAngle = cat.angle + (this.rng() - 0.5) * 1.6;
          cat.stateTimer = 4.6 + this.rng() * 5.2;
        }
      } else {
        // 'wander': smooth Reynolds wander circle + subtle center/night-lamp pull
        maxSpeed = 0.96 * cat.trait.speedFactor;
        targetEarPerk = 0.36;
        cat.stateTimer -= dt;

        cat.wanderAngle = normalizeAngle(cat.wanderAngle + (this.rng() - 0.5) * 2.1 * dt);
        desireX += Math.sin(cat.wanderAngle) * 1.35;
        desireZ += Math.cos(cat.wanderAngle) * 1.35;

        const homeX = nightBias * cat.trait.lampAffinity * LAMP_COZY_SPOT.x * 0.62;
        const homeZ = nightBias * cat.trait.lampAffinity * LAMP_COZY_SPOT.z * 0.62;
        const toHomeX = homeX - cat.x;
        const toHomeZ = homeZ - cat.z;
        const homeDist = Math.hypot(toHomeX, toHomeZ);
        if (homeDist > 3.6) {
          const pull = clamp((homeDist - 3.6) / 6.5, 0, 0.85);
          desireX += (toHomeX / homeDist) * pull * 0.85;
          desireZ += (toHomeZ / homeDist) * pull * 0.85;
        }

        targetHeadYaw = Math.sin(this.elapsed * 0.9 + cat.id * 2.3) * 0.14;

        if (cat.stateTimer <= 0) {
          const shouldRest = this.rng() < cat.trait.loafPreference;
          cat.state = shouldRest ? this.pickRestState(cat.trait) : 'wander';
          cat.stateTimer = shouldRest ? 5.2 + this.rng() * 6.0 : 4.2 + this.rng() * 5.0;
          if (!shouldRest) {
            cat.wanderAngle = normalizeAngle(cat.angle + (this.rng() - 0.5) * 1.4);
          }
        }
      }

      // -----------------------------------------------------------------------
      // 3. Cat-Cat Separation, Obstacle Avoidance & Soft Arena Containment
      // -----------------------------------------------------------------------
      const isResting = cat.state === 'loaf' || cat.state === 'sit';
      const isMovingIntent = !isResting && cat.state !== 'alert';

      for (let j = 0; j < this.cats.length; j++) {
        if (i === j) continue;
        const other = this.cats[j];
        const dx = cat.x - other.x;
        const dz = cat.z - other.z;
        const dist = Math.hypot(dx, dz);
        const minSpace = 1.48;
        if (dist < minSpace) {
          const nx = dist > 1e-4 ? dx / dist : Math.cos(cat.id * 1.7);
          const nz = dist > 1e-4 ? dz / dist : Math.sin(cat.id * 1.7);
          const push = (1 - dist / minSpace) * (isMovingIntent ? 2.8 : 1.1);
          desireX += nx * push;
          desireZ += nz * push;
        }
      }

      for (const obs of this.obstacles) {
        const dx = cat.x - obs.x;
        const dz = cat.z - obs.z;
        const dist = Math.hypot(dx, dz);
        const avoidDist = obs.radius + CAT_BODY_RADIUS + 0.95;
        if (dist < avoidDist) {
          const nx = dist > 1e-4 ? dx / dist : 1;
          const nz = dist > 1e-4 ? dz / dist : 0;
          const prox = clamp(1 - dist / avoidDist, 0, 1);
          const repulse = (0.8 + 4.4 * prox * prox) * 1.35;
          desireX += nx * repulse;
          desireZ += nz * repulse;

          const cross = Math.sin(cat.angle) * nz - Math.cos(cat.angle) * nx;
          const sideSign = cross >= 0 ? 1 : -1;
          desireX += -nz * sideSign * prox * 1.25;
          desireZ += nx * sideSign * prox * 1.25;
        }
      }

      const distFromOrigin = Math.hypot(cat.x, cat.z);
      if (distFromOrigin > safeRadius - 1.55) {
        const excess = clamp((distFromOrigin - (safeRadius - 1.55)) / 2.2, 0, 1.5);
        const invR = 1 / Math.max(distFromOrigin, 1e-4);
        const inward = excess * excess * 4.8;
        desireX -= cat.x * invR * inward;
        desireZ -= cat.z * invR * inward;
      }

      // -----------------------------------------------------------------------
      // 4. Velocity Integration, Damping & Angular Turn-Rate Limiting
      // -----------------------------------------------------------------------
      const desireMag = Math.hypot(desireX, desireZ);
      let targetVx = 0;
      let targetVz = 0;
      if (desireMag > 1e-3 && (maxSpeed > 0 || desireMag > 1.2)) {
        const effectiveMax = maxSpeed > 0 ? maxSpeed : 0.9;
        const clampedSpeed = Math.min(desireMag, effectiveMax);
        targetVx = (desireX / desireMag) * clampedSpeed;
        targetVz = (desireZ / desireMag) * clampedSpeed;
      }

      const damping = cat.state === 'herded' ? 7.8 : isResting ? 6.5 : 4.8;
      const blend = 1 - Math.exp(-damping * dt);
      cat.vx += (targetVx - cat.vx) * blend;
      cat.vz += (targetVz - cat.vz) * blend;

      if (isResting && Math.hypot(cat.vx, cat.vz) < 0.03) {
        cat.vx = 0;
        cat.vz = 0;
      }

      cat.x += cat.vx * dt;
      cat.z += cat.vz * dt;

      // Hard obstacle boundary protection
      for (const obs of this.obstacles) {
        const dx = cat.x - obs.x;
        const dz = cat.z - obs.z;
        const minClear = obs.radius + CAT_BODY_RADIUS * 0.78;
        const distSq = dx * dx + dz * dz;
        if (distSq < minClear * minClear) {
          const dist = Math.sqrt(distSq);
          const nx = dist > 1e-4 ? dx / dist : 1;
          const nz = dist > 1e-4 ? dz / dist : 0;
          cat.x = obs.x + nx * minClear;
          cat.z = obs.z + nz * minClear;
          const vn = cat.vx * nx + cat.vz * nz;
          if (vn < 0) {
            cat.vx -= vn * nx;
            cat.vz -= vn * nz;
          }
          cat.wanderAngle = Math.atan2(nx, nz);
        }
      }

      // Hard arena containment
      const postR = Math.hypot(cat.x, cat.z);
      if (postR > hardRadius) {
        const nx = cat.x / postR;
        const nz = cat.z / postR;
        cat.x = nx * hardRadius;
        cat.z = nz * hardRadius;
        const outwardV = cat.vx * nx + cat.vz * nz;
        if (outwardV > 0) {
          cat.vx -= outwardV * nx;
          cat.vz -= outwardV * nz;
        }
        cat.wanderAngle = Math.atan2(-nx, -nz);
      }

      cat.speed = Math.hypot(cat.vx, cat.vz);

      if (cat.speed > 0.1) {
        const desiredAngle = Math.atan2(cat.vx, cat.vz);
        const turnRate = cat.state === 'herded' ? 9.2 : cat.state === 'curious' ? 6.4 : 4.8;
        cat.angle = angleLerp(cat.angle, desiredAngle, clamp(turnRate * dt, 0, 1));
      }

      // Smooth secondary animation channels (loaf & sit poses)
      const targetLoaf = cat.state === 'loaf' && cat.speed < 0.16 ? 1 : 0;
      const targetSit = cat.state === 'sit' && cat.speed < 0.16 ? 1 : 0;
      const poseEase = 1 - Math.exp(-4.4 * dt);
      cat.loafBlend += (targetLoaf - cat.loafBlend) * poseEase;
      cat.sitBlend += (targetSit - cat.sitBlend) * poseEase;

      cat.headYaw += (targetHeadYaw - cat.headYaw) * (1 - Math.exp(-6.5 * dt));
      cat.headPitch += (targetHeadPitch - cat.headPitch) * (1 - Math.exp(-6.0 * dt));
      cat.earPerk += (targetEarPerk - cat.earPerk) * (1 - Math.exp(-7.5 * dt));

      const walkFreq = cat.state === 'herded' ? 5.6 : 4.4;
      cat.walkCycle += cat.speed * walkFreq * dt;
      const tailSpeed =
        cat.state === 'herded'
          ? 5.4
          : cat.state === 'loaf'
            ? 1.25
            : cat.state === 'sit'
              ? 1.7
              : 2.55;
      cat.tailPhase += tailSpeed * dt;
      cat.blinkPhase += dt;

      // -----------------------------------------------------------------------
      // 5. Paw-Print & Snow-Puff Step Emitter
      // -----------------------------------------------------------------------
      const moved = Math.hypot(cat.x - prevX, cat.z - prevZ);
      if (cat.speed > 0.18 && cat.loafBlend < 0.45 && cat.sitBlend < 0.45) {
        cat.stepAccum += moved;
        const isRunning = cat.speed > 1.72 || cat.state === 'herded';
        const stride = (isRunning ? 0.31 : 0.38) * cat.trait.scale;
        if (cat.stepAccum >= stride) {
          cat.stepAccum -= stride;
          const side = cat.nextFootSide;
          cat.nextFootSide = side === 1 ? -1 : 1;

          const sinA = Math.sin(cat.angle);
          const cosA = Math.cos(cat.angle);
          const latOffset = side * 0.125 * cat.trait.scale;
          const backOffset = -0.09 * cat.trait.scale;
          steps.push({
            catId: cat.id,
            x: cat.x + cosA * latOffset + sinA * backOffset,
            z: cat.z - sinA * latOffset + cosA * backOffset,
            angle: cat.angle,
            side,
            running: isRunning,
          });
        }
      }
    }

    return steps;
  }
}
