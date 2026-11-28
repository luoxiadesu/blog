import type * as ThreeNS from 'three';

export type ObstacleKind = 'pine' | 'stone' | 'bench' | 'streetlamp';

export interface Obstacle {
  x: number;
  z: number;
  radius: number;
  kind: ObstacleKind;
}

/**
 * Pure static courtyard diorama obstacle layout.
 * Clustered in the back-right vignette and far left margin so the central & lower
 * snow clearing stays wide open for playing with the 5 cats and the upper-left area
 * stays calm for floating editorial typography.
 */
export const COURTYARD_OBSTACLES: readonly Obstacle[] = [
  { x: 5.35, z: -2.85, radius: 1.75, kind: 'bench' },
  { x: 3.65, z: -3.65, radius: 0.68, kind: 'streetlamp' },
  { x: 7.2, z: -4.5, radius: 1.48, kind: 'pine' },
  { x: 8.4, z: -1.4, radius: 1.3, kind: 'pine' },
  { x: -8.2, z: 2.3, radius: 1.32, kind: 'pine' },
  { x: 5.95, z: -5.05, radius: 0.82, kind: 'stone' },
  { x: 7.25, z: 0.35, radius: 0.76, kind: 'stone' },
  { x: -6.9, z: 3.25, radius: 0.76, kind: 'stone' },
] as const;

export interface CourtyardPropsHandle {
  group: ThreeNS.Group;
  lampLight: ThreeNS.PointLight;
  lampGlowMaterial: ThreeNS.MeshStandardMaterial;
  lampHalo: ThreeNS.Sprite;
  updateTheme: (darkMix: number, time: number) => void;
  dispose: () => void;
}

function clamp01(value: number): number {
  if (value <= 0) return 0;
  if (value >= 1) return 1;
  return value;
}

function createGlowHaloTexture(THREE: typeof ThreeNS): ThreeNS.Texture | null {
  if (typeof document === 'undefined') return null;
  const size = 128;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;

  const half = size / 2;
  const grad = ctx.createRadialGradient(half, half, 2, half, half, half);
  grad.addColorStop(0.0, 'rgba(255, 242, 206, 0.96)');
  grad.addColorStop(0.24, 'rgba(255, 198, 114, 0.66)');
  grad.addColorStop(0.55, 'rgba(255, 168, 76, 0.22)');
  grad.addColorStop(1.0, 'rgba(255, 168, 76, 0.0)');

  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);

  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.needsUpdate = true;
  return texture;
}

function createGroundPoolTexture(THREE: typeof ThreeNS): ThreeNS.Texture | null {
  if (typeof document === 'undefined') return null;
  const size = 128;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;

  const half = size / 2;
  const grad = ctx.createRadialGradient(half, half, 4, half, half, half);
  grad.addColorStop(0.0, 'rgba(255, 206, 122, 0.88)');
  grad.addColorStop(0.32, 'rgba(255, 178, 84, 0.48)');
  grad.addColorStop(0.68, 'rgba(255, 154, 62, 0.14)');
  grad.addColorStop(1.0, 'rgba(255, 144, 52, 0.0)');

  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);

  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.needsUpdate = true;
  return texture;
}

/**
 * Creates a smooth sculpted snow mantle that drapes cleanly OUTSIDE the upper ~45%
 * of a unit ConeGeometry (radius 1, height 1, y in [-0.5, +0.5]) with strict radial
 * clearance so there is zero Z-fighting and rich green pine needles remain clearly visible.
 */
function createPineSnowMantleGeometry(THREE: typeof ThreeNS): ThreeNS.LatheGeometry {
  const points = [
    new THREE.Vector2(0.0, 0.545),
    new THREE.Vector2(0.075, 0.53),
    new THREE.Vector2(0.165, 0.475),
    new THREE.Vector2(0.295, 0.355),
    new THREE.Vector2(0.425, 0.215),
    new THREE.Vector2(0.535, 0.085),
    new THREE.Vector2(0.575, 0.035),
    new THREE.Vector2(0.55, -0.005),
    new THREE.Vector2(0.47, 0.01),
  ];
  return new THREE.LatheGeometry(points, 16);
}

/**
 * Creates all winter courtyard diorama props (3 plump snow-capped pines,
 * 3 snow-dusted garden stones, 1 cedar wooden bench with snow pillows,
 * and 1 winter streetlamp with warm night PointLight, halo & ground glow pool).
 */
export function createCourtyardProps(
  THREE: typeof ThreeNS,
  getHeight: (x: number, z: number) => number,
): CourtyardPropsHandle {
  const group = new THREE.Group();
  group.name = 'courtyard-props';

  const geometries: ThreeNS.BufferGeometry[] = [];
  const materials: ThreeNS.Material[] = [];
  const textures: ThreeNS.Texture[] = [];

  const trackGeo = <T extends ThreeNS.BufferGeometry>(geo: T): T => {
    geometries.push(geo);
    return geo;
  };
  const trackMat = <T extends ThreeNS.Material>(mat: T): T => {
    materials.push(mat);
    return mat;
  };

  // Shared tactile winter-clay materials
  const snowMatDay = new THREE.Color(0xfffdf9);
  const snowMatNight = new THREE.Color(0x88a8d4);
  const propSnowMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: snowMatDay.clone(),
      roughness: 0.88,
      metalness: 0.0,
    }),
  );

  const trunkMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0x7b563c,
      roughness: 0.9,
      metalness: 0.0,
    }),
  );

  const pineTiersDay = [
    new THREE.Color(0x4b7b6a),
    new THREE.Color(0x578977),
    new THREE.Color(0x649885),
    new THREE.Color(0x73a794),
  ];
  const pineTiersNight = [
    new THREE.Color(0x2d5064),
    new THREE.Color(0x365e74),
    new THREE.Color(0x406c84),
    new THREE.Color(0x4b7b94),
  ];
  const pineMaterials = pineTiersDay.map((col) =>
    trackMat(
      new THREE.MeshStandardMaterial({
        color: col.clone(),
        roughness: 0.88,
        metalness: 0.0,
      }),
    ),
  );

  const stoneDay = new THREE.Color(0x8fa3b8);
  const stoneNight = new THREE.Color(0x435c7d);
  const stoneMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: stoneDay.clone(),
      roughness: 0.88,
      metalness: 0.04,
    }),
  );

  const cedarWoodMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0xc28457,
      roughness: 0.78,
      metalness: 0.0,
    }),
  );

  const cedarDarkWoodMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0xa06840,
      roughness: 0.82,
      metalness: 0.0,
    }),
  );

  const slateMetalMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0x314256,
      roughness: 0.52,
      metalness: 0.36,
    }),
  );

  // ---------------------------------------------------------------------------
  // 1. Stylized Plump Snow-Capped Pine Trees (3, zero Z-fighting)
  // ---------------------------------------------------------------------------
  const pineSpecs = [
    { x: 7.2, z: -4.5, scale: 0.94, rotY: 0.35 },
    { x: 8.4, z: -1.4, scale: 0.82, rotY: 1.65 },
    { x: -8.2, z: 2.3, scale: 0.8, rotY: -0.9 },
  ];

  const tierBaseGeo = trackGeo(new THREE.ConeGeometry(1, 1, 16, 1));
  const pineSnowMantleGeo = trackGeo(createPineSnowMantleGeometry(THREE));
  const snowCapGeo = trackGeo(
    new THREE.SphereGeometry(1, 16, 10, 0, Math.PI * 2, 0, Math.PI * 0.52),
  );
  const snowTuftGeo = trackGeo(new THREE.SphereGeometry(1, 14, 10));
  const trunkGeo = trackGeo(new THREE.CylinderGeometry(0.14, 0.23, 0.95, 10));

  for (const spec of pineSpecs) {
    const tree = new THREE.Group();
    const groundY = getHeight(spec.x, spec.z);
    tree.position.set(spec.x, groundY - 0.12, spec.z);
    tree.rotation.y = spec.rotY;
    tree.scale.setScalar(spec.scale);

    // Snow collar around trunk base
    const baseSnow = new THREE.Mesh(snowTuftGeo, propSnowMat);
    baseSnow.scale.set(0.66, 0.2, 0.64);
    baseSnow.position.set(0, 0.1, 0);
    baseSnow.receiveShadow = true;
    tree.add(baseSnow);

    // Warm wooden trunk
    const trunk = new THREE.Mesh(trunkGeo, trunkMat);
    trunk.position.y = 0.52;
    trunk.castShadow = true;
    trunk.receiveShadow = true;
    tree.add(trunk);

    // 4 clean stacked conical foliage tiers with offset sculpted snow mantles
    const tiers = [
      { y: 1.24, r: 1.22, h: 1.12, mat: pineMaterials[0] },
      { y: 1.88, r: 0.98, h: 1.02, mat: pineMaterials[1] },
      { y: 2.46, r: 0.74, h: 0.9, mat: pineMaterials[2] },
      { y: 2.98, r: 0.48, h: 0.78, mat: pineMaterials[3] },
    ];

    tiers.forEach((tier, idx) => {
      const foliage = new THREE.Mesh(tierBaseGeo, tier.mat);
      foliage.scale.set(tier.r, tier.h, tier.r);
      foliage.position.y = tier.y;
      foliage.rotation.y = idx * 0.52;
      foliage.castShadow = true;
      foliage.receiveShadow = true;
      tree.add(foliage);

      // Soft rounded foliage skirt at bottom of tier keeps clay-plump warmth without intersecting snow
      const foliageSkirt = new THREE.Mesh(snowTuftGeo, tier.mat);
      foliageSkirt.scale.set(tier.r * 0.92, tier.h * 0.2, tier.r * 0.92);
      foliageSkirt.position.y = tier.y - tier.h * 0.42;
      foliageSkirt.castShadow = true;
      foliageSkirt.receiveShadow = true;
      tree.add(foliageSkirt);

      // Cleanly separated snow mantle resting over the upper ~45% of each tier (zero Z-fighting)
      const snowMantle = new THREE.Mesh(pineSnowMantleGeo, propSnowMat);
      snowMantle.scale.set(tier.r, tier.h, tier.r);
      snowMantle.position.y = tier.y;
      snowMantle.rotation.y = idx * 0.52;
      snowMantle.castShadow = true;
      snowMantle.receiveShadow = true;
      tree.add(snowMantle);
    });

    group.add(tree);
  }

  // ---------------------------------------------------------------------------
  // 2. Rounded Snow-Dusted Garden Stones (3)
  // ---------------------------------------------------------------------------
  const stoneSpecs = [
    { x: 5.95, z: -5.05, sx: 0.64, sy: 0.4, sz: 0.54, rotY: 0.4, seed: 1.7 },
    { x: 7.25, z: 0.35, sx: 0.56, sy: 0.35, sz: 0.5, rotY: 2.1, seed: 3.1 },
    { x: -6.9, z: 3.25, sx: 0.58, sy: 0.36, sz: 0.5, rotY: -0.7, seed: 5.3 },
  ];

  for (const spec of stoneSpecs) {
    const stoneGroup = new THREE.Group();
    const groundY = getHeight(spec.x, spec.z);
    stoneGroup.position.set(spec.x, groundY - 0.06, spec.z);
    stoneGroup.rotation.y = spec.rotY;

    // Gently organic pebble shape using deterministic vertex modulation
    const rockGeo = trackGeo(new THREE.IcosahedronGeometry(1, 2));
    const rPos = rockGeo.attributes.position as ThreeNS.BufferAttribute;
    for (let i = 0; i < rPos.count; i++) {
      const px = rPos.getX(i);
      const py = rPos.getY(i);
      const pz = rPos.getZ(i);
      const bump =
        1 +
        Math.sin(px * 2.4 + spec.seed) * 0.08 +
        Math.cos(pz * 2.7 - spec.seed) * 0.07 +
        Math.sin(py * 3.1) * 0.04;
      const flatBottom = py < 0 ? 0.72 : 1.0;
      rPos.setXYZ(i, px * spec.sx * bump, py * spec.sy * bump * flatBottom, pz * spec.sz * bump);
    }
    rockGeo.computeVertexNormals();

    const rock = new THREE.Mesh(rockGeo, stoneMat);
    rock.position.y = spec.sy * 0.55;
    rock.castShadow = true;
    rock.receiveShadow = true;
    stoneGroup.add(rock);

    // Snow cushion resting cleanly on top of the stone
    const stoneSnow = new THREE.Mesh(snowCapGeo, propSnowMat);
    stoneSnow.scale.set(spec.sx * 0.86, spec.sy * 0.64, spec.sz * 0.82);
    stoneSnow.position.set(0.02, spec.sy * 0.74, -0.02);
    stoneSnow.castShadow = true;
    stoneSnow.receiveShadow = true;
    stoneGroup.add(stoneSnow);

    group.add(stoneGroup);
  }

  // ---------------------------------------------------------------------------
  // 3. Charming Stylized Wooden Courtyard Bench
  // ---------------------------------------------------------------------------
  const bench = new THREE.Group();
  bench.name = 'courtyard-bench';
  const benchX = 5.35;
  const benchZ = -2.85;
  const benchGroundY = getHeight(benchX, benchZ);
  bench.position.set(benchX, benchGroundY - 0.05, benchZ);
  bench.rotation.y = -0.52; // faces warmly toward the central snow clearing

  const legGeo = trackGeo(new THREE.BoxGeometry(0.11, 0.56, 0.11));
  const sideRailGeo = trackGeo(new THREE.BoxGeometry(0.09, 0.08, 0.72));
  const armPostGeo = trackGeo(new THREE.BoxGeometry(0.08, 0.34, 0.08));
  const armTopGeo = trackGeo(new THREE.BoxGeometry(0.1, 0.065, 0.68));
  const backSupportGeo = trackGeo(new THREE.BoxGeometry(0.08, 0.66, 0.09));
  const seatPlankGeo = trackGeo(new THREE.BoxGeometry(2.24, 0.075, 0.19));
  const backPlankGeo = trackGeo(new THREE.BoxGeometry(2.24, 0.18, 0.07));

  for (const side of [-1, 1]) {
    const lx = side * 0.86;

    const frontLeg = new THREE.Mesh(legGeo, slateMetalMat);
    frontLeg.position.set(lx, 0.28, 0.27);
    frontLeg.castShadow = true;
    frontLeg.receiveShadow = true;
    bench.add(frontLeg);

    const backLeg = new THREE.Mesh(legGeo, slateMetalMat);
    backLeg.position.set(lx, 0.28, -0.27);
    backLeg.castShadow = true;
    backLeg.receiveShadow = true;
    bench.add(backLeg);

    const sideRail = new THREE.Mesh(sideRailGeo, slateMetalMat);
    sideRail.position.set(lx, 0.52, 0);
    sideRail.castShadow = true;
    bench.add(sideRail);

    const armFront = new THREE.Mesh(armPostGeo, slateMetalMat);
    armFront.position.set(lx, 0.69, 0.26);
    armFront.castShadow = true;
    bench.add(armFront);

    const armTop = new THREE.Mesh(armTopGeo, cedarDarkWoodMat);
    armTop.position.set(lx, 0.85, -0.02);
    armTop.castShadow = true;
    armTop.receiveShadow = true;
    bench.add(armTop);

    const backPost = new THREE.Mesh(backSupportGeo, slateMetalMat);
    backPost.position.set(lx, 0.85, -0.34);
    backPost.rotation.x = -0.18;
    backPost.castShadow = true;
    bench.add(backPost);
  }

  // 3 warm cedar seat planks
  for (const pz of [-0.21, 0.0, 0.21]) {
    const plank = new THREE.Mesh(seatPlankGeo, cedarWoodMat);
    plank.position.set(0, 0.585, pz);
    plank.castShadow = true;
    plank.receiveShadow = true;
    bench.add(plank);
  }

  // 2 warm cedar backrest planks
  for (const [py, pz] of [
    [0.84, -0.31],
    [1.07, -0.355],
  ] as const) {
    const plank = new THREE.Mesh(backPlankGeo, cedarWoodMat);
    plank.position.set(0, py, pz);
    plank.rotation.x = -0.18;
    plank.castShadow = true;
    plank.receiveShadow = true;
    bench.add(plank);
  }

  // Sculpted snow pillows resting naturally on the seat & backrest top
  const seatPillowA = new THREE.Mesh(snowTuftGeo, propSnowMat);
  seatPillowA.scale.set(0.56, 0.13, 0.28);
  seatPillowA.position.set(0.36, 0.66, -0.02);
  seatPillowA.castShadow = true;
  seatPillowA.receiveShadow = true;
  bench.add(seatPillowA);

  const seatPillowB = new THREE.Mesh(snowTuftGeo, propSnowMat);
  seatPillowB.scale.set(0.34, 0.1, 0.24);
  seatPillowB.position.set(-0.52, 0.645, -0.06);
  seatPillowB.castShadow = true;
  seatPillowB.receiveShadow = true;
  bench.add(seatPillowB);

  const backSnowCap = new THREE.Mesh(snowTuftGeo, propSnowMat);
  backSnowCap.scale.set(0.95, 0.095, 0.12);
  backSnowCap.position.set(0.08, 1.18, -0.37);
  backSnowCap.castShadow = true;
  backSnowCap.receiveShadow = true;
  bench.add(backSnowCap);

  group.add(bench);

  // ---------------------------------------------------------------------------
  // 4. Delicate Winter Courtyard Streetlamp (beside bench, clean sky headroom)
  // ---------------------------------------------------------------------------
  const lampGroup = new THREE.Group();
  lampGroup.name = 'courtyard-streetlamp';
  const lampX = 3.65;
  const lampZ = -3.65;
  const lampGroundY = getHeight(lampX, lampZ);
  lampGroup.position.set(lampX, lampGroundY - 0.06, lampZ);

  // Base snow drift around pedestal
  const lampSnowBase = new THREE.Mesh(snowTuftGeo, propSnowMat);
  lampSnowBase.scale.set(0.46, 0.14, 0.44);
  lampSnowBase.position.set(0, 0.08, 0);
  lampSnowBase.receiveShadow = true;
  lampGroup.add(lampSnowBase);

  // Decorative cast-iron pedestal + tapered pole
  const lampBaseGeo = trackGeo(new THREE.CylinderGeometry(0.135, 0.21, 0.4, 10));
  const lampBase = new THREE.Mesh(lampBaseGeo, slateMetalMat);
  lampBase.position.y = 0.22;
  lampBase.castShadow = true;
  lampBase.receiveShadow = true;
  lampGroup.add(lampBase);

  const lampCollarGeo = trackGeo(new THREE.CylinderGeometry(0.1, 0.14, 0.11, 10));
  const lampCollar = new THREE.Mesh(lampCollarGeo, slateMetalMat);
  lampCollar.position.y = 0.45;
  lampCollar.castShadow = true;
  lampGroup.add(lampCollar);

  const lampPoleGeo = trackGeo(new THREE.CylinderGeometry(0.052, 0.078, 1.94, 10));
  const lampPole = new THREE.Mesh(lampPoleGeo, slateMetalMat);
  lampPole.position.y = 1.46;
  lampPole.castShadow = true;
  lampPole.receiveShadow = true;
  lampGroup.add(lampPole);

  // Lantern cradle plate
  const cradleGeo = trackGeo(new THREE.CylinderGeometry(0.24, 0.1, 0.11, 6));
  const cradle = new THREE.Mesh(cradleGeo, slateMetalMat);
  cradle.position.y = 2.46;
  cradle.castShadow = true;
  lampGroup.add(cradle);

  // Frosted glowing lantern core
  const lampGlowMaterial = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0xfff5e0,
      emissive: new THREE.Color(0xffba68),
      emissiveIntensity: 0.14,
      roughness: 0.24,
      metalness: 0.0,
    }),
  );
  const lanternGlassGeo = trackGeo(new THREE.CylinderGeometry(0.22, 0.17, 0.42, 6));
  const lanternGlass = new THREE.Mesh(lanternGlassGeo, lampGlowMaterial);
  lanternGlass.position.y = 2.71;
  lampGroup.add(lanternGlass);

  // 6 slender dark metal corner ribs around lantern housing
  const ribGeo = trackGeo(new THREE.CylinderGeometry(0.014, 0.014, 0.45, 6));
  for (let i = 0; i < 6; i++) {
    const theta = (i / 6) * Math.PI * 2;
    const rib = new THREE.Mesh(ribGeo, slateMetalMat);
    rib.position.set(Math.cos(theta) * 0.215, 2.71, Math.sin(theta) * 0.215);
    lampGroup.add(rib);
  }

  // Lantern sloped roof + finial + cozy snow cap
  const roofGeo = trackGeo(new THREE.ConeGeometry(0.34, 0.23, 6));
  const roof = new THREE.Mesh(roofGeo, slateMetalMat);
  roof.position.y = 3.02;
  roof.castShadow = true;
  lampGroup.add(roof);

  const finialGeo = trackGeo(new THREE.SphereGeometry(0.05, 10, 8));
  const finial = new THREE.Mesh(finialGeo, slateMetalMat);
  finial.position.y = 3.17;
  lampGroup.add(finial);

  const roofSnow = new THREE.Mesh(snowCapGeo, propSnowMat);
  roofSnow.scale.set(0.32, 0.14, 0.32);
  roofSnow.position.y = 3.04;
  roofSnow.castShadow = true;
  roofSnow.receiveShadow = true;
  lampGroup.add(roofSnow);

  // Warm amber courtyard PointLight (illuminates bench, snow & nearby white cats at night)
  const lampLight = new THREE.PointLight(0xffb860, 0.08, 22, 1.32);
  lampLight.position.set(0, 2.72, 0);
  lampLight.castShadow = false;
  lampGroup.add(lampLight);

  // Soft radial halo sprite around lantern
  const haloTex = createGlowHaloTexture(THREE);
  if (haloTex) textures.push(haloTex);
  const haloMaterial = trackMat(
    new THREE.SpriteMaterial({
      ...(haloTex ? { map: haloTex } : {}),
      color: 0xffc87a,
      transparent: true,
      opacity: 0.03,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    }),
  );
  const lampHalo = new THREE.Sprite(haloMaterial);
  lampHalo.position.set(0, 2.72, 0);
  lampHalo.scale.set(1.6, 1.6, 1);
  lampGroup.add(lampHalo);

  // Terrain-conforming warm golden snow glow pool beneath the streetlamp & bench at night
  const poolTex = createGroundPoolTexture(THREE);
  if (poolTex) textures.push(poolTex);
  const poolGeo = trackGeo(new THREE.PlaneGeometry(11.4, 11.4, 20, 20));
  poolGeo.rotateX(-Math.PI / 2);
  const poolPos = poolGeo.attributes.position as ThreeNS.BufferAttribute;
  for (let i = 0; i < poolPos.count; i++) {
    const lx = poolPos.getX(i);
    const lz = poolPos.getZ(i);
    // Offset slightly toward the bench & front clearing so the warm light pool embraces both
    const wx = lampX + lx + 0.55;
    const wz = lampZ + lz + 0.75;
    const targetWorldY = getHeight(wx, wz) + 0.028;
    poolPos.setXYZ(i, lx + 0.55, targetWorldY - (lampGroundY - 0.06), lz + 0.75);
  }
  poolPos.needsUpdate = true;
  poolGeo.computeBoundingSphere();

  const poolMaterial = trackMat(
    new THREE.MeshBasicMaterial({
      ...(poolTex ? { map: poolTex } : {}),
      color: 0xffba64,
      transparent: true,
      opacity: 0,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      polygonOffset: true,
      polygonOffsetFactor: -1,
    }),
  );
  const lampGroundPool = new THREE.Mesh(poolGeo, poolMaterial);
  lampGroundPool.renderOrder = 1;
  lampGroup.add(lampGroundPool);

  group.add(lampGroup);

  const updateTheme = (darkMix: number, time: number) => {
    const t = clamp01(darkMix);

    // Smoothly shift prop snow, pines, and stones into serene legible moonlit palette
    propSnowMat.color.copy(snowMatDay).lerp(snowMatNight, t * 0.78);
    stoneMat.color.copy(stoneDay).lerp(stoneNight, t * 0.72);
    for (let i = 0; i < pineMaterials.length; i++) {
      pineMaterials[i].color.copy(pineTiersDay[i]).lerp(pineTiersNight[i], t * 0.74);
    }

    // Gentle cozy organic breathing flicker when streetlamp glows at night
    const lampCurve = t * t * (3 - 2 * t);
    const breath = 1 + Math.sin(time * 2.4) * 0.032 + Math.sin(time * 5.7 + 0.8) * 0.014;

    lampLight.intensity = 0.08 + lampCurve * 28.5 * breath;
    lampGlowMaterial.emissiveIntensity = 0.12 + lampCurve * 2.65 * breath;
    haloMaterial.opacity = 0.02 + lampCurve * 0.84 * breath;
    const haloScale = 1.5 + lampCurve * 2.9 * (0.98 + 0.02 * breath);
    lampHalo.scale.set(haloScale, haloScale, 1);

    poolMaterial.opacity = lampCurve * 0.52 * breath;
    lampGroundPool.visible = lampCurve > 0.005;
  };

  const dispose = () => {
    for (const geo of geometries) geo.dispose();
    for (const mat of materials) mat.dispose();
    for (const tex of textures) tex.dispose();
  };

  return {
    group,
    lampLight,
    lampGlowMaterial,
    lampHalo,
    updateTheme,
    dispose,
  };
}
