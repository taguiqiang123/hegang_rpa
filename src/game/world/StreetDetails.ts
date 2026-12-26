import * as THREE from 'three';
import type { BuildingDef, BuildingModelKey } from '../core/types';
import { ROAD_COORDS } from './CityBlueprint';

type Track = <T extends { dispose: () => void }>(item: T) => T;

const shopNames = [
  ['北方饺子馆', '新世纪仓买', '老街理发店'],
  ['鹤岗小串', '新华书店', '大众洗浴'],
  ['鲜花水果', '解放路药店', '家常菜馆'],
  ['山城面馆', '红星粮油', '自行车修理'],
];
const paints = ['#a23022', '#246059', '#164879', '#87301f'];

/** Measured local ground-floor wall Z offsets so recessed 3D shopfronts sit flush on real geometry. */
const GROUND_WALL_Z: Record<Exclude<BuildingModelKey, 'bld_hg_heating'>, { front?: number; back: number }> = {
  bld_hg_bank: { front: 6.82, back: -7.18 },
  bld_hg_hospital: { back: -6.63 },
  bld_hg_blue_hotel: { back: -6.78 },
  bld_hg_curtain: { back: -6.42 },
  bld_hg_cupola: { back: -6.38 },
  bld_hg_shop_row: { back: -6.3 },
  bld_hg_old_brick: { back: -6.78 },
};

interface ShopTextureBundle {
  displayMat: THREE.MeshStandardMaterial;
  fasciaMat: THREE.MeshStandardMaterial;
  awningMat: THREE.MeshStandardMaterial;
}

/** Creates recessed shop display, illuminated fascia signboard, and striped awning textures for a 3-bay strip. */
function makeShopBundle(index: number, track: Track): ShopTextureBundle {
  const dispCanvas = document.createElement('canvas');
  dispCanvas.width = 1536;
  dispCanvas.height = 240;
  const dCtx = dispCanvas.getContext('2d')!;
  dCtx.fillStyle = '#252a30';
  dCtx.fillRect(0, 0, dispCanvas.width, dispCanvas.height);

  const signCanvas = document.createElement('canvas');
  signCanvas.width = 1536;
  signCanvas.height = 128;
  const sCtx = signCanvas.getContext('2d')!;
  sCtx.fillStyle = '#181e24';
  sCtx.fillRect(0, 0, signCanvas.width, signCanvas.height);

  const awnCanvas = document.createElement('canvas');
  awnCanvas.width = 768;
  awnCanvas.height = 64;
  const aCtx = awnCanvas.getContext('2d')!;

  for (let shop = 0; shop < 3; shop++) {
    const color = paints[(shop + index) % paints.length];

    // 1. Recessed warm interior display window & shelves
    dCtx.save();
    dCtx.translate(shop * 512, 0);
    const interior = dCtx.createLinearGradient(0, 0, 0, 240);
    interior.addColorStop(0, '#131d25');
    interior.addColorStop(0.45, '#3b3730');
    interior.addColorStop(0.82, '#5a432b');
    interior.addColorStop(1, '#12171d');
    dCtx.fillStyle = interior;
    dCtx.fillRect(14, 10, 484, 222);

    // Warm ceiling glow strip
    dCtx.fillStyle = 'rgba(255, 220, 152, 0.36)';
    dCtx.fillRect(22, 16, 468, 22);

    // Merchandise shelves & stacked items
    for (let i = 0; i < 3; i++) {
      const y = 92 + i * 42;
      for (let k = 0; k < 23; k++) {
        if (k > 7 && k < 15) continue;
        const h = 12 + ((k * 5 + shop * 7 + i) % 18);
        dCtx.fillStyle = ['#d48450', '#d0baa0', '#4a7c91', '#a38652'][(i * 7 + k) % 4];
        dCtx.fillRect(28 + k * 19, y - h, 14, h);
      }
      dCtx.fillStyle = '#151b20';
      dCtx.fillRect(18, y, 474, 6);
    }

    // Center entrance glass door with warm handle pulls
    dCtx.fillStyle = '#202b33';
    dCtx.fillRect(187, 26, 138, 210);
    dCtx.fillStyle = '#192a36';
    dCtx.fillRect(197, 38, 118, 188);
    dCtx.fillStyle = '#fde5aa';
    dCtx.fillRect(233, 128, 5, 38);
    dCtx.fillRect(269, 128, 5, 38);
    dCtx.restore();

    // 2. Crisp Chinese fascia signboard
    sCtx.save();
    sCtx.translate(shop * 512, 0);
    sCtx.fillStyle = color;
    sCtx.fillRect(6, 6, 500, 116);
    sCtx.strokeStyle = '#e6ba78';
    sCtx.lineWidth = 3;
    sCtx.strokeRect(12, 12, 488, 104);
    sCtx.fillStyle = '#fff2ce';
    sCtx.textAlign = 'center';
    sCtx.textBaseline = 'middle';
    sCtx.font = 'bold 54px "Microsoft YaHei", sans-serif';
    sCtx.fillText(shopNames[index][shop], 256, 65);
    sCtx.restore();

    // 3. Striped awning pattern per shop bay
    aCtx.save();
    aCtx.translate(shop * 256, 0);
    for (let j = 0; j < 10; j++) {
      aCtx.fillStyle = j % 2 === 0 ? '#efe3c6' : color;
      aCtx.fillRect(j * 25.6, 0, 26, 64);
    }
    aCtx.restore();
  }

  const dispMap = track(new THREE.CanvasTexture(dispCanvas));
  dispMap.colorSpace = THREE.SRGBColorSpace;
  dispMap.anisotropy = 8;

  const signMap = track(new THREE.CanvasTexture(signCanvas));
  signMap.colorSpace = THREE.SRGBColorSpace;
  signMap.anisotropy = 8;

  const awnMap = track(new THREE.CanvasTexture(awnCanvas));
  awnMap.colorSpace = THREE.SRGBColorSpace;
  awnMap.anisotropy = 4;

  return {
    displayMat: track(
      new THREE.MeshStandardMaterial({
        map: dispMap,
        emissiveMap: dispMap,
        emissive: 0xffd59c,
        emissiveIntensity: 0.16,
        roughness: 0.58,
      })
    ),
    fasciaMat: track(
      new THREE.MeshStandardMaterial({
        map: signMap,
        emissiveMap: signMap,
        emissive: 0xffe2bd,
        emissiveIntensity: 0.2,
        roughness: 0.42,
      })
    ),
    awningMat: track(
      new THREE.MeshStandardMaterial({
        map: awnMap,
        roughness: 0.82,
        metalness: 0.02,
      })
    ),
  };
}

/** Verifies whether a building face looks cleanly onto a nearby avenue without crossing courtyards or intersections. */
function facesAvenueCleanly(b: BuildingDef, faceSign: 1 | -1, wallLocalZ: number): boolean {
  const dirX = Math.sin(b.rotY) * faceSign;
  const dirZ = Math.cos(b.rotY) * faceSign;
  const faceX = b.x + dirX * Math.abs(wallLocalZ);
  const faceZ = b.z + dirZ * Math.abs(wallLocalZ);

  if (Math.abs(dirX) > 0.7) {
    if (ROAD_COORDS.some((rz) => Math.abs(b.z - rz) < 10.5)) return false;
    return ROAD_COORDS.some((rx) => {
      const delta = rx - faceX;
      return Math.sign(delta) === Math.sign(dirX) && Math.abs(delta) >= 7.5 && Math.abs(delta) <= 24;
    });
  }

  if (Math.abs(dirZ) > 0.7) {
    if (ROAD_COORDS.some((rx) => Math.abs(b.x - rx) < 10.5)) return false;
    return ROAD_COORDS.some((rz) => {
      const delta = rz - faceZ;
      return Math.sign(delta) === Math.sign(dirZ) && Math.abs(delta) >= 7.5 && Math.abs(delta) <= 24;
    });
  }

  return false;
}

/**
 * Mounts recessed 3D avenue storefronts (backdrop, mullions, reflective glass, fascia beam,
 * and projecting striped awnings) only onto clean street-facing facades with no landmark signText.
 */
export function createStorefronts(track: Track, signs: THREE.MeshStandardMaterial[]) {
  const bundles = shopNames.map((_, i) => makeShopBundle(i, track));
  bundles.forEach((bundle) => {
    signs.push(bundle.displayMat, bundle.fasciaMat);
  });

  const unitBox = track(new THREE.BoxGeometry(1, 1, 1));
  const unitPlane = track(new THREE.PlaneGeometry(1, 1));
  const steelFrameMat = track(new THREE.MeshStandardMaterial({ color: 0x262d35, roughness: 0.45, metalness: 0.55 }));
  const kickplateMat = track(new THREE.MeshStandardMaterial({ color: 0x3b4046, roughness: 0.78, metalness: 0.12 }));
  const backingMat = track(new THREE.MeshStandardMaterial({ color: 0x151a20, roughness: 0.85 }));
  const glassSheenMat = track(
    new THREE.MeshStandardMaterial({
      color: 0xaad2ea,
      transparent: true,
      opacity: 0.24,
      roughness: 0.08,
      metalness: 0.45,
      envMapIntensity: 1.45,
    })
  );

  let index = 0;

  return (block: THREE.Group, b: BuildingDef, width: number, _depth: number): void => {
    if (b.signText || b.model === 'bld_hg_heating') return;
    if (b.id === 'b-lm-lm-apt3' || b.id === 'b-lm-comp-lm-apt3' || b.id === 'b-hg-red-window-front') return;

    const wallInfo = GROUND_WALL_Z[b.model];
    let faceSign: 1 | -1 = -1;
    let wallZ = wallInfo.back;

    if (b.model === 'bld_hg_bank' && wallInfo.front !== undefined && facesAvenueCleanly(b, 1, wallInfo.front)) {
      faceSign = 1;
      wallZ = wallInfo.front;
    } else if (!facesAvenueCleanly(b, -1, wallInfo.back)) {
      return;
    }

    const bundle = bundles[index++ % bundles.length];
    const shopW = width * 0.94;
    const h = b.model === 'bld_hg_bank' ? 3.65 : b.model === 'bld_hg_old_brick' ? 3.25 : 3.9;
    const displayH = h - 0.98;
    const displayCenterY = 0.22 + (displayH - 0.22) * 0.5;

    const frontGroup = new THREE.Group();
    frontGroup.position.set(0, 0, wallZ);
    if (faceSign < 0) frontGroup.rotation.y = Math.PI;

    // 1. Dark recessed interior housing seated into the wall
    const backing = new THREE.Mesh(unitBox, backingMat);
    backing.scale.set(shopW, h - 0.06, 0.26);
    backing.position.set(0, h * 0.5, -0.05);

    const display = new THREE.Mesh(unitPlane, bundle.displayMat);
    display.scale.set(shopW - 0.2, displayH - 0.22, 1);
    display.position.set(0, displayCenterY, 0.085);
    display.receiveShadow = true;

    // 2. Reflective outer shopfront glazing
    const sheen = new THREE.Mesh(unitPlane, glassSheenMat);
    sheen.scale.set(shopW - 0.2, displayH - 0.22, 1);
    sheen.position.set(0, displayCenterY, 0.11);

    // 3. Base kickplate, transom bar, and vertical steel mullions
    const kickplate = new THREE.Mesh(unitBox, kickplateMat);
    kickplate.scale.set(shopW, 0.22, 0.18);
    kickplate.position.set(0, 0.11, 0.09);

    const transom = new THREE.Mesh(unitBox, steelFrameMat);
    transom.scale.set(shopW, 0.1, 0.18);
    transom.position.set(0, displayH, 0.09);

    frontGroup.add(backing, display, sheen, kickplate, transom);

    for (const mx of [-0.49, -0.165, 0.165, 0.49]) {
      const mullion = new THREE.Mesh(unitBox, steelFrameMat);
      mullion.scale.set(0.11, displayH, 0.18);
      mullion.position.set(mx * shopW, displayH * 0.5, 0.09);
      frontGroup.add(mullion);
    }

    // 4. Projecting steel fascia beam + illuminated signboard
    const fasciaY = h - 0.44;
    const fasciaBeam = new THREE.Mesh(unitBox, steelFrameMat);
    fasciaBeam.scale.set(shopW + 0.12, 0.88, 0.26);
    fasciaBeam.position.set(0, fasciaY, 0.15);
    fasciaBeam.castShadow = true;

    const fasciaSign = new THREE.Mesh(unitPlane, bundle.fasciaMat);
    fasciaSign.scale.set(shopW - 0.06, 0.78, 1);
    fasciaSign.position.set(0, fasciaY, 0.285);
    frontGroup.add(fasciaBeam, fasciaSign);

    // 5. Projecting 3D sloped striped awning + front valance + steel support brackets
    const awningW = shopW * 0.94;
    const awning = new THREE.Mesh(unitBox, bundle.awningMat);
    awning.scale.set(awningW, 0.07, 0.82);
    awning.position.set(0, displayH - 0.08, 0.46);
    awning.rotation.x = 0.36;
    awning.castShadow = true;
    awning.receiveShadow = true;

    const valance = new THREE.Mesh(unitBox, bundle.awningMat);
    valance.scale.set(awningW, 0.15, 0.045);
    valance.position.set(0, displayH - 0.28, 0.83);
    valance.castShadow = true;

    frontGroup.add(awning, valance);

    for (const sx of [-0.42, 0.42]) {
      const strut = new THREE.Mesh(unitBox, steelFrameMat);
      strut.scale.set(0.05, 0.05, 0.68);
      strut.position.set(sx * shopW, displayH - 0.24, 0.44);
      strut.rotation.x = -0.22;
      frontGroup.add(strut);
    }

    block.add(frontGroup);
  };
}

/** 将花坛生成为一个实例网格，使用交错的红黄花簇打破圆环的平直轮廓。 */
export function addFlowerBorders(group: THREE.Group, track: Track, x: number, z: number): void {
  const amount = 2350;
  const flowers = track(new THREE.InstancedMesh(
    track(new THREE.IcosahedronGeometry(1, 0)),
    track(new THREE.MeshStandardMaterial({ roughness: 1, flatShading: true })), amount
  ));
  const colors = [0xcb4228, 0xe3a725, 0xb62629, 0xffbf3e, 0xe85e32].map((c) => new THREE.Color(c));
  for (let i = 0; i < amount; i++) {
    const angle = i * 2.39996;
    const inset = 0.65 * Math.sin(i * 3.83);
    const size = 0.057 + 0.025 * Math.cos(i * 56.73);
    const matrix = new THREE.Matrix4().makeScale(size * 1.5, size * 1.7, size * 1.5);
    matrix.setPosition(x + (22.6 + inset) * Math.cos(angle), 0.17 + size,
      z + (17.6 + inset) * Math.sin(angle));
    flowers.setMatrixAt(i, matrix);
    flowers.setColorAt(i, colors[i % colors.length]);
  }
  flowers.receiveShadow = true;
  group.add(flowers);
}

/** 实例化灯下暖色光斑，避免为每根路灯增加独立的光照计算。 */
export function createLampGlow(group: THREE.Group, track: Track, transforms: THREE.Matrix4[]): THREE.MeshBasicMaterial {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 128;
  const ctx = canvas.getContext('2d')!;
  const light = ctx.createRadialGradient(64, 64, 0, 64, 64, 64);
  light.addColorStop(0, '#ffde9e');
  light.addColorStop(.38, '#ffc4688c');
  light.addColorStop(1, '#ffa45400');
  ctx.fillStyle = light;
  ctx.fillRect(0, 0, 128, 128);
  const texture = track(new THREE.CanvasTexture(canvas));
  texture.colorSpace = THREE.SRGBColorSpace;
  const material = track(new THREE.MeshBasicMaterial({
    map: texture, transparent: true, opacity: 0, depthWrite: false,
    blending: THREE.AdditiveBlending, toneMapped: false, fog: false,
  }));
  const planes = track(new THREE.InstancedMesh(track(new THREE.PlaneGeometry(13, 13)), material, transforms.length));
  const local = new THREE.Matrix4().makeRotationX(-Math.PI / 2).setPosition(0, .12, 0);
  const combined = new THREE.Matrix4();
  transforms.forEach((t, i) => planes.setMatrixAt(i, combined.multiplyMatrices(t, local)));
  group.add(planes);
  return material;
}
