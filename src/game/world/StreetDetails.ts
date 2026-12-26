import * as THREE from 'three';
import type { BuildingDef } from '../core/types';
import { ROAD_COORDS } from './CityBlueprint';

type Track = <T extends { dispose: () => void }>(item: T) => T;

const shopNames = [
  ['北方饺子馆', '新世纪仓买', '老街理发店'],
  ['鹤岗小串', '新华书店', '大众洗浴'],
  ['鲜花水果', '解放路药店', '家常菜馆'],
  ['山城面馆', '红星粮油', '自行车修理'],
];
const paints = ['#a23022', '#246059', '#164879', '#87301f'];

/** 每组三家店共用一张贴图，门窗、遮阳篷、货架和招牌均在建城时绘制。 */
function makeShops(index: number, track: Track): THREE.MeshStandardMaterial {
  const canvas = document.createElement('canvas');
  canvas.width = 1536;
  canvas.height = 320;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = '#6f6b62';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  for (let shop = 0; shop < 3; shop++) {
    ctx.save();
    ctx.translate(shop * 512, 0);
    const color = paints[(shop + index) % paints.length];
    const glass = ctx.createLinearGradient(0, 90, 0, 320);
    glass.addColorStop(0, '#16222b');
    glass.addColorStop(.36, '#65727a');
    glass.addColorStop(.72, '#23333e');
    glass.addColorStop(1, '#0d1622');
    ctx.fillStyle = glass;
    ctx.fillRect(14, 86, 484, 216);
    for (let i = 0; i < 3; i++) {
      const y = 173 + i * 36;
      for (let k = 0; k < 23; k++) {
        if (k > 7 && k < 15) continue;
        const h = 10 + (k * 5 + shop * 7 + i) % 17;
        ctx.fillStyle = ['#d48450', '#d0baa0', '#4a7c91', '#a38652'][(i * 7 + k) % 4];
        ctx.fillRect(29 + k * 19, y - h, 14, h);
      }
      ctx.fillStyle = '#161d22';
      ctx.fillRect(18, y, 471, 6);
    }
    ctx.fillStyle = '#26333b';
    ctx.fillRect(187, 111, 138, 209);
    ctx.fillStyle = glass;
    ctx.fillRect(197, 135, 118, 168);
    ctx.fillStyle = '#b2a897';
    for (const x of [12, 99, 184, 253, 321, 407, 492]) ctx.fillRect(x, 94, 6, 209);
    ctx.fillRect(16, 134, 480, 5);
    ctx.fillStyle = '#fde5aa';
    ctx.fillRect(233, 206, 5, 38);
    ctx.fillRect(269, 206, 5, 38);
    ctx.fillStyle = '#1a2127';
    ctx.fillRect(3, 4, 506, 104);
    ctx.fillStyle = color;
    ctx.fillRect(6, 7, 500, 90);
    ctx.strokeStyle = '#e4b777';
    ctx.lineWidth = 2;
    ctx.strokeRect(12, 12, 488, 78);
    ctx.fillStyle = '#fff0c9';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = 'bold 58px "Microsoft YaHei", sans-serif';
    ctx.fillText(shopNames[index][shop], 256, 52);
    if (shop !== 1) {
      for (let j = 0; j < 18; j++) {
        ctx.fillStyle = j % 2 === 0 ? '#f5d99f' : color;
        ctx.fillRect(13 + 27 * j, 100, 27, 23);
      }
    }
    ctx.restore();
  }
  const map = track(new THREE.CanvasTexture(canvas));
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = 8;
  return track(new THREE.MeshStandardMaterial({
    map, emissiveMap: map, emissive: 0xffe2bd, roughness: 0.61,
  }));
}

/** 只装饰面向街道的空白背墙和银行底层，保留原有正门、商铺和医院立面。 */
export function createStorefronts(track: Track, signs: THREE.MeshStandardMaterial[]) {
  const materials = shopNames.map((_, i) => makeShops(i, track));
  const plane = track(new THREE.PlaneGeometry(1, 1));
  signs.push(...materials);
  let index = 0;

  /** 从建筑局部朝向计算后墙位置，不跨越建筑轮廓。 */
  return (block: THREE.Group, b: BuildingDef, width: number, depth: number): void => {
    if (b.model === 'bld_hg_heating') return;
    const bank = b.model === 'bld_hg_bank';
    const rearDistance = Math.min(...ROAD_COORDS.map((c) =>
      Math.abs((Math.abs(Math.sin(b.rotY)) > .5 ? b.x : b.z) - c)
    ));
    if (!bank && rearDistance > 32) return;
    const facade = new THREE.Mesh(plane, materials[index++ % materials.length]);
    const h = bank ? 3.7 : b.model === 'bld_hg_old_brick' ? 3.2 : 4.1;
    facade.position.set(0, h * 0.5, (bank ? 1 : -1) * (depth / 2 + .035));
    facade.scale.set(width * .965, h, 1);
    facade.rotation.y = bank ? 0 : Math.PI;
    facade.receiveShadow = true;
    block.add(facade);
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
