import type * as ThreeNS from 'three';

export const ARENA_RADIUS = 10.5;
export const TERRAIN_SIZE = 58;

export interface Vec3 {
  x: number;
  y: number;
  z: number;
}

export interface SnowTerrainHandle {
  mesh: ThreeNS.Mesh;
  material: ThreeNS.MeshStandardMaterial;
  updateTheme: (darkMix: number, time: number, lightDir?: Vec3) => void;
  dispose: () => void;
}

function clamp01(value: number): number {
  if (value <= 0) return 0;
  if (value >= 1) return 1;
  return value;
}

function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = clamp01((x - edge0) / (edge1 - edge0));
  return t * t * (3 - 2 * t);
}

/**
 * Deterministic low-frequency winter snow heightfield.
 * Keeps the central clearing calm and gentle for herding cats while rising into
 * soft nestled perimeter banks along the back and flanks of the courtyard.
 */
export function getSnowHeight(x: number, z: number): number {
  const r = Math.hypot(x, z);

  // Low-frequency smooth snow drifts
  const primaryDrift = Math.sin(x * 0.21 + 0.35) * Math.cos(z * 0.18 - 0.25) * 0.19;
  const secondaryDrift = Math.sin(x * 0.11 - z * 0.13 + 1.05) * 0.13;
  const broadRoll = Math.cos((x + z * 0.85) * 0.075 - 0.4) * 0.08;

  // Attenuate undulations near the center clearing so cats feel comfortably grounded
  const clearingFactor = 0.48 + 0.52 * smoothstep(1.8, 8.2, r);

  // Soft rising perimeter snow banks at the back (-Z) and sides (|X|), kept low in front (+Z)
  const backBank = smoothstep(-3.8, -16.5, z) * 1.48;
  const frontSuppression = 1 - smoothstep(3.5, 11.5, z) * 0.72;
  const sideBank = smoothstep(7.2, 19.5, Math.abs(x)) * frontSuppression * 1.18;

  // Subtle cozy snow pillow mound behind the back-right pine/bench corner
  const cornerDx = x - 7.8;
  const cornerDz = z + 5.8;
  const cornerMound = Math.exp(-(cornerDx * cornerDx + cornerDz * cornerDz) / 22) * 0.34;

  return (
    (primaryDrift + secondaryDrift + broadRoll) * clearingFactor + backBank + sideBank + cornerMound
  );
}

/**
 * Smooth surface normal computed via central differences on getSnowHeight.
 * Always returns a unit-length upward-pointing vector.
 */
export function getSnowNormal(x: number, z: number): Vec3 {
  const eps = 0.05;
  const hL = getSnowHeight(x - eps, z);
  const hR = getSnowHeight(x + eps, z);
  const hD = getSnowHeight(x, z - eps);
  const hU = getSnowHeight(x, z + eps);

  const dhdx = (hR - hL) / (2 * eps);
  const dhdz = (hU - hD) / (2 * eps);

  const nx = -dhdx;
  const ny = 1;
  const nz = -dhdz;
  const invLen = 1 / Math.hypot(nx, ny, nz);

  return {
    x: nx * invLen,
    y: ny * invLen,
    z: nz * invLen,
  };
}

/**
 * Builds the displaced smooth winter snow terrain with view-dependent
 * micro snow-crystal sparkles and crisp sunlit/sky-blue shadow tinting.
 */
export function createSnowTerrain(THREE: typeof ThreeNS): SnowTerrainHandle {
  const segments = 144;
  const geometry = new THREE.PlaneGeometry(TERRAIN_SIZE, TERRAIN_SIZE, segments, segments);
  geometry.rotateX(-Math.PI / 2);

  const posAttr = geometry.attributes.position as ThreeNS.BufferAttribute;
  const normAttr = geometry.attributes.normal as ThreeNS.BufferAttribute;

  for (let i = 0; i < posAttr.count; i++) {
    const vx = posAttr.getX(i);
    const vz = posAttr.getZ(i);
    const vy = getSnowHeight(vx, vz);
    posAttr.setY(i, vy);

    const n = getSnowNormal(vx, vz);
    normAttr.setXYZ(i, n.x, n.y, n.z);
  }
  posAttr.needsUpdate = true;
  normAttr.needsUpdate = true;
  geometry.computeBoundingSphere();

  const dayBaseColor = new THREE.Color(0xfffdf9);
  const nightBaseColor = new THREE.Color(0x88a8d4);
  const currentBaseColor = dayBaseColor.clone();

  const uniforms = {
    uTime: { value: 0 },
    uDarkMix: { value: 0 },
    uLightDir: { value: new THREE.Vector3(-0.56, 0.66, 0.49).normalize() },
    uShadowTintDay: { value: new THREE.Color(0x94cbf2) },
    uShadowTintNight: { value: new THREE.Color(0x28436e) },
    uSunWarmTint: { value: new THREE.Color(0xfffcf4) },
    uSparkleDay: { value: new THREE.Color(0xffffff) },
    uSparkleNight: { value: new THREE.Color(0xd8ecff) },
  };

  const material = new THREE.MeshStandardMaterial({
    color: currentBaseColor,
    roughness: 0.9,
    metalness: 0.0,
  });

  material.customProgramCacheKey = () => 'snow-courtyard-terrain-v1';
  material.onBeforeCompile = (shader) => {
    shader.uniforms.uTime = uniforms.uTime;
    shader.uniforms.uDarkMix = uniforms.uDarkMix;
    shader.uniforms.uLightDir = uniforms.uLightDir;
    shader.uniforms.uShadowTintDay = uniforms.uShadowTintDay;
    shader.uniforms.uShadowTintNight = uniforms.uShadowTintNight;
    shader.uniforms.uSunWarmTint = uniforms.uSunWarmTint;
    shader.uniforms.uSparkleDay = uniforms.uSparkleDay;
    shader.uniforms.uSparkleNight = uniforms.uSparkleNight;

    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        `#include <common>
varying vec3 vSnowWorldPos;
varying vec3 vSnowWorldNormal;`,
      )
      .replace(
        '#include <project_vertex>',
        `#include <project_vertex>
vec4 snowWp = modelMatrix * vec4(transformed, 1.0);
vSnowWorldPos = snowWp.xyz;
vSnowWorldNormal = normalize(mat3(modelMatrix) * objectNormal);`,
      );

    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
varying vec3 vSnowWorldPos;
varying vec3 vSnowWorldNormal;
uniform float uTime;
uniform float uDarkMix;
uniform vec3 uLightDir;
uniform vec3 uShadowTintDay;
uniform vec3 uShadowTintNight;
uniform vec3 uSunWarmTint;
uniform vec3 uSparkleDay;
uniform vec3 uSparkleNight;

float snowHash21(vec2 p) {
  p = fract(p * vec2(123.34, 456.21));
  p += dot(p, p + 45.32);
  return fract(p.x * p.y);
}

vec2 snowHash22(vec2 p) {
  float n = snowHash21(p);
  return vec2(n, snowHash21(p + n * 19.37 + 7.13));
}

float snowMicroGlint(vec2 xz, vec3 worldN, vec3 halfVec, float scale, float threshold, float timePhase) {
  vec2 grid = xz * scale;
  vec2 cell = floor(grid);
  vec2 local = fract(grid) - 0.5;
  vec2 rnd = snowHash22(cell);

  // Soft circular crystal footprint inside its cell prevents aliasing/shimmering
  float cellDist = length(local - (rnd - 0.5) * 0.42);
  float crystalMask = smoothstep(0.26, 0.04, cellDist);
  float densityMask = step(threshold, rnd.x);

  vec2 tilt = (snowHash22(cell + 17.1) - 0.5) * 0.65;
  vec3 facetN = normalize(worldN + vec3(tilt.x, 0.0, tilt.y));
  float spec = pow(max(dot(facetN, halfVec), 0.0), 42.0);
  float breath = 0.72 + 0.28 * sin(timePhase + rnd.y * 28.0);
  return spec * crystalMask * densityMask * breath;
}`,
      )
      .replace(
        '#include <opaque_fragment>',
        `vec3 snowN = normalize(vSnowWorldNormal);
vec3 snowViewDir = normalize(cameraPosition - vSnowWorldPos);
float snowDirectLuma = dot(reflectedLight.directDiffuse, vec3(0.299, 0.587, 0.114));
float snowLitMask = smoothstep(0.04, 0.36, snowDirectLuma);

// Keep cast shadows crisp sky-blue in daylight and rich moonlit navy at night
vec3 shadowTint = mix(uShadowTintDay, uShadowTintNight, uDarkMix);
float coolBlend = (1.0 - snowLitMask) * mix(0.32, 0.24, uDarkMix);
outgoingLight = mix(outgoingLight, outgoingLight * shadowTint * 1.12, coolBlend);

// Luminous sunlit cream-white lift on open sunlit snow (matches #fffdf9 editorial palette)
// and gentle serene moonlight blue lift on night drifts so terrain never crushes near-black
vec3 daySunLift = vec3(0.19, 0.185, 0.165) * snowLitMask * (1.0 - uDarkMix);
vec3 nightMoonLift = vec3(0.018, 0.032, 0.058) * (0.65 + 0.35 * snowLitMask) * uDarkMix;
outgoingLight = mix(outgoingLight, outgoingLight * uSunWarmTint, snowLitMask * (1.0 - uDarkMix) * 0.12) + daySunLift + nightMoonLift;

// Delicate view-dependent micro snow-crystal sparkles (two staggered spatial scales)
vec3 snowHalfVec = normalize(normalize(uLightDir) + snowViewDir);
float camDist = length(cameraPosition - vSnowWorldPos);
float sparkleFade = (1.0 - smoothstep(9.0, 26.0, camDist)) * smoothstep(2.0, 4.5, camDist);
float glintA = snowMicroGlint(vSnowWorldPos.xz, snowN, snowHalfVec, 11.5, 0.78, uTime * 1.15);
float glintB = snowMicroGlint(vSnowWorldPos.xz + vec2(3.7, -2.1), snowN, snowHalfVec, 18.0, 0.84, uTime * 1.65);
float totalGlint = (glintA * 0.75 + glintB * 0.55) * sparkleFade * snowLitMask;
vec3 sparkleCol = mix(uSparkleDay, uSparkleNight, uDarkMix);
outgoingLight += sparkleCol * totalGlint * mix(0.45, 0.42, uDarkMix);

#include <opaque_fragment>`,
      );
  };

  const mesh = new THREE.Mesh(geometry, material);
  mesh.name = 'snow-terrain';
  mesh.receiveShadow = true;
  mesh.castShadow = false;

  const updateTheme = (darkMix: number, time: number, lightDir?: Vec3) => {
    const t = clamp01(darkMix);
    uniforms.uDarkMix.value = t;
    uniforms.uTime.value = time;
    if (lightDir) {
      uniforms.uLightDir.value.set(lightDir.x, lightDir.y, lightDir.z).normalize();
    }
    currentBaseColor.copy(dayBaseColor).lerp(nightBaseColor, t);
    material.color.copy(currentBaseColor);
  };

  const dispose = () => {
    geometry.dispose();
    material.dispose();
  };

  return { mesh, material, updateTheme, dispose };
}
