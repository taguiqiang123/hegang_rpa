import * as THREE from 'three';
import type { GameAssets, RoadTextureMaps } from '../core/AssetLoader';
import type { BuildingModelKey } from '../core/types';

export interface MaterialUpgradeResult {
  nightWindowMats: THREE.MeshStandardMaterial[];
  dispose: () => void;
}

export interface EnhancedRoadMaterials {
  roadMat: THREE.MeshStandardMaterial;
  sidewalkMat: THREE.MeshStandardMaterial;
  updateWetness: (nightFactor: number) => void;
  dispose: () => void;
}

const WINDOW_GLASS_MATERIALS = new Set([
  'BalconyGlass',
  'HotelGlass',
  'HospitalGlass',
  'CupolaGlass',
  'WinGlass',
  'CurtainGreen',
  'GreenCurtainGlass',
  'modular_factory_facade_windows_glass',
]);

const ROOF_SNOW_MATERIALS = new Set(['SnowPBR', 'SnowRoofPBR']);

const WHITE_PLASTIC_MATERIALS = new Set(['WhitePVC', 'WhiteBalconyPVC', 'WhiteTileMat']);

const BUILDING_GLASS_TINTS: Partial<Record<BuildingModelKey, number>> = {
  bld_hg_bank: 0x9ec9ba,
  bld_hg_curtain: 0x96c4b5,
  bld_hg_hospital: 0xb2ccdf,
  bld_hg_blue_hotel: 0xa6c1d8,
  bld_hg_cupola: 0xb5c9d8,
  bld_hg_shop_row: 0xc2ccd4,
  bld_hg_old_brick: 0xc6ced4,
  bld_hg_heating: 0xb4bfc8,
};

const BUILDING_UV_OFFSETS: Record<BuildingModelKey, number> = {
  bld_hg_bank: 0.0,
  bld_hg_hospital: 4.5,
  bld_hg_blue_hotel: 9.0,
  bld_hg_curtain: 13.5,
  bld_hg_cupola: 18.0,
  bld_hg_shop_row: 22.5,
  bld_hg_old_brick: 27.0,
  bld_hg_heating: 31.5,
};

/** Deterministic PRNG so procedural architectural maps remain consistent across runs. */
function createRng(seed: number): () => number {
  let state = seed >>> 0;
  return (): number => {
    state = (state * 1664525 + 1013904223) >>> 0;
    return state / 4294967296;
  };
}

/**
 * Generates an 8x8 architectural window atlas (diffuse, night emissive, and roughness)
 * with deep reflective glass, mullions, venetian blinds, curtains, and varied lit apartments.
 */
function createWindowAtlas(): {
  map: THREE.CanvasTexture;
  emissiveMap: THREE.CanvasTexture;
  roughnessMap: THREE.CanvasTexture;
} {
  const size = 1024;
  const cols = 8;
  const rows = 8;
  const cellW = size / cols;
  const cellH = size / rows;

  const diffCanvas = document.createElement('canvas');
  diffCanvas.width = size;
  diffCanvas.height = size;
  const dCtx = diffCanvas.getContext('2d')!;

  const emCanvas = document.createElement('canvas');
  emCanvas.width = size;
  emCanvas.height = size;
  const eCtx = emCanvas.getContext('2d')!;

  const roughCanvas = document.createElement('canvas');
  roughCanvas.width = size;
  roughCanvas.height = size;
  const rCtx = roughCanvas.getContext('2d')!;

  const rng = createRng(918273);

  dCtx.fillStyle = '#18222c';
  dCtx.fillRect(0, 0, size, size);
  eCtx.fillStyle = '#000000';
  eCtx.fillRect(0, 0, size, size);
  rCtx.fillStyle = '#ffffff';
  rCtx.fillRect(0, 0, size, size);

  const litPalettes = ['#ffd488', '#ffbe66', '#ffe4b0', '#cfe7ff'];

  for (let row = 0; row < rows; row++) {
    for (let col = 0; col < cols; col++) {
      const x = col * cellW;
      const y = row * cellH;
      const pad = 5;
      const gx = x + pad;
      const gy = y + pad;
      const gw = cellW - pad * 2;
      const gh = cellH - pad * 2;

      // Outer structural spandrel & anodized frame
      dCtx.fillStyle = '#242c35';
      dCtx.fillRect(x, y, cellW, cellH);
      dCtx.fillStyle = '#3a4552';
      dCtx.fillRect(x + 2, y + 2, cellW - 4, cellH - 4);
      rCtx.fillStyle = '#ffffff';
      rCtx.fillRect(x, y, cellW, cellH);

      const isLit = rng() < 0.42;
      const litColor = litPalettes[Math.floor(rng() * litPalettes.length)];
      const litStrength = 0.55 + rng() * 0.45;

      // Deep reflective interior glass base
      const glassGrad = dCtx.createLinearGradient(gx, gy, gx + gw * 0.35, gy + gh);
      if (isLit) {
        glassGrad.addColorStop(0, '#2b3e4f');
        glassGrad.addColorStop(0.55, '#1d2b38');
        glassGrad.addColorStop(1, '#26282a');
      } else {
        glassGrad.addColorStop(0, '#162533');
        glassGrad.addColorStop(0.5, '#0f1b26');
        glassGrad.addColorStop(1, '#091119');
      }
      dCtx.fillStyle = glassGrad;
      dCtx.fillRect(gx, gy, gw, gh);

      // Roughness inside glass pane (dark = glossier when multiplied by material roughness)
      const baseRough = Math.floor(175 + rng() * 45);
      rCtx.fillStyle = `rgb(${baseRough}, ${baseRough}, ${baseRough})`;
      rCtx.fillRect(gx, gy, gw, gh);

      // Subtle diagonal sky reflection highlight across glass
      const reflGrad = dCtx.createLinearGradient(gx, gy, gx + gw, gy + gh);
      reflGrad.addColorStop(0, 'rgba(165, 200, 226, 0.14)');
      reflGrad.addColorStop(0.45, 'rgba(145, 185, 215, 0.03)');
      reflGrad.addColorStop(1, 'rgba(175, 205, 230, 0.09)');
      dCtx.fillStyle = reflGrad;
      dCtx.fillRect(gx, gy, gw, gh);

      // Interior room glow on emissive map
      if (isLit) {
        const emGrad = eCtx.createLinearGradient(gx, gy, gx, gy + gh);
        emGrad.addColorStop(0, litColor);
        emGrad.addColorStop(0.65, litColor);
        emGrad.addColorStop(1, '#684522');
        eCtx.globalAlpha = litStrength;
        eCtx.fillStyle = emGrad;
        eCtx.fillRect(gx, gy, gw, gh);
        eCtx.globalAlpha = 1;

        // Warm interior glow hint in diffuse map
        dCtx.fillStyle = 'rgba(255, 214, 146, 0.12)';
        dCtx.fillRect(gx, gy + gh * 0.25, gw, gh * 0.7);
      }

      // Curtains on left/right sides
      const hasCurtain = rng() < 0.48;
      if (hasCurtain) {
        const curtainLeft = rng() < 0.5;
        const curtainW = gw * (0.22 + rng() * 0.2);
        const cx = curtainLeft ? gx : gx + gw - curtainW;
        const curtainShades = ['#49423c', '#2e353d', '#5c5248', '#3c4957'];
        dCtx.fillStyle = curtainShades[Math.floor(rng() * curtainShades.length)];
        dCtx.fillRect(cx, gy, curtainW, gh);
        if (isLit) {
          eCtx.fillStyle = 'rgba(0, 0, 0, 0.72)';
          eCtx.fillRect(cx, gy, curtainW, gh);
        }
        rCtx.fillStyle = 'rgb(225, 225, 225)';
        rCtx.fillRect(cx, gy, curtainW, gh);
      }

      // Venetian blinds pulled partway down
      const hasBlinds = rng() < 0.52;
      if (hasBlinds) {
        const blindDrop = gh * (0.24 + rng() * 0.46);
        for (let by = gy + 2; by < gy + blindDrop; by += 5) {
          dCtx.fillStyle = 'rgba(182, 190, 196, 0.34)';
          dCtx.fillRect(gx, by, gw, 2);
          if (isLit) {
            eCtx.fillStyle = 'rgba(0, 0, 0, 0.48)';
            eCtx.fillRect(gx, by, gw, 2.5);
          }
        }
      }

      // Subtle lower room furniture / sill silhouette
      if (rng() < 0.65) {
        const silH = gh * (0.14 + rng() * 0.14);
        dCtx.fillStyle = 'rgba(8, 12, 16, 0.55)';
        dCtx.fillRect(gx, gy + gh - silH, gw * (0.45 + rng() * 0.5), silH);
        if (isLit) {
          eCtx.fillStyle = 'rgba(0, 0, 0, 0.55)';
          eCtx.fillRect(gx, gy + gh - silH, gw * 0.65, silH);
        }
      }

      // Crisp inner mullions & horizontal transom bar (dark silhouette at night)
      const midX = x + cellW * 0.5;
      const transY = y + cellH * 0.34;
      dCtx.fillStyle = '#3f4954';
      dCtx.fillRect(midX - 2, gy, 4, gh);
      dCtx.fillRect(gx, transY - 2, gw, 4);
      eCtx.fillStyle = '#000000';
      eCtx.fillRect(midX - 2, y, 4, cellH);
      eCtx.fillRect(x, transY - 2, cellW, 4);
      eCtx.fillRect(x, y, cellW, pad);
      eCtx.fillRect(x, y + cellH - pad, cellW, pad);
      eCtx.fillRect(x, y, pad, cellH);
      eCtx.fillRect(x + cellW - pad, y, pad, cellH);

      rCtx.fillStyle = '#ffffff';
      rCtx.fillRect(midX - 2, gy, 4, gh);
      rCtx.fillRect(gx, transY - 2, gw, 4);
    }
  }

  const map = new THREE.CanvasTexture(diffCanvas);
  map.colorSpace = THREE.SRGBColorSpace;
  map.wrapS = THREE.RepeatWrapping;
  map.wrapT = THREE.RepeatWrapping;
  map.anisotropy = 8;

  const emissiveMap = new THREE.CanvasTexture(emCanvas);
  emissiveMap.colorSpace = THREE.SRGBColorSpace;
  emissiveMap.wrapS = THREE.RepeatWrapping;
  emissiveMap.wrapT = THREE.RepeatWrapping;
  emissiveMap.anisotropy = 8;

  const roughnessMap = new THREE.CanvasTexture(roughCanvas);
  roughnessMap.wrapS = THREE.RepeatWrapping;
  roughnessMap.wrapT = THREE.RepeatWrapping;
  roughnessMap.anisotropy = 4;

  return { map, emissiveMap, roughnessMap };
}

/** Generates a subtle weathered gravel/slate bump map for converted summer roofs. */
function createRoofGravelBump(): THREE.CanvasTexture {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const rng = createRng(44119);
  ctx.fillStyle = '#808080';
  ctx.fillRect(0, 0, size, size);
  for (let i = 0; i < 6500; i++) {
    const shade = Math.floor(85 + rng() * 90);
    ctx.fillStyle = `rgb(${shade},${shade},${shade})`;
    ctx.fillRect(rng() * size, rng() * size, 1 + rng() * 2, 1 + rng() * 2);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(4, 4);
  return tex;
}

/**
 * Generates clean triplanar facade UVs on building glass primitives because several
 * architectural GLBs ship with collapsed (0, 1) UVs on punched window faces.
 */
function applyFacadeProjectedUVs(geometry: THREE.BufferGeometry, uOffset: number): void {
  const pos = geometry.getAttribute('position');
  const norm = geometry.getAttribute('normal');
  if (!pos) return;

  let uv = geometry.getAttribute('uv');
  if (!uv || uv.count !== pos.count) {
    uv = new THREE.BufferAttribute(new Float32Array(pos.count * 2), 2);
    geometry.setAttribute('uv', uv);
  }

  for (let i = 0; i < pos.count; i++) {
    const px = pos.getX(i);
    const py = pos.getY(i);
    const pz = pos.getZ(i);
    const nx = norm ? Math.abs(norm.getX(i)) : 0;
    const ny = norm ? Math.abs(norm.getY(i)) : 0;
    const nz = norm ? Math.abs(norm.getZ(i)) : 1;

    let u: number;
    let v: number;
    if (ny > 0.72) {
      u = (px + uOffset) / 16.0;
      v = pz / 16.0;
    } else if (nx > nz) {
      u = (pz + uOffset) / 18.0;
      v = (py + 0.4) / 22.0;
    } else {
      u = (px + uOffset) / 18.0;
      v = (py + 0.4) / 22.0;
    }
    uv.setXY(i, u, v);
  }
  uv.needsUpdate = true;
}

/**
 * Converts a bright/neon texture (e.g. cyan hair or neon sneakers) to a neutral luminance
 * detail map so material color tinting remains crisp without neon hue bleed.
 */
function createDesaturatedMap(
  source: THREE.Texture | null,
  track: (tex: THREE.Texture) => void,
  lift = 1.05
): THREE.CanvasTexture | null {
  const img = source?.image as { width?: number; height?: number } | undefined;
  if (!source || !img || !img.width || !img.height) return null;

  const w = Math.min(512, img.width);
  const h = Math.min(512, img.height);
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;

  try {
    ctx.drawImage(img as CanvasImageSource, 0, 0, w, h);
    const data = ctx.getImageData(0, 0, w, h);
    const px = data.data;
    for (let i = 0; i < px.length; i += 4) {
      const lum = Math.min(255, Math.round((0.299 * px[i] + 0.587 * px[i + 1] + 0.114 * px[i + 2]) * lift));
      px[i] = lum;
      px[i + 1] = lum;
      px[i + 2] = lum;
    }
    ctx.putImageData(data, 0, 0);
  } catch {
    return null;
  }

  const out = new THREE.CanvasTexture(canvas);
  out.colorSpace = THREE.SRGBColorSpace;
  out.flipY = source.flipY;
  out.wrapS = source.wrapS;
  out.wrapT = source.wrapT;
  out.anisotropy = 4;
  track(out);
  return out;
}

/** Returns unique MeshStandardMaterials attached to a mesh. */
function getMaterials(mesh: THREE.Mesh): THREE.MeshStandardMaterial[] {
  const raw = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
  return raw.filter((m): m is THREE.MeshStandardMaterial => Boolean(m && (m as THREE.MeshStandardMaterial).isMeshStandardMaterial));
}

/**
 * Upgrades loaded building, bus stop, player, and pedestrian materials for rich summer
 * Hegang realism: reflective window atlases with night lighting, dark gravel roofs, grounded
 * stonework, and natural hero/pedestrian clothing and hair shading.
 */
export function upgradeLoadedAssetMaterials(assets: GameAssets): MaterialUpgradeResult {
  const createdTextures: THREE.Texture[] = [];
  const trackTex = <T extends THREE.Texture>(tex: T): T => {
    createdTextures.push(tex);
    return tex;
  };

  const windowAtlas = createWindowAtlas();
  trackTex(windowAtlas.map);
  trackTex(windowAtlas.emissiveMap);
  trackTex(windowAtlas.roughnessMap);

  const roofGravelBump = trackTex(createRoofGravelBump());
  const nightWindowMats: THREE.MeshStandardMaterial[] = [];
  const seenWindowMats = new Set<THREE.MeshStandardMaterial>();
  const projectedGeos = new Set<THREE.BufferGeometry>();

  const upgradeRoofAndTrim = (mat: THREE.MeshStandardMaterial): void => {
    if (ROOF_SNOW_MATERIALS.has(mat.name)) {
      mat.color.setHex(0x3d434a);
      mat.map = null;
      mat.normalMap = null;
      mat.roughnessMap = null;
      mat.bumpMap = roofGravelBump;
      mat.bumpScale = 0.035;
      mat.roughness = 0.9;
      mat.metalness = 0.05;
      mat.envMapIntensity = 0.45;
      mat.needsUpdate = true;
      return;
    }

    if (WHITE_PLASTIC_MATERIALS.has(mat.name)) {
      mat.color.setHex(mat.name === 'WhiteTileMat' ? 0xd9d2c7 : 0xd3cdc2);
      mat.roughness = 0.7;
      mat.metalness = 0.02;
      mat.envMapIntensity = 0.52;
      mat.needsUpdate = true;
      return;
    }

    if (mat.name === 'GreyTileMat' || mat.name === 'BeigeTileMat' || mat.name === 'BeigeTile') {
      mat.roughness = Math.max(mat.roughness, 0.68);
      mat.envMapIntensity = 0.55;
      mat.needsUpdate = true;
    }
  };

  // 1. Building glass, roofs, and facade PVC/tile materials
  for (const [key, asset] of Object.entries(assets.buildings) as Array<[BuildingModelKey, typeof assets.buildings[BuildingModelKey]]>) {
    if (!asset?.scene) continue;
    const uvOffset = BUILDING_UV_OFFSETS[key] ?? 0;
    const glassTint = BUILDING_GLASS_TINTS[key] ?? 0xb8c8d4;

    asset.scene.traverse((obj) => {
      const mesh = obj as THREE.Mesh;
      if (!mesh.isMesh) return;

      for (const mat of getMaterials(mesh)) {
        if (WINDOW_GLASS_MATERIALS.has(mat.name)) {
          if (!projectedGeos.has(mesh.geometry) && !Array.isArray(mesh.material)) {
            applyFacadeProjectedUVs(mesh.geometry, uvOffset);
            projectedGeos.add(mesh.geometry);
          }
          mat.map = windowAtlas.map;
          mat.emissiveMap = windowAtlas.emissiveMap;
          mat.roughnessMap = windowAtlas.roughnessMap;
          mat.color.setHex(glassTint);
          mat.emissive.setHex(0xffd58e);
          mat.emissiveIntensity = 0.05;
          mat.roughness = 0.14;
          mat.metalness = 0.35;
          mat.envMapIntensity = 1.4;
          mat.needsUpdate = true;

          if (!seenWindowMats.has(mat)) {
            seenWindowMats.add(mat);
            nightWindowMats.push(mat);
          }
        } else {
          upgradeRoofAndTrim(mat);
        }
      }
    });
  }

  // Strip winter snow from bus stop shelters too
  if (assets.busStop?.scene) {
    assets.busStop.scene.traverse((obj) => {
      const mesh = obj as THREE.Mesh;
      if (!mesh.isMesh) return;
      for (const mat of getMaterials(mesh)) {
        upgradeRoofAndTrim(mat);
      }
    });
  }

  // 2. Hero character materials (cover-art natural dark hair, matte quilted puffer, dark sneakers)
  if (assets.player?.scene) {
    assets.player.scene.traverse((obj) => {
      const mesh = obj as THREE.Mesh;
      if (!mesh.isMesh) return;
      for (const mat of getMaterials(mesh)) {
        if (mat.name === 'Wolf3D_Hair') {
          const desat = createDesaturatedMap(mat.map, trackTex, 1.35);
          if (desat) mat.map = desat;
          mat.color.setHex(0x1e1815);
          mat.roughness = 0.86;
          mat.metalness = 0.0;
          mat.envMapIntensity = 0.35;
          mat.needsUpdate = true;
        } else if (mat.name === 'Wolf3D_Outfit_Top') {
          mat.roughnessMap = null;
          mat.metalnessMap = null;
          mat.color.setHex(0xd4561c);
          mat.roughness = 0.88;
          mat.metalness = 0.0;
          mat.envMapIntensity = 0.22;
          mat.needsUpdate = true;
        } else if (mat.name === 'Wolf3D_Outfit_Footwear') {
          const desat = createDesaturatedMap(mat.map, trackTex, 1.3);
          if (desat) mat.map = desat;
          mat.roughnessMap = null;
          mat.color.setHex(0x262930);
          mat.roughness = 0.8;
          mat.metalness = 0.0;
          mat.envMapIntensity = 0.28;
          mat.needsUpdate = true;
        } else if (mat.name === 'Wolf3D_Outfit_Bottom') {
          mat.roughnessMap = null;
          mat.roughness = 0.85;
          mat.metalness = 0.0;
          mat.envMapIntensity = 0.25;
          mat.needsUpdate = true;
        } else if (mat.name === 'Wolf3D_Skin') {
          mat.roughness = Math.max(mat.roughness, 0.72);
          mat.envMapIntensity = 0.28;
          mat.needsUpdate = true;
        }
      }
    });
  }

  // 3. Pedestrian materials (tone down neon cyan hair on ped_2 & ped_4; enforce matte fabric)
  assets.pedestrians.forEach((entry, pedIdx) => {
    if (!entry?.asset?.scene) return;
    const isNeonHairPed = pedIdx === 1 || pedIdx === 3;
    const naturalHairHex = pedIdx === 1 ? 0x3b261b : 0x2c2a2e;

    entry.asset.scene.traverse((obj) => {
      const mesh = obj as THREE.Mesh;
      if (!mesh.isMesh) return;
      for (const mat of getMaterials(mesh)) {
        if (mat.name === 'Wolf3D_Hair') {
          if (isNeonHairPed) {
            const desat = createDesaturatedMap(mat.map, trackTex, 1.45);
            if (desat) mat.map = desat;
            mat.color.setHex(naturalHairHex);
          }
          mat.roughness = Math.max(mat.roughness, 0.84);
          mat.metalness = 0.0;
          mat.envMapIntensity = 0.35;
          mat.needsUpdate = true;
        } else if (mat.name === 'Wolf3D_Glasses') {
          mat.emissive.setHex(0x000000);
          mat.emissiveMap = null;
          mat.emissiveIntensity = 0;
          mat.roughness = 0.45;
          mat.metalness = 0.1;
          mat.envMapIntensity = 0.35;
          mat.needsUpdate = true;
        } else if (mat.name === 'Wolf3D_Skin') {
          mat.roughness = Math.max(mat.roughness, 0.72);
          mat.envMapIntensity = 0.26;
          mat.needsUpdate = true;
        } else if (
          mat.name === 'Wolf3D_Outfit_Top' ||
          mat.name === 'Wolf3D_Outfit_Bottom' ||
          mat.name === 'Wolf3D_Outfit_Footwear' ||
          mat.name === 'Wolf3D_Headwear'
        ) {
          mat.roughness = Math.max(mat.roughness, 0.78);
          mat.metalness = Math.min(mat.metalness, 0.04);
          mat.envMapIntensity = 0.3;
          mat.needsUpdate = true;
        }
      }
    });
  });

  return {
    nightWindowMats,
    dispose: () => {
      for (const tex of createdTextures) {
        tex.dispose();
      }
    },
  };
}

/**
 * Generates a seamless 512x512 asphalt roughness map with tire-polished wear lanes,
 * coarse aggregate grain, and organic damp/puddle patches (roughness 0.10..0.18 in puddles,
 * ~0.85 on dry asphalt).
 */
function createAsphaltRoughnessMap(): THREE.CanvasTexture {
  const size = 512;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const img = ctx.createImageData(size, size);
  const data = img.data;
  const tau = Math.PI * 2;

  for (let y = 0; y < size; y++) {
    const ny = (y / size) * tau;
    for (let x = 0; x < size; x++) {
      const nx = (x / size) * tau;

      // Seamless multi-octave periodic noise for organic puddle shapes
      const macro =
        Math.sin(nx * 1.0 + Math.cos(ny * 1.0) * 1.3) * 0.44 +
        Math.cos(ny * 2.0 - Math.sin(nx * 2.0) * 0.9) * 0.30 +
        Math.sin(nx * 3.0 + ny * 2.0 + 1.1) * 0.18 +
        Math.cos(nx * 5.0 - ny * 4.0) * 0.08;

      // Subtle darker/glossier tire-track wear bands across road width
      const trackWave = Math.pow(0.5 + 0.5 * Math.cos(nx * 2.0 - 0.6), 2.2);
      const curbProximity = 0.5 + 0.5 * Math.cos(nx * 1.0);

      // Fine aggregate speckle
      const grain = (Math.sin(x * 12.9898 + y * 78.233) * 43758.5453) % 1;
      const fracGrain = grain - Math.floor(grain);

      // Puddle potential peaks near curb lanes & organic hollows
      const puddleField = macro + curbProximity * 0.24;
      let rough = 0.85 - trackWave * 0.16 + (fracGrain - 0.5) * 0.09;

      if (puddleField > 0.54) {
        const wetT = Math.min(1, (puddleField - 0.54) / 0.24);
        const smoothWet = wetT * wetT * (3 - 2 * wetT);
        const puddleRough = 0.10 + fracGrain * 0.08;
        rough = rough * (1 - smoothWet) + puddleRough * smoothWet;
      } else if (puddleField > 0.36) {
        const dampT = (puddleField - 0.36) / 0.18;
        rough -= dampT * 0.24;
      }

      const byteVal = Math.min(255, Math.max(18, Math.round(rough * 255)));
      const idx = (y * size + x) * 4;
      data[idx] = byteVal;
      data[idx + 1] = byteVal;
      data[idx + 2] = byteVal;
      data[idx + 3] = 255;
    }
  }

  ctx.putImageData(img, 0, 0);
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.anisotropy = 8;
  return tex;
}

/**
 * Builds rich dark GTA-style urban asphalt road material with puddle/wear roughness modulation
 * and weathered stone sidewalk paving material.
 */
export function createEnhancedRoadMaterials(pbr: RoadTextureMaps): EnhancedRoadMaterials {
  const asphaltPuddleRough = createAsphaltRoughnessMap();

  const roadMat = new THREE.MeshStandardMaterial({
    color: new THREE.Color(0x5c636b),
    map: pbr.asphaltDiffuse,
    normalMap: pbr.asphaltNormal,
    normalScale: new THREE.Vector2(0.5, 0.5),
    roughnessMap: asphaltPuddleRough,
    roughness: 0.94,
    metalness: 0.06,
    envMapIntensity: 1.35,
  });

  const sidewalkMat = new THREE.MeshStandardMaterial({
    map: pbr.sidewalkDiffuse,
    normalMap: pbr.sidewalkNormal,
    normalScale: new THREE.Vector2(0.55, 0.55),
    roughnessMap: pbr.sidewalkRough,
    color: new THREE.Color(0xc2bcb2),
    roughness: 0.88,
    metalness: 0.02,
    envMapIntensity: 0.55,
  });

  const dayRoadColor = new THREE.Color(0x5c636b);
  const nightRoadColor = new THREE.Color(0x4a515a);

  const updateWetness = (nightFactor: number): void => {
    const t = THREE.MathUtils.clamp(nightFactor, 0, 1);
    roadMat.roughness = THREE.MathUtils.lerp(0.94, 0.72, t);
    roadMat.envMapIntensity = THREE.MathUtils.lerp(1.35, 1.85, t);
    roadMat.color.copy(dayRoadColor).lerp(nightRoadColor, t);
  };

  return {
    roadMat,
    sidewalkMat,
    updateWetness,
    dispose: () => {
      asphaltPuddleRough.dispose();
      roadMat.dispose();
      sidewalkMat.dispose();
    },
  };
}
