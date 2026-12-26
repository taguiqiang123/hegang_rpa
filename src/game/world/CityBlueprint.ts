import type { BuildingDef, BuildingModelKey, HouseOffer, LandmarkDef } from '../core/types';

export const WORLD_HALF_SIZE = 250;
export const ROAD_COORDS = [-160, -80, 0, 80, 160] as const;
export const ROAD_WIDTH = 14;
export const SIDEWALK_MARGIN = 10;

export const HOUSE_OFFERS: HouseOffer[] = [
  {
    id: 'house-top',
    name: '新世纪花园两室（供暖通透）',
    price: 500,
    desc: '解放路步行街附近，出门就是公交站和仓买！',
  },
  {
    id: 'house-warm',
    name: '矿务局老红砖改造房（白色封阳台）',
    price: 1500,
    desc: '室内28度穿短袖吃雪糕，楼下就是鹤岗小串烧烤店。',
  },
  {
    id: 'house-villa',
    name: '比优特时代广场豪华大平层',
    price: 3000,
    desc: '180平俯瞰新世纪广场大地球仪，鹤岗人生巅峰！',
  },
];

export const LANDMARKS: LandmarkDef[] = [
  {
    id: 'lm-plaza',
    name: '新世纪广场 · 地球仪雕塑',
    type: 'plaza',
    x: -40,
    z: -40,
    pickupX: -12,
    pickupZ: -20,
    signText: '新世纪广场 · 工农区',
    signColor: '#1b6ca8',
    district: '新世纪广场 · 西解放路',
  },
  {
    id: 'lm-agency',
    name: '鹤岗圆梦房产 · 西解放路',
    type: 'agency',
    x: 26,
    z: -60,
    pickupX: 12,
    pickupZ: -60,
    signText: '鹤岗圆梦房产 · 全款买房',
    signColor: '#b32424',
    district: '新世纪广场 · 西解放路',
  },
  {
    id: 'lm-bbq',
    name: '老铁小串炭火烧烤',
    type: 'bbq',
    x: 26,
    z: 40,
    pickupX: 12,
    pickupZ: 40,
    signText: '老铁炭火烧烤 · 鹤岗小串',
    signColor: '#a82b18',
    district: '工交路 · 比优特时代广场',
  },
  {
    id: 'lm-bath',
    name: '禧龙大众浴池 · 洗浴汗蒸',
    type: 'bathhouse',
    x: -27,
    z: 40,
    pickupX: -11.5,
    pickupZ: 40,
    signText: '禧龙大众浴池 · 洗浴汗蒸',
    signColor: '#13428f',
    district: '工交路 · 比优特时代广场',
  },
  {
    id: 'lm-store',
    name: '比优特时代广场超市',
    type: 'store',
    x: 108,
    z: 40,
    pickupX: 92,
    pickupZ: 40,
    signText: '比优特超市 · 烟酒生鲜',
    signColor: '#176d44',
    district: '东解放路 · 人民医院区',
  },
  {
    id: 'lm-station',
    name: '步行街外卖配送站',
    type: 'station',
    x: -108,
    z: -40,
    pickupX: -92,
    pickupZ: -40,
    signText: '东北兄弟外卖 · 步行街站',
    signColor: '#c97810',
    district: '西解放路 · 步行街商圈',
  },
  {
    id: 'lm-heating',
    name: '北方一号供暖站',
    type: 'heating',
    x: -116,
    z: 120,
    pickupX: -92,
    pickupZ: 120,
    signText: '北方供暖站 · 保暖保供',
    signColor: '#3f5166',
    district: '育才路 · 世纪花园小区',
  },
  {
    id: 'lm-apt3',
    name: '鹤岗医药健康城 · 医院',
    type: 'apartment',
    x: 36,
    z: -40,
    pickupX: 25,
    pickupZ: -40,
    signText: '鹤岗医药健康城 · 医院',
    signColor: '#14518e',
    district: '新世纪广场 · 西解放路',
  },
  {
    id: 'lm-apt8',
    name: '新世纪花园小区 8号楼',
    type: 'apartment',
    x: -36,
    z: 120,
    pickupX: -12,
    pickupZ: 120,
    signText: '新世纪花园 · 矿务局红砖楼',
    signColor: '#265c78',
    district: '育才路 · 世纪花园小区',
  },
];

/** Returns the neighborhood label used by the HUD and landmark descriptions. */
export function getDistrictName(x: number, z: number): string {
  if (Math.abs(x) < 75 && z < 10 && z > -90) return '新世纪广场 · 西解放路';
  if (Math.abs(x) < 75 && z >= 10 && z < 90) return '工交路 · 比优特时代广场';
  if (x >= 75) return '东解放路 · 人民医院区';
  if (z >= 90) return '育才路 · 世纪花园小区';
  if (x <= -75 && z < 90) return '西解放路 · 步行街商圈';
  return '昌盛路 · 鹤岗站前街';
}

const RESIDENTIAL_MODELS: BuildingModelKey[] = [
  'bld_hg_bank',
  'bld_hg_hospital',
  'bld_hg_blue_hotel',
  'bld_hg_curtain',
  'bld_hg_cupola',
  'bld_hg_shop_row',
  'bld_hg_old_brick',
];

const NARROW_MODELS: BuildingModelKey[] = [
  'bld_hg_blue_hotel',
  'bld_hg_cupola',
  'bld_hg_old_brick',
];

/** Places landmark buildings and deterministic street-wall blocks across the city. */
export function generateCityBuildings(): BuildingDef[] {
  const buildings: BuildingDef[] = [];
  const blockCenters = [-120, -40, 40, 120];
  let idx = 0;

  /** Produces a repeatable value so generated block choices stay stable across loads. */
  const hash = (a: number, b: number, c = 0): number => {
    const v = Math.sin(a * 12.9898 + b * 78.233 + c * 37.719) * 43758.5453;
    return v - Math.floor(v);
  };

  const landmarkBlocks = new Set<string>();
  for (const lm of LANDMARKS) {
    if (lm.type === 'plaza') {
      landmarkBlocks.add('-40,-40');
      continue;
    }

    const bx = Math.round((lm.x - 40) / 80) * 80 + 40;
    const bz = Math.round((lm.z - 40) / 80) * 80 + 40;
    landmarkBlocks.add(`${bx},${bz}`);

    // The custom 3D BathhouseComplex occupies block (-40, 40)'s main frontage; only keep a rear apartment block on the far west side.
    if (lm.type === 'bathhouse') {
      buildings.push({
        id: 'b-lm-back-bath-west',
        model: 'bld_hg_old_brick',
        x: -56,
        z: 40,
        rotY: -Math.PI / 2,
      });
      continue;
    }

    const facingWest = lm.pickupX < lm.x;
    const rotY = facingWest ? -Math.PI / 2 : Math.PI / 2;

    let model: BuildingModelKey = 'bld_hg_shop_row';
    if (lm.type === 'heating') model = 'bld_hg_heating';
    else if (lm.type === 'agency') model = 'bld_hg_curtain';
    else if (lm.type === 'bbq') model = 'bld_hg_shop_row';
    else if (lm.type === 'store') model = 'bld_hg_bank';
    else if (lm.type === 'station') model = 'bld_hg_cupola';
    else if (lm.id === 'lm-apt3') model = 'bld_hg_hospital';
    else if (lm.id === 'lm-apt8') model = 'bld_hg_old_brick';

    buildings.push({
      id: `b-lm-${lm.id}`,
      model,
      x: lm.x,
      z: lm.z,
      rotY,
      signText: lm.id === 'lm-apt3' ? undefined : lm.signText,
      signColor: lm.signColor,
    });

    // Keep the large blue medical facade beside the plaza storefronts, as shown in the street reference.
    if (lm.type === 'agency') {
      // The dedicated hospital landmark supplies the adjacent medical building.
      continue;
    }

    if (lm.id === 'lm-apt3') {
      buildings.push({
        id: 'b-lm-comp-lm-apt3',
        model: 'bld_hg_blue_hotel',
        x: lm.x,
        z: -18,
        rotY,
      });
      continue;
    }

    // Companion street-wall buildings framing each landmark block matching downtown Hegang density
    if (lm.type !== 'apartment' && lm.type !== 'heating') {
      const backX = bx + (facingWest ? 16 : -16);
      buildings.push({
        id: `b-lm-back1-${lm.id}`,
        model: facingWest ? 'bld_hg_bank' : 'bld_hg_hospital',
        x: backX,
        z: bz - 12,
        rotY: facingWest ? Math.PI / 2 : -Math.PI / 2,
      });
      buildings.push({
        id: `b-lm-back2-${lm.id}`,
        model: facingWest ? 'bld_hg_cupola' : 'bld_hg_old_brick',
        x: backX,
        z: bz + 15,
        rotY: bz > 0 ? 0 : Math.PI,
      });
    } else {
      const backX = bx + (facingWest ? 16 : -16);
      buildings.push({
        id: `b-lm-comp-${lm.id}`,
        model: lm.type === 'heating' ? 'bld_hg_old_brick' : 'bld_hg_curtain',
        x: backX,
        z: bz,
        rotY: facingWest ? Math.PI / 2 : -Math.PI / 2,
      });
    }
  }

  // Reserve blocks occupied by custom high-detail architectural blocks (CornerBlock at 40,120 & HealthBlock at -120,40)
  landmarkBlocks.add('40,120');
  landmarkBlocks.add('-120,40');
  buildings.push({
    id: 'b-health-rear',
    model: 'bld_hg_old_brick',
    x: -120,
    z: 58,
    rotY: 0,
  });

  // Interior 60x60m city blocks: 3 real Hegang street-wall buildings forming continuous avenues
  for (const cx of blockCenters) {
    for (const cz of blockCenters) {
      if (landmarkBlocks.has(`${cx},${cz}`)) continue;

      // Face 新世纪广场 (-40, -40) with authentic landmark silhouettes (中国农业银行 north, 商业楼 across)
      const isPlazaNorth = cx === -40 && cz === -120;
      const isReferenceMidrise = cx === 40 && cz === -120;
      const m1: BuildingModelKey = isPlazaNorth
        ? 'bld_hg_curtain'
        : RESIDENTIAL_MODELS[Math.floor(hash(cx, cz, 1) * RESIDENTIAL_MODELS.length)];
      const m2: BuildingModelKey = isPlazaNorth
        ? 'bld_hg_bank'
        : isReferenceMidrise
          ? 'bld_hg_hospital'
          : RESIDENTIAL_MODELS[Math.floor(hash(cx, cz, 2) * RESIDENTIAL_MODELS.length)];
      const m3 = NARROW_MODELS[Math.floor(hash(cx, cz, 3) * NARROW_MODELS.length)];
      const mirror = hash(cx, cz, 4) > 0.5;
      const sx = mirror ? 1 : -1;
      const firstBuildingId = `b-${idx++}`;
      const secondBuildingId = `b-${idx++}`;

      buildings.push({
        id: firstBuildingId,
        model: m1,
        x: cx - sx * 9,
        z: cz - 19.5,
        rotY: Math.PI,
      });
      buildings.push({
        id: isReferenceMidrise ? 'b-hg-red-window-front' : secondBuildingId,
        model: m2,
        x: isReferenceMidrise ? 22 : cx - sx * 9,
        z: cz + 19.5,
        rotY: 0,
      });
      buildings.push({
        id: `b-${idx++}`,
        model: m3,
        x: cx + sx * 17.5,
        z: cz,
        rotY: mirror ? Math.PI / 2 : -Math.PI / 2,
      });
    }
  }

  // Dense perimeter Hegang skyline around [-205, 205]
  for (const ox of [-205, 205]) {
    for (const cz of [-205, -135, -95, -40, 0, 40, 95, 135, 205]) {
      const m = RESIDENTIAL_MODELS[Math.floor(hash(ox, cz, 5) * RESIDENTIAL_MODELS.length)];
      buildings.push({
        id: `b-out-x-${idx++}`,
        model: m,
        x: ox,
        z: cz,
        rotY: ox < 0 ? Math.PI / 2 : -Math.PI / 2,
      });
    }
  }
  for (const oz of [-205, 205]) {
    for (const cx of [-135, -95, -40, 0, 40, 95, 135]) {
      const m = RESIDENTIAL_MODELS[Math.floor(hash(cx, oz, 7) * RESIDENTIAL_MODELS.length)];
      buildings.push({
        id: `b-out-z-${idx++}`,
        model: m,
        x: cx,
        z: oz,
        rotY: oz < 0 ? 0 : Math.PI,
      });
    }
  }

  return buildings;
}
