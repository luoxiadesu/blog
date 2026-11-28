import type * as ThreeNS from 'three';
import type { CatAgentState, CatTrait } from './cat-ai.ts';
import type { Vec3 } from './terrain.ts';

export interface CatMeshHandle {
  root: ThreeNS.Group;
  update: (
    agent: CatAgentState,
    getHeight: (x: number, z: number) => number,
    getNormal: (x: number, z: number) => Vec3,
    darkMix: number,
    time: number,
  ) => void;
  dispose: () => void;
}

function clamp01(value: number): number {
  if (value <= 0) return 0;
  if (value >= 1) return 1;
  return value;
}

function hexToRgbString(hex: number): string {
  const r = (hex >> 16) & 255;
  const g = (hex >> 8) & 255;
  const b = hex & 255;
  return `rgb(${r}, ${g}, ${b})`;
}

function brightenHex(hex: number, amount: number): string {
  const r = Math.min(255, Math.round(((hex >> 16) & 255) + (255 - ((hex >> 16) & 255)) * amount));
  const g = Math.min(255, Math.round(((hex >> 8) & 255) + (255 - ((hex >> 8) & 255)) * amount));
  const b = Math.min(255, Math.round((hex & 255) + (255 - (hex & 255)) * amount));
  return `rgb(${r}, ${g}, ${b})`;
}

function darkenHex(hex: number, factor: number): string {
  const r = Math.max(0, Math.round(((hex >> 16) & 255) * factor));
  const g = Math.max(0, Math.round(((hex >> 8) & 255) * factor));
  const b = Math.max(0, Math.round((hex & 255) * factor));
  return `rgb(${r}, ${g}, ${b})`;
}

function createContactShadowTexture(THREE: typeof ThreeNS): ThreeNS.Texture | null {
  if (typeof document === 'undefined') return null;
  const size = 96;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;

  const half = size / 2;
  const grad = ctx.createRadialGradient(half, half, 4, half, half, half);
  grad.addColorStop(0.0, 'rgba(68, 122, 176, 0.54)');
  grad.addColorStop(0.55, 'rgba(98, 152, 202, 0.22)');
  grad.addColorStop(1.0, 'rgba(120, 172, 220, 0.0)');

  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

/**
 * Generates a crisp 512x512 flush anime/ceramic face texture mapped directly onto
 * the curved front patch of the cat's chubby "包子脸" head.
 * Zero protruding frog-eyes: glossy dark-rimmed oval eyes with rich colored iris rings,
 * double white catchlights, soft pastel-pink oval cheek blushes, delicate ω smile & tiny whiskers.
 */
function createCatFaceTexture(
  THREE: typeof ThreeNS,
  trait: CatTrait,
  sleeping: boolean,
): ThreeNS.Texture | null {
  if (typeof document === 'undefined') return null;
  const w = 512;
  const h = 512;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;

  ctx.clearRect(0, 0, w, h);

  // Soft pastel-pink oval cheek blushes nestled beneath outer eye corners
  const drawBlush = (cx: number, cy: number) => {
    ctx.save();
    ctx.translate(cx, cy);
    ctx.scale(48, 28);
    const g = ctx.createRadialGradient(0, 0, 0.1, 0, 0, 1);
    g.addColorStop(0.0, `rgba(255, 146, 178, ${trait.blushIntensity})`);
    g.addColorStop(0.55, `rgba(255, 166, 194, ${trait.blushIntensity * 0.45})`);
    g.addColorStop(1.0, 'rgba(255, 176, 200, 0)');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(0, 0, 1, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  };

  drawBlush(102, 286);
  drawBlush(410, 286);

  // Eye coordinates:
  // On our +Z front patch, canvas left (x = 148) maps to -X (cat's RIGHT eye),
  // and canvas right (x = 364) maps to +X (cat's LEFT eye). Wide-set kawaii spacing!
  const rightEyeX = 148;
  const leftEyeX = 364;
  const eyeY = 238;

  if (sleeping) {
    // Adorable happy sleeping closed-eye arcs (ᴗ / gently curved warm dark-cocoa lashes)
    const drawSleepArc = (cx: number, flip: number) => {
      ctx.save();
      ctx.strokeStyle = '#392f36';
      ctx.lineWidth = 13;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(cx - 38, eyeY - 2);
      ctx.quadraticCurveTo(cx, eyeY + 26, cx + 38, eyeY - 2);
      ctx.stroke();

      // Tiny cute corner lash flick
      ctx.lineWidth = 9;
      ctx.beginPath();
      ctx.moveTo(cx + flip * 34, eyeY);
      ctx.quadraticCurveTo(cx + flip * 47, eyeY - 6, cx + flip * 51, eyeY - 13);
      ctx.stroke();
      ctx.restore();
    };
    drawSleepArc(rightEyeX, -1);
    drawSleepArc(leftEyeX, 1);
  } else {
    // Glossy ceramic / Neko-Atsume / Chiikawa oval eyes with rich colored iris & double catchlights
    const drawGlossyEye = (cx: number, irisHex: number, isKitten: boolean) => {
      const rx = isKitten ? 42 : 38;
      const ry = isKitten ? 47 : 43;

      ctx.save();
      ctx.translate(cx, eyeY);

      // Soft warm outer rim shadow for depth
      ctx.fillStyle = '#24222c';
      ctx.beginPath();
      ctx.ellipse(0, 0, rx + 4, ry + 4, 0, 0, Math.PI * 2);
      ctx.fill();

      // Rich luminous iris gradient (darker upper shadow -> radiant lower crescent)
      const irisGrad = ctx.createLinearGradient(0, -ry, 0, ry);
      irisGrad.addColorStop(0.0, darkenHex(irisHex, 0.52));
      irisGrad.addColorStop(0.45, hexToRgbString(irisHex));
      irisGrad.addColorStop(0.84, brightenHex(irisHex, 0.56));
      irisGrad.addColorStop(1.0, brightenHex(irisHex, 0.72));
      ctx.fillStyle = irisGrad;
      ctx.beginPath();
      ctx.ellipse(0, 1, rx - 2, ry - 3, 0, 0, Math.PI * 2);
      ctx.fill();

      // Glossy deep dark pupil center
      ctx.fillStyle = '#1b1b26';
      ctx.beginPath();
      ctx.ellipse(0, -2, rx * 0.56, ry * 0.6, 0, 0, Math.PI * 2);
      ctx.fill();

      // Subtle luminous lower iris bounce crescent
      ctx.fillStyle = brightenHex(irisHex, 0.68);
      ctx.globalAlpha = 0.55;
      ctx.beginPath();
      ctx.ellipse(0, ry * 0.52, rx * 0.48, ry * 0.18, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.globalAlpha = 1;

      // Crisp thick dark upper eyelash line curving slightly outward
      ctx.strokeStyle = '#1e1d27';
      ctx.lineWidth = 10;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.ellipse(0, -1, rx + 3, ry + 2, 0, Math.PI * 1.08, Math.PI * 1.92);
      ctx.stroke();

      // Double crisp white catchlights (1 large upper-left oval sparkle + 1 tiny lower-right glint)
      ctx.fillStyle = '#ffffff';
      ctx.beginPath();
      ctx.ellipse(-rx * 0.34, -ry * 0.34, rx * 0.28, ry * 0.24, -0.35, 0, Math.PI * 2);
      ctx.fill();

      ctx.beginPath();
      ctx.arc(rx * 0.32, ry * 0.3, rx * 0.13, 0, Math.PI * 2);
      ctx.fill();

      ctx.restore();
    };

    const isKitten = trait.variant === 'kitten';
    drawGlossyEye(rightEyeX, trait.rightEyeColorHex, isKitten);
    drawGlossyEye(leftEyeX, trait.leftEyeColorHex, isKitten);
  }

  // Delicate curved dark-cocoa ω smile nestled tightly right below the 3D pastel-pink nose
  ctx.save();
  ctx.strokeStyle = '#4a3a3e';
  ctx.lineWidth = 9;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.beginPath();
  ctx.moveTo(214, 294);
  ctx.quadraticCurveTo(235, 316, 256, 286);
  ctx.quadraticCurveTo(277, 316, 298, 294);
  ctx.stroke();
  ctx.restore();

  // Ultra-delicate minimal whisker strokes on outer cheeks (clean ceramic/plush style)
  ctx.save();
  ctx.strokeStyle = 'rgba(116, 108, 120, 0.48)';
  ctx.lineWidth = 5;
  ctx.lineCap = 'round';
  for (const side of [-1, 1]) {
    const baseX = 256 + side * 168;
    ctx.beginPath();
    ctx.moveTo(baseX, 266);
    ctx.lineTo(baseX + side * 46, 258);
    ctx.moveTo(baseX + side * 2, 290);
    ctx.lineTo(baseX + side * 44, 298);
    ctx.stroke();
  }
  ctx.restore();

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  tex.needsUpdate = true;
  return tex;
}

/**
 * Shapes a unit sphere into a soft, chubby "包子脸" (dumpling-cheek) cat head:
 * wider than tall with subtly fuller lower cheeks and gently tapered forehead.
 */
function applyChubbyHeadShape(
  pos: ThreeNS.BufferAttribute,
  rx: number,
  ry: number,
  rz: number,
  inflate = 1.0,
) {
  for (let i = 0; i < pos.count; i++) {
    const ux = pos.getX(i);
    const uy = pos.getY(i);
    const uz = pos.getZ(i);

    // Fuller lower mochi cheeks (y < 0), gently tapered cozy crown (y > 0.35)
    const cheekFullness = 1 + Math.max(0, -uy) * 0.14 - Math.max(0, uy - 0.35) * 0.08;
    const frontSoft = uz > 0 ? 1 + Math.max(0, -uy) * 0.06 : 1;

    pos.setXYZ(
      i,
      ux * rx * cheekFullness * inflate,
      uy * ry * inflate,
      uz * rz * frontSoft * inflate,
    );
  }
}

/**
 * Builds a softly rounded plush triangular cat ear (NOT a stiff sharp needle cone!).
 */
function createRoundedEarGeometry(
  THREE: typeof ThreeNS,
  width: number,
  height: number,
  depth: number,
): ThreeNS.BufferGeometry {
  const geo = new THREE.SphereGeometry(1, 16, 14);
  const pos = geo.attributes.position as ThreeNS.BufferAttribute;
  for (let i = 0; i < pos.count; i++) {
    const ux = pos.getX(i);
    const uy = pos.getY(i);
    const uz = pos.getZ(i);

    // Map y in [-1, 1] -> t in [0, 1] from ear base to softly rounded tip
    const t = (uy + 1) * 0.5;
    // Soft triangular taper with gently rounded plush apex
    const taper = Math.pow(Math.max(0.05, 1 - t * 0.78), 0.72);
    // Subtle forward cup hollow on +Z face
    const cup = uz > 0 ? 0.85 : 1.08;

    pos.setXYZ(i, ux * width * taper, t * height, uz * depth * taper * cup);
  }
  geo.computeVertexNormals();
  return geo;
}

/**
 * Builds a single adorable, stylized ceramic/plush snow-white cat with bespoke personality:
 * - Cat 0 ('scarf'): Sky-blue knitted neck scarf + swaying scarf tail
 * - Cat 1 ('fold'): Chubby Scottish Fold drooping ears + warm cream ear/tail tips
 * - Cat 2 ('kitten'): Extra-cute big-head kitten + apricot collar + golden bell + fluffy plume tail
 * - Cat 3 ('oddeye'): Graceful odd-eyed cat (left sky-blue, right golden-amber) + neat sitting pose
 * - Cat 4 ('bobtail'): Plump rosy-cheek snowball + head fluff tuft (呆毛) + wiggling pom-pom bobtail
 */
export function createCatMesh(THREE: typeof ThreeNS, trait: CatTrait): CatMeshHandle {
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

  // ---------------------------------------------------------------------------
  // Luminous Warm Creamy-White Porcelain/Plush Fur Material
  // ---------------------------------------------------------------------------
  const furDayColor = new THREE.Color(trait.furTintHex);
  const furNightColor = new THREE.Color(0xeef5ff);
  const furUniforms = {
    uDarkMix: { value: 0 },
    uRimDay: { value: new THREE.Color(0xfff6e4) },
    uRimNight: { value: new THREE.Color(0xc8e3ff) },
    uContourDay: { value: new THREE.Color(0x78b2e2) },
    uContourNight: { value: new THREE.Color(0x28436e) },
  };

  const createFurMaterial = (baseHex: number, keySuffix: string) => {
    const baseDay = new THREE.Color(baseHex);
    const mat = trackMat(
      new THREE.MeshStandardMaterial({
        color: baseDay.clone(),
        roughness: 0.84,
        metalness: 0.0,
      }),
    );
    mat.customProgramCacheKey = () => `snow-cat-fur-v2-${keySuffix}`;
    mat.onBeforeCompile = (shader) => {
      shader.uniforms.uDarkMix = furUniforms.uDarkMix;
      shader.uniforms.uRimDay = furUniforms.uRimDay;
      shader.uniforms.uRimNight = furUniforms.uRimNight;
      shader.uniforms.uContourDay = furUniforms.uContourDay;
      shader.uniforms.uContourNight = furUniforms.uContourNight;

      shader.fragmentShader = shader.fragmentShader
        .replace(
          '#include <common>',
          `#include <common>
uniform float uDarkMix;
uniform vec3 uRimDay;
uniform vec3 uRimNight;
uniform vec3 uContourDay;
uniform vec3 uContourNight;`,
        )
        .replace(
          '#include <opaque_fragment>',
          `vec3 catN = normalize(normal);
vec3 catV = normalize(vViewPosition);
float ndotv = clamp(dot(catN, catV), 0.0, 1.0);
float edge = 1.0 - ndotv;

// Delicate inner sky-blue porcelain edge gives crisp cute definition on bright sunlit snow
float contourBand = smoothstep(0.30, 0.72, edge) * (1.0 - smoothstep(0.76, 0.98, edge));
vec3 contourCol = mix(uContourDay, uContourNight, uDarkMix);
outgoingLight = mix(outgoingLight, outgoingLight * contourCol * 1.02, contourBand * mix(0.27, 0.24, uDarkMix));

// Warm luminous Fresnel rim & gentle hemisphere bounce keep white fur clean in day & moonlit white at night
float rim = pow(edge, 2.25);
vec3 rimCol = mix(uRimDay, uRimNight, uDarkMix);
outgoingLight += rimCol * rim * mix(0.2, 0.46, uDarkMix);
outgoingLight += vec3(0.06, 0.056, 0.048) * (1.0 - uDarkMix) * (0.5 + 0.5 * catN.y);
outgoingLight += vec3(0.11, 0.145, 0.21) * uDarkMix * (0.55 + 0.45 * catN.y);

#include <opaque_fragment>`,
        );
    };
    return { mat, baseDay };
  };

  const { mat: furMat } = createFurMaterial(trait.furTintHex, 'main');
  // Ultra-subtle warm cream tip accent for Scottish Fold (Cat 1) ears & tail tip
  const creamTipPack = trait.variant === 'fold' ? createFurMaterial(0xf5e2c8, 'cream') : null;
  const tipFurMat = creamTipPack ? creamTipPack.mat : furMat;

  const earPinkMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: trait.earPinkHex,
      emissive: new THREE.Color(trait.earPinkHex),
      emissiveIntensity: 0.12,
      roughness: 0.82,
      metalness: 0.0,
    }),
  );

  const noseMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0xf497b3,
      emissive: new THREE.Color(0xf497b3),
      emissiveIntensity: 0.08,
      roughness: 0.48,
      metalness: 0.0,
    }),
  );

  // Variant-specific proportions (kitten big head, fold chubby, oddeye sleeker, bobtail round!)
  const isKitten = trait.variant === 'kitten';
  const isFold = trait.variant === 'fold';
  const isOddEye = trait.variant === 'oddeye';
  const isBobtail = trait.variant === 'bobtail';
  const isScarf = trait.variant === 'scarf';

  const bodyWidthMul = isFold ? 1.09 : isBobtail ? 1.11 : isOddEye ? 0.92 : isKitten ? 0.92 : 1.0;
  const bodyLenMul = isBobtail ? 0.92 : isKitten ? 0.88 : isOddEye ? 1.06 : 1.0;
  const headScaleMul = isKitten ? 1.16 : isFold ? 1.06 : isOddEye ? 0.98 : isBobtail ? 1.04 : 1.02;

  // ---------------------------------------------------------------------------
  // Scene Graph Hierarchy (facing +Z, paws resting at local y = 0)
  // ---------------------------------------------------------------------------
  const root = new THREE.Group();
  root.name = `snow-cat-${trait.id}`;

  const scaleGroup = new THREE.Group();
  scaleGroup.scale.setScalar(trait.scale * 1.15);
  root.add(scaleGroup);

  // Soft ambient-occlusion belly contact shadow
  const contactTex = createContactShadowTexture(THREE);
  if (contactTex) textures.push(contactTex);
  const contactShadowMat = trackMat(
    new THREE.MeshBasicMaterial({
      ...(contactTex ? { map: contactTex } : {}),
      color: 0x7ab4e2,
      transparent: true,
      opacity: 0.42,
      depthWrite: false,
    }),
  );
  const contactGeo = trackGeo(new THREE.CircleGeometry(0.46, 20));
  contactGeo.rotateX(-Math.PI / 2);
  const contactShadow = new THREE.Mesh(contactGeo, contactShadowMat);
  contactShadow.position.set(0, 0.018, -0.02);
  contactShadow.scale.set(0.96 * bodyWidthMul, 1, 1.2 * bodyLenMul);
  scaleGroup.add(contactShadow);

  // Body pivot (breathes, leans when scampering, pitches cleanly up for sitting, tucks for loafing)
  const bodyPivot = new THREE.Group();
  bodyPivot.position.set(0, 0.32, 0);
  scaleGroup.add(bodyPivot);

  const sphereHiGeo = trackGeo(new THREE.SphereGeometry(1, 24, 18));
  const sphereMidGeo = trackGeo(new THREE.SphereGeometry(1, 16, 12));

  // Cohesive plush pear-shaped torso
  const torso = new THREE.Mesh(sphereHiGeo, furMat);
  torso.scale.set(0.305 * bodyWidthMul, 0.27, 0.4 * bodyLenMul);
  torso.position.set(0, 0, -0.02);
  torso.castShadow = true;
  torso.receiveShadow = true;
  bodyPivot.add(torso);

  // Soft sloping chest fluff smoothly bridging torso into head
  const chest = new THREE.Mesh(sphereMidGeo, furMat);
  chest.scale.set(0.245 * bodyWidthMul, 0.23, 0.22);
  chest.position.set(0, 0.035, 0.205 * bodyLenMul);
  chest.castShadow = true;
  chest.receiveShadow = true;
  bodyPivot.add(chest);

  // Plump rounded hindquarters for cozy pear/plush silhouette
  const haunch = new THREE.Mesh(sphereMidGeo, furMat);
  haunch.scale.set(0.31 * bodyWidthMul, 0.265, 0.285 * bodyLenMul);
  haunch.position.set(0, -0.015, -0.2 * bodyLenMul);
  haunch.castShadow = true;
  haunch.receiveShadow = true;
  bodyPivot.add(haunch);

  // ---------------------------------------------------------------------------
  // Bespoke Neck Accessories (Cat 0 Sky Scarf, Cat 2 Coral Collar + Golden Bell)
  // ---------------------------------------------------------------------------
  let scarfTailPivot: ThreeNS.Group | null = null;
  let bellPivot: ThreeNS.Group | null = null;

  if (isScarf) {
    const scarfBlueMat = trackMat(
      new THREE.MeshStandardMaterial({
        color: 0x4db5f0,
        roughness: 0.86,
        metalness: 0.0,
      }),
    );
    const scarfStripeMat = trackMat(
      new THREE.MeshStandardMaterial({
        color: 0x9ce0ff,
        roughness: 0.86,
        metalness: 0.0,
      }),
    );

    const scarfGroup = new THREE.Group();
    scarfGroup.position.set(0, 0.085, 0.22 * bodyLenMul);
    scarfGroup.rotation.x = 0.56;

    // Plush wrapped sky-blue knitted scarf loop nestled cleanly in the neck crease
    const wrapGeo = trackGeo(new THREE.TorusGeometry(0.215, 0.066, 12, 24));
    wrapGeo.rotateX(Math.PI / 2);
    const wrapMain = new THREE.Mesh(wrapGeo, scarfBlueMat);
    wrapMain.castShadow = true;
    wrapMain.receiveShadow = true;
    scarfGroup.add(wrapMain);

    // Subtle soft sky-ice knitted highlight accent band
    const wrapAccentGeo = trackGeo(new THREE.TorusGeometry(0.23, 0.022, 8, 24));
    wrapAccentGeo.rotateX(Math.PI / 2);
    const wrapAccent = new THREE.Mesh(wrapAccentGeo, scarfStripeMat);
    wrapAccent.position.y = -0.02;
    scarfGroup.add(wrapAccent);

    // Cozy knot on side-front + dangling scarf tail trailing gracefully outside the shoulder!
    const knotMesh = new THREE.Mesh(sphereMidGeo, scarfBlueMat);
    knotMesh.scale.set(0.078, 0.068, 0.076);
    knotMesh.position.set(0.21, -0.015, 0.075);
    knotMesh.castShadow = true;
    scarfGroup.add(knotMesh);

    scarfTailPivot = new THREE.Group();
    scarfTailPivot.position.set(0.235, 0.0, 0.04);
    scarfTailPivot.rotation.set(-0.46, -0.22, 0.14);

    const tailPlankGeo = trackGeo(new THREE.CapsuleGeometry(0.048, 0.24, 6, 10));
    const scarfTail = new THREE.Mesh(tailPlankGeo, scarfBlueMat);
    scarfTail.scale.set(1.18, 1.0, 0.5);
    scarfTail.position.set(0.075, -0.025, -0.15);
    scarfTail.rotation.x = Math.PI * 0.44;
    scarfTail.castShadow = true;
    scarfTailPivot.add(scarfTail);

    // Cute pale-ice stripe & tiny snow-white fringe near scarf tail end
    const tailStripeGeo = trackGeo(new THREE.BoxGeometry(0.102, 0.036, 0.048));
    const tailStripe = new THREE.Mesh(tailStripeGeo, scarfStripeMat);
    tailStripe.position.set(0.095, -0.048, -0.245);
    tailStripe.rotation.x = 0.22;
    scarfTailPivot.add(tailStripe);

    const tailFringe = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.098, 0.03, 0.05)), furMat);
    tailFringe.position.set(0.102, -0.056, -0.292);
    tailFringe.rotation.x = 0.22;
    scarfTailPivot.add(tailFringe);

    scarfGroup.add(scarfTailPivot);
    bodyPivot.add(scarfGroup);
  }

  if (isKitten) {
    // Soft apricot-coral collar + gleaming tiny golden bell dangling cleanly under chin
    const collarMat = trackMat(
      new THREE.MeshStandardMaterial({
        color: 0xf48d72,
        roughness: 0.62,
        metalness: 0.05,
      }),
    );
    const goldBellMat = trackMat(
      new THREE.MeshStandardMaterial({
        color: 0xf8cc46,
        emissive: new THREE.Color(0xd99b1e),
        emissiveIntensity: 0.22,
        roughness: 0.2,
        metalness: 0.72,
      }),
    );
    const bellSlitMat = trackMat(
      new THREE.MeshStandardMaterial({
        color: 0x5c3e10,
        roughness: 0.8,
      }),
    );

    const collarGroup = new THREE.Group();
    collarGroup.position.set(0, 0.08, 0.2 * bodyLenMul);
    collarGroup.rotation.x = 0.56;

    const collarGeo = trackGeo(new THREE.TorusGeometry(0.205, 0.028, 10, 24));
    collarGeo.rotateX(Math.PI / 2);
    const collarMesh = new THREE.Mesh(collarGeo, collarMat);
    collarMesh.castShadow = true;
    collarGroup.add(collarMesh);

    bellPivot = new THREE.Group();
    bellPivot.position.set(0, -0.03, 0.225);

    const bellSphere = new THREE.Mesh(sphereMidGeo, goldBellMat);
    bellSphere.scale.setScalar(0.058);
    bellSphere.castShadow = true;
    bellPivot.add(bellSphere);

    const bellRing = new THREE.Mesh(
      trackGeo(new THREE.TorusGeometry(0.056, 0.009, 6, 14)),
      goldBellMat,
    );
    bellRing.rotation.x = Math.PI / 2;
    bellPivot.add(bellRing);

    const bellDot = new THREE.Mesh(sphereMidGeo, bellSlitMat);
    bellDot.scale.set(0.016, 0.016, 0.014);
    bellDot.position.set(0, -0.024, 0.052);
    bellPivot.add(bellDot);

    collarGroup.add(bellPivot);
    bodyPivot.add(collarGroup);
  }

  // ---------------------------------------------------------------------------
  // Chubby "包子脸" Head, Flush Curved Ceramic Face, Soft Ears & Tiny Pink Nose
  // ---------------------------------------------------------------------------
  const headPivot = new THREE.Group();
  const baseHeadY = 0.225;
  const baseHeadZ = 0.255 * bodyLenMul;
  headPivot.position.set(0, baseHeadY, baseHeadZ);
  headPivot.scale.setScalar(headScaleMul);
  bodyPivot.add(headPivot);

  const headRx = 0.305;
  const headRy = 0.25;
  const headRz = 0.258;

  const headGeo = trackGeo(new THREE.SphereGeometry(1, 28, 22));
  applyChubbyHeadShape(
    headGeo.attributes.position as ThreeNS.BufferAttribute,
    headRx,
    headRy,
    headRz,
    1.0,
  );
  headGeo.computeVertexNormals();

  const headMesh = new THREE.Mesh(headGeo, furMat);
  headMesh.castShadow = true;
  headMesh.receiveShadow = true;
  headPivot.add(headMesh);

  // Subtle 3D soft muzzle cheek cushions integrated smoothly beneath nose
  for (const side of [-1, 1]) {
    const muzzlePuff = new THREE.Mesh(sphereMidGeo, furMat);
    muzzlePuff.scale.set(0.056, 0.042, 0.036);
    muzzlePuff.position.set(side * 0.042, -0.055, headRz * 0.91);
    headPivot.add(muzzlePuff);
  }

  // Tiny plump 3D pastel-pink rounded nose
  const nose = new THREE.Mesh(sphereMidGeo, noseMat);
  nose.scale.set(0.025, 0.018, 0.018);
  nose.position.set(0, -0.018, headRz * 1.015);
  headPivot.add(nose);

  // Flush curved face patches hugging the exact shaped head contour (zero bulging!)
  const facePatchGeo = trackGeo(
    new THREE.SphereGeometry(1, 26, 20, Math.PI * 0.5 - 0.82, 1.64, Math.PI * 0.5 - 0.58, 1.24),
  );
  applyChubbyHeadShape(
    facePatchGeo.attributes.position as ThreeNS.BufferAttribute,
    headRx,
    headRy,
    headRz,
    1.014,
  );
  facePatchGeo.computeVertexNormals();

  const awakeTex = createCatFaceTexture(THREE, trait, false);
  const sleepTex = createCatFaceTexture(THREE, trait, true);
  if (awakeTex) textures.push(awakeTex);
  if (sleepTex) textures.push(sleepTex);

  const awakeFaceMat = trackMat(
    new THREE.MeshStandardMaterial({
      ...(awakeTex ? { map: awakeTex, emissiveMap: awakeTex } : {}),
      color: 0xffffff,
      emissive: new THREE.Color(0xffffff),
      emissiveIntensity: 0.22,
      roughness: 0.26,
      metalness: 0.0,
      transparent: true,
      opacity: 1,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -2,
    }),
  );

  const sleepFaceMat = trackMat(
    new THREE.MeshStandardMaterial({
      ...(sleepTex ? { map: sleepTex, emissiveMap: sleepTex } : {}),
      color: 0xffffff,
      emissive: new THREE.Color(0xffffff),
      emissiveIntensity: 0.16,
      roughness: 0.45,
      metalness: 0.0,
      transparent: true,
      opacity: 0,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -3,
    }),
  );

  const awakeFaceMesh = new THREE.Mesh(facePatchGeo, awakeFaceMat);
  const sleepFaceMesh = new THREE.Mesh(facePatchGeo, sleepFaceMat);
  headPivot.add(awakeFaceMesh, sleepFaceMesh);

  // ---------------------------------------------------------------------------
  // Soft Plush Ears (Scottish Fold drooping ears for Cat 1, rounded plush ears for others)
  // ---------------------------------------------------------------------------
  const ears: ThreeNS.Group[] = [];

  if (isFold) {
    // Ultra-cute Scottish Fold ears: gentle ear base + rounded drooping folded flap over temples
    const foldBaseGeo = trackGeo(createRoundedEarGeometry(THREE, 0.088, 0.115, 0.068));
    const foldFlapGeo = trackGeo(createRoundedEarGeometry(THREE, 0.092, 0.145, 0.056));

    for (const side of [-1, 1]) {
      const earPivot = new THREE.Group();
      earPivot.position.set(side * 0.195, 0.135, 0.02);
      earPivot.rotation.set(0.18, side * 0.14, -side * 0.68);

      const base = new THREE.Mesh(foldBaseGeo, furMat);
      base.castShadow = true;
      base.receiveShadow = true;
      earPivot.add(base);

      // Drooping folded ear tip curving softly forward & down with delicate cream tint
      const flap = new THREE.Mesh(foldFlapGeo, tipFurMat);
      flap.position.set(0, 0.085, 0.015);
      flap.rotation.set(1.18, 0, -side * 0.24);
      flap.castShadow = true;
      flap.receiveShadow = true;
      earPivot.add(flap);

      headPivot.add(earPivot);
      ears.push(earPivot);
    }
  } else {
    // Softly rounded plush triangular cat ears tilted naturally outward (~24°)
    const earScale = isKitten ? 1.06 : isOddEye ? 1.05 : 0.98;
    const outerEarGeo = trackGeo(
      createRoundedEarGeometry(THREE, 0.098 * earScale, 0.195 * earScale, 0.062 * earScale),
    );
    const innerEarGeo = trackGeo(
      createRoundedEarGeometry(THREE, 0.062 * earScale, 0.138 * earScale, 0.028 * earScale),
    );

    for (const side of [-1, 1]) {
      const earPivot = new THREE.Group();
      earPivot.position.set(side * 0.168, 0.148, 0.008);
      earPivot.rotation.set(0.12, side * 0.18, -side * 0.42);

      const outer = new THREE.Mesh(outerEarGeo, furMat);
      outer.castShadow = true;
      outer.receiveShadow = true;
      earPivot.add(outer);

      const inner = new THREE.Mesh(innerEarGeo, earPinkMat);
      inner.position.set(0, 0.018, 0.036 * earScale);
      earPivot.add(inner);

      headPivot.add(earPivot);
      ears.push(earPivot);
    }
  }

  // Cute curved head fluff tuft (呆毛 / ahoge) for Cat 4 Bobtail Snowball
  let ahogePivot: ThreeNS.Group | null = null;
  if (isBobtail) {
    ahogePivot = new THREE.Group();
    ahogePivot.position.set(0, headRy * 0.94, 0.04);

    const tuftGeo = trackGeo(createRoundedEarGeometry(THREE, 0.044, 0.125, 0.038));
    const tuftMain = new THREE.Mesh(tuftGeo, furMat);
    tuftMain.rotation.set(0.24, 0.15, -0.32);
    tuftMain.castShadow = true;
    ahogePivot.add(tuftMain);

    const tuftSmall = new THREE.Mesh(tuftGeo, furMat);
    tuftSmall.scale.set(0.75, 0.72, 0.8);
    tuftSmall.position.set(-0.02, -0.005, -0.01);
    tuftSmall.rotation.set(0.16, -0.2, 0.42);
    tuftSmall.castShadow = true;
    ahogePivot.add(tuftSmall);

    headPivot.add(ahogePivot);
  }

  // ---------------------------------------------------------------------------
  // 4 Soft Plush Mitten Legs (nestled organically under body, neat sitting paws)
  // ---------------------------------------------------------------------------
  const legGeo = trackGeo(new THREE.CapsuleGeometry(0.072, 0.095, 8, 12));
  const pawGeo = trackGeo(new THREE.SphereGeometry(0.082, 14, 10));

  interface LegRig {
    pivot: ThreeNS.Group;
    baseX: number;
    baseY: number;
    baseZ: number;
    isFront: boolean;
    side: -1 | 1;
    phaseOffset: number;
  }

  const legSpecs: Array<{
    x: number;
    z: number;
    isFront: boolean;
    side: -1 | 1;
    phaseOffset: number;
  }> = [
    { x: -0.145 * bodyWidthMul, z: 0.175 * bodyLenMul, isFront: true, side: -1, phaseOffset: 0 },
    {
      x: 0.145 * bodyWidthMul,
      z: 0.175 * bodyLenMul,
      isFront: true,
      side: 1,
      phaseOffset: Math.PI,
    },
    {
      x: -0.165 * bodyWidthMul,
      z: -0.205 * bodyLenMul,
      isFront: false,
      side: -1,
      phaseOffset: Math.PI,
    },
    { x: 0.165 * bodyWidthMul, z: -0.205 * bodyLenMul, isFront: false, side: 1, phaseOffset: 0 },
  ];

  const legs: LegRig[] = legSpecs.map((spec) => {
    const pivot = new THREE.Group();
    pivot.position.set(spec.x, 0.23, spec.z);

    const limb = new THREE.Mesh(legGeo, furMat);
    limb.position.y = -0.095;
    limb.castShadow = true;
    limb.receiveShadow = true;
    pivot.add(limb);

    // Cute soft white mitten paw
    const paw = new THREE.Mesh(pawGeo, furMat);
    paw.scale.set(1.04, 0.72, 1.2);
    paw.position.set(0, -0.172, 0.022);
    paw.castShadow = true;
    paw.receiveShadow = true;
    pivot.add(paw);

    scaleGroup.add(pivot);
    return {
      pivot,
      baseX: spec.x,
      baseY: 0.23,
      baseZ: spec.z,
      isFront: spec.isFront,
      side: spec.side,
      phaseOffset: spec.phaseOffset,
    };
  });

  // ---------------------------------------------------------------------------
  // Plush Tapering S-Curve Tails (plus Fluffy Kitten Plume & Bouncy Bobtail!)
  // ---------------------------------------------------------------------------
  const tailJoints: ThreeNS.Group[] = [];
  let bobtailPivot: ThreeNS.Group | null = null;

  if (isBobtail) {
    // Adorable fluffy pom-pom bobtail that wiggles happily!
    bobtailPivot = new THREE.Group();
    bobtailPivot.position.set(0, 0.04, -0.36 * bodyLenMul);

    const mainPuff = new THREE.Mesh(sphereMidGeo, furMat);
    mainPuff.scale.set(0.115, 0.11, 0.125);
    mainPuff.position.set(0, 0.02, -0.05);
    mainPuff.castShadow = true;
    mainPuff.receiveShadow = true;
    bobtailPivot.add(mainPuff);

    const sidePuffA = new THREE.Mesh(sphereMidGeo, furMat);
    sidePuffA.scale.set(0.082, 0.082, 0.086);
    sidePuffA.position.set(0.045, 0.055, -0.075);
    sidePuffA.castShadow = true;
    bobtailPivot.add(sidePuffA);

    const sidePuffB = new THREE.Mesh(sphereMidGeo, furMat);
    sidePuffB.scale.set(0.078, 0.08, 0.082);
    sidePuffB.position.set(-0.042, 0.05, -0.07);
    sidePuffB.castShadow = true;
    bobtailPivot.add(sidePuffB);

    bodyPivot.add(bobtailPivot);
  } else {
    // Thick, lush plush 5-segment tail (extra-fluffy plume for kitten, sleek long for oddeye)
    const tailRadii = isKitten
      ? [0.088, 0.112, 0.118, 0.105, 0.082]
      : isOddEye
        ? [0.074, 0.078, 0.074, 0.068, 0.056]
        : [0.082, 0.088, 0.086, 0.078, 0.065];
    const segLen = isOddEye ? 0.132 : isKitten ? 0.112 : 0.118;

    let parentJoint: ThreeNS.Object3D = bodyPivot;
    for (let s = 0; s < 5; s++) {
      const joint = new THREE.Group();
      if (s === 0) {
        joint.position.set(0, 0.03, -0.35 * bodyLenMul);
      } else {
        joint.position.set(0, segLen, 0);
      }

      const r = tailRadii[s];
      const segMat = isFold && s >= 3 ? tipFurMat : furMat;
      const segGeo = trackGeo(new THREE.CapsuleGeometry(r, segLen * 0.65, 8, 12));
      const segMesh = new THREE.Mesh(segGeo, segMat);
      segMesh.position.y = segLen * 0.48;
      segMesh.castShadow = true;
      segMesh.receiveShadow = true;
      joint.add(segMesh);

      parentJoint.add(joint);
      tailJoints.push(joint);
      parentJoint = joint;
    }
  }

  // Reusable math temporaries (zero per-frame allocations)
  const worldUp = new THREE.Vector3(0, 1, 0);
  const surfaceNormal = new THREE.Vector3(0, 1, 0);
  const blendedUp = new THREE.Vector3(0, 1, 0);
  const tiltQuat = new THREE.Quaternion();
  const yawQuat = new THREE.Quaternion();
  const currentFurColor = furDayColor.clone();
  const dayShadowCol = new THREE.Color(0x78b2e2);
  const nightShadowCol = new THREE.Color(0x0b162a);

  const update = (
    agent: CatAgentState,
    getHeight: (x: number, z: number) => number,
    getNormal: (x: number, z: number) => Vec3,
    darkMix: number,
    time: number,
  ) => {
    const t = clamp01(darkMix);
    furUniforms.uDarkMix.value = t;
    currentFurColor.copy(furDayColor).lerp(furNightColor, t * 0.45);
    furMat.color.copy(currentFurColor);
    if (creamTipPack) {
      creamTipPack.mat.color.copy(creamTipPack.baseDay).lerp(furNightColor, t * 0.35);
    }

    contactShadowMat.color.copy(dayShadowCol).lerp(nightShadowCol, t);
    contactShadowMat.opacity = 0.4 + t * 0.16;

    // 1. Place firmly on terrain height and blend softly with snow slope normal
    const groundY = getHeight(agent.x, agent.z);
    root.position.set(agent.x, groundY, agent.z);

    const n = getNormal(agent.x, agent.z);
    surfaceNormal.set(n.x, n.y, n.z);
    blendedUp.copy(worldUp).lerp(surfaceNormal, 0.62).normalize();
    tiltQuat.setFromUnitVectors(worldUp, blendedUp);
    yawQuat.setFromAxisAngle(worldUp, agent.angle);
    root.quaternion.copy(tiltQuat).multiply(yawQuat);

    // 2. Body breathing, bounce, forward scurry lean, cozy loaf tuck & upright sitting pose!
    const loaf = agent.loafBlend;
    const sit = agent.sitBlend;
    const rest = clamp01(loaf + sit);
    const moveBlend = clamp01(agent.speed / 1.1) * (1 - rest);
    const runBlend = clamp01((agent.speed - 1.35) / 1.6) * (1 - rest);

    const breath = Math.sin(time * (2.05 - loaf * 0.5) + agent.id * 1.4) * 0.012;
    const bounce = Math.abs(Math.sin(agent.walkCycle)) * (0.02 + runBlend * 0.034) * moveBlend;
    const loafDrop = loaf * 0.1;
    const sitLift = sit * 0.055;

    bodyPivot.position.set(0, 0.32 - loafDrop + sitLift + bounce + breath * 0.45, -sit * 0.04);
    bodyPivot.scale.set(
      1 + loaf * 0.08 + breath * 0.8,
      1 - loaf * 0.065 + sit * 0.04 + breath,
      1 + loaf * 0.02 - sit * 0.05,
    );

    // Upright graceful chest pitch when sitting (-0.42 rad), slight forward lean when running
    const pitchLean =
      runBlend * 0.14 -
      loaf * 0.025 -
      sit * 0.42 +
      Math.sin(agent.walkCycle * 2) * 0.024 * runBlend;
    const rollWaddle = Math.sin(agent.walkCycle) * 0.042 * moveBlend;
    bodyPivot.rotation.set(pitchLean, 0, rollWaddle);

    contactShadow.scale.set(
      (0.96 + loaf * 0.14) * bodyWidthMul,
      1,
      (1.2 + loaf * 0.08 - sit * 0.14) * bodyLenMul,
    );

    // 3. Head pose + flush awake/sleep eye cross-fade (happy sleeping ᴗ arcs on loaf & blinks!)
    const curiousTilt = agent.state === 'curious' ? Math.sin(time * 2.2 + agent.id) * 0.15 : 0;
    headPivot.position.set(
      0,
      baseHeadY - loaf * 0.035 + sit * 0.055,
      baseHeadZ - loaf * 0.02 + sit * 0.02,
    );
    headPivot.rotation.set(
      agent.headPitch + loaf * 0.06 + sit * 0.38 - runBlend * 0.08,
      agent.headYaw,
      curiousTilt - rollWaddle * 0.45,
    );

    // Periodic soft blink + cozy happy sleeping eyes while loafing!
    const blinkCycle = (agent.blinkPhase % 4.6) - 4.38;
    let blinkMix = 0;
    if (blinkCycle > 0 && blinkCycle < 0.2) {
      blinkMix = Math.sin((blinkCycle / 0.2) * Math.PI);
    }
    const sleepMix = clamp01(Math.max(smoothLoafSleep(loaf), blinkMix));
    awakeFaceMat.opacity = 1 - sleepMix;
    sleepFaceMat.opacity = sleepMix;
    awakeFaceMesh.visible = awakeFaceMat.opacity > 0.01;
    sleepFaceMesh.visible = sleepFaceMat.opacity > 0.01;

    // Gentle expressive ear perk & twitch
    const twitch = Math.pow(Math.max(0, Math.sin(time * 1.15 + agent.id * 3.7)), 18) * 0.11;
    for (let eIdx = 0; eIdx < ears.length; eIdx++) {
      const side = eIdx === 0 ? -1 : 1;
      const perk = agent.earPerk;
      if (isFold) {
        ears[eIdx].rotation.x = 0.18 + perk * 0.06;
        ears[eIdx].rotation.z = -side * (0.72 - perk * 0.08) + (eIdx === 1 ? twitch * 0.5 : 0);
      } else {
        ears[eIdx].rotation.x = 0.09 + perk * 0.1;
        ears[eIdx].rotation.z = -side * (0.45 - perk * 0.1) + (eIdx === 1 ? twitch : 0);
      }
    }

    // Swaying secondary accessories (scarf tail, golden bell, head ahoge tuft)
    if (scarfTailPivot) {
      const sway =
        Math.sin(time * 2.8 + agent.walkCycle * 0.6) * (0.06 + moveBlend * 0.14 + runBlend * 0.16);
      scarfTailPivot.rotation.y = -0.22 + sway;
      scarfTailPivot.rotation.x = -0.46 - runBlend * 0.2 + sit * 0.16;
    }
    if (bellPivot) {
      const jingle =
        Math.sin(agent.walkCycle * 1.6 + time * 1.8) * (0.06 + moveBlend * 0.24 + runBlend * 0.28);
      bellPivot.rotation.z = jingle;
      bellPivot.rotation.x = runBlend * 0.22 + sit * 0.15;
    }
    if (ahogePivot) {
      ahogePivot.rotation.z = Math.sin(time * 3.2 + agent.walkCycle) * (0.08 + moveBlend * 0.12);
    }

    // 4. Leg gait animation (walking stride, tucked loaf paws, neat paired upright sitting paws!)
    const swingAmp = (0.36 + runBlend * 0.4) * moveBlend;
    for (const leg of legs) {
      const phase = agent.walkCycle + leg.phaseOffset;
      const swing = Math.sin(phase) * swingAmp;
      const lift = Math.max(0, Math.cos(phase)) * (0.038 + runBlend * 0.03) * moveBlend;

      const loafTuckZ = loaf * (leg.isFront ? -0.065 : 0.06);
      const loafTuckX = loaf * -leg.side * 0.035;
      const loafTuckY = -loaf * 0.075;

      // Sitting pose: front mitten paws step neatly together in front; hind paws rest tucked beside rump
      const sitX = sit * (leg.isFront ? -leg.side * 0.062 : leg.side * 0.035);
      const sitZ = sit * (leg.isFront ? 0.03 : 0.08);
      const sitY = sit * (leg.isFront ? 0.015 : -0.055);

      leg.pivot.position.set(
        leg.baseX + loafTuckX + sitX,
        leg.baseY + lift + loafTuckY + sitY,
        leg.baseZ + loafTuckZ + sitZ,
      );
      leg.pivot.scale.y = 1 - loaf * 0.42 - (leg.isFront ? 0 : sit * 0.28);
      leg.pivot.rotation.x =
        swing * (1 - rest) +
        loaf * (leg.isFront ? 0.58 : -0.35) +
        sit * (leg.isFront ? -0.06 : -0.78);
      leg.pivot.rotation.z =
        loaf * -leg.side * 0.18 + sit * (leg.isFront ? leg.side * 0.06 : -leg.side * 0.14);
    }

    // 5. Lush Plush Tail Animation (graceful natural S-curve / curled sit & loaf / bouncy bobtail)
    const isHerded = agent.state === 'herded';
    const isAlert = agent.state === 'alert';
    const isCurious = agent.state === 'curious';
    const curlSide = agent.id % 2 === 0 ? 1 : -1;

    if (bobtailPivot) {
      const wagFreq = isHerded ? 11.5 : moveBlend > 0.2 ? 6.5 : 2.6;
      const wagAmp = isHerded ? 0.42 : moveBlend > 0.2 ? 0.26 : 0.12;
      bobtailPivot.rotation.y = Math.sin(time * wagFreq + agent.id) * wagAmp;
      bobtailPivot.rotation.x = sit * 0.35 + runBlend * 0.18;
    } else {
      // Natural curved plush S-tail (NEVER a stiff straight-up needle!)
      const baseTiltX = isKitten
        ? -0.58 - loaf * 0.62 - sit * 0.55 // kitten plume curls joyfully forward over back
        : isHerded
          ? -0.72
          : isAlert || isCurious
            ? -0.82
            : -1.04 - loaf * 0.32 - sit * 0.24;

      const swayAmp = isHerded ? 0.24 : rest > 0.5 ? 0.07 : 0.15;

      for (let s = 0; s < tailJoints.length; s++) {
        const joint = tailJoints[s];
        const wave = Math.sin(agent.tailPhase - s * 0.68) * swayAmp;
        const restCurl = Math.max(loaf, sit);

        if (s === 0) {
          joint.rotation.x = baseTiltX;
          joint.rotation.z = wave * 0.72 + restCurl * curlSide * 0.62;
          joint.rotation.y = restCurl * curlSide * 0.58;
        } else {
          // Graceful S-curve: mid-segments arch smoothly upward, tip hooks playfully!
          const sCurveX = isKitten
            ? 0.36 * (s < 4 ? 1 : 0.7)
            : s === 1
              ? 0.28
              : s === 2
                ? 0.24
                : s === 3
                  ? 0.14
                  : -0.18; // soft S-flick at the very tip
          joint.rotation.x = sCurveX * (1 - restCurl * 0.65) + restCurl * 0.06;
          joint.rotation.z = wave * (1 + s * 0.12) + restCurl * curlSide * 0.34;
          joint.rotation.y = restCurl * curlSide * 0.22;
        }
      }
    }
  };

  const dispose = () => {
    for (const geo of geometries) geo.dispose();
    for (const mat of materials) mat.dispose();
    for (const tex of textures) tex.dispose();
  };

  return { root, update, dispose };
}

function smoothLoafSleep(loaf: number): number {
  if (loaf <= 0.45) return 0;
  if (loaf >= 0.85) return 1;
  const x = (loaf - 0.45) / 0.4;
  return x * x * (3 - 2 * x);
}
