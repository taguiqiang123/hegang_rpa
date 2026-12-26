import * as THREE from 'three';
import type RAPIER from '@dimforge/rapier3d-compat';
import type { GameAssets } from '../core/AssetLoader';
import { CollisionBits, WORLD_SOLID_MASK, packCollisionGroups } from '../physics/CollisionGroups';
import type { PhysicsWorld } from '../physics/PhysicsWorld';
import {
  LANDMARKS,
  ROAD_COORDS,
  ROAD_WIDTH,
  SIDEWALK_MARGIN,
  generateCityBuildings,
} from './CityBlueprint';

export type ResourceTracker = <T extends { dispose: () => void }>(item: T) => T;

export interface UrbanClutterOptions {
  skipCourtyardBlocks?: Set<string>;
}

export interface UrbanClutterResult {
  update: (dt: number, playerX: number, playerZ: number, nightFactor: number) => void;
  dispose: () => void;
}

interface BuildingAABB {
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
}

interface Vec2 {
  x: number;
  z: number;
}

const BLOCK_CENTERS = [-120, -40, 40, 120] as const;

const BUS_STOP_PLACEMENTS: ReadonlyArray<[number, number, number]> = [
  [-9.2, -32, Math.PI * 0.5],
  [9.2, 24, -Math.PI * 0.5],
  [-30, 9.2, 0],
  [32, -9.2, Math.PI],
  [-89.2, -26, Math.PI * 0.5],
  [89.2, 26, -Math.PI * 0.5],
];

/** Deterministic PRNG for procedural textures and clutter variation. */
function createRng(seed: number): () => number {
  let state = seed >>> 0;
  return (): number => {
    state = (state * 1664525 + 1013904223) >>> 0;
    return state / 4294967296;
  };
}

/** Precomputes building footprint AABBs for collision-free placement of courtyards, lawns, and props. */
function computeBuildingAABBs(assets: GameAssets): BuildingAABB[] {
  const boxes: BuildingAABB[] = [];
  for (const b of generateCityBuildings()) {
    const dims = assets.buildingCatalog[b.model];
    if (!dims) continue;
    const sc = b.scale ?? 1.0;
    const rotated90 = Math.abs(Math.sin(b.rotY)) > 0.7;
    const halfW = ((rotated90 ? dims.depth : dims.width) * sc) * 0.5;
    const halfD = ((rotated90 ? dims.width : dims.depth) * sc) * 0.5;
    boxes.push({
      minX: b.x - halfW,
      maxX: b.x + halfW,
      minZ: b.z - halfD,
      maxZ: b.z + halfD,
    });
  }
  return boxes;
}

function overlapsAnyBuilding(
  cx: number,
  cz: number,
  halfW: number,
  halfD: number,
  boxes: BuildingAABB[],
  pad = 0.6
): boolean {
  for (const box of boxes) {
    if (
      cx + halfW + pad > box.minX &&
      cx - halfW - pad < box.maxX &&
      cz + halfD + pad > box.minZ &&
      cz - halfD - pad < box.maxZ
    ) {
      return true;
    }
  }
  return false;
}

function isNearPlaza(x: number, z: number, radius = 36.5): boolean {
  const dx = x + 40;
  const dz = z + 40;
  return dx * dx + dz * dz < radius * radius;
}

function isNearBusStopOrPickup(x: number, z: number, minDist = 7.5): boolean {
  const minSq = minDist * minDist;
  for (const [bx, bz] of BUS_STOP_PLACEMENTS) {
    const dx = x - bx;
    const dz = z - bz;
    if (dx * dx + dz * dz < minSq) return true;
  }
  for (const lm of LANDMARKS) {
    const dx = x - lm.pickupX;
    const dz = z - lm.pickupZ;
    if (dx * dx + dz * dz < minSq) return true;
  }
  for (const [sx, sz] of [
    [-11, -18],
    [-3.2, -16],
    [-21, -26],
  ]) {
    const dx = x - sx;
    const dz = z - sz;
    if (dx * dx + dz * dz < 36) return true;
  }
  return false;
}

/** Collects exact streetlight coordinates matching CityBuilder so colliders and pooled lights align 1:1. */
function collectStreetlampPositions(): Vec2[] {
  const positions: Vec2[] = [];
  for (const rx of ROAD_COORDS) {
    for (let z = -210; z <= 210; z += 40) {
      if (ROAD_COORDS.some((rz) => Math.abs(z - rz) < SIDEWALK_MARGIN + 2)) continue;
      positions.push({ x: rx - ROAD_WIDTH / 2 - 2.4, z });
      positions.push({ x: rx + ROAD_WIDTH / 2 + 2.4, z });
    }
  }
  for (let i = 0; i < 10; i++) {
    if (i === 1) continue;
    const angle = (i / 10) * Math.PI * 2;
    positions.push({
      x: -40 + Math.cos(angle) * 25.1,
      z: -40 + Math.sin(angle) * 20.4,
    });
  }
  return positions;
}

/** Collects central-corridor tree coordinates ([-80, 0, 80]) matching CityBuilder. */
function collectCentralTreePositions(): Vec2[] {
  const positions: Vec2[] = [];
  const centralRoads = new Set([-80, 0, 80]);

  for (const rz of ROAD_COORDS) {
    if (!centralRoads.has(rz)) continue;
    for (let x = -200; x <= 200; x += 38) {
      if (ROAD_COORDS.some((rx) => Math.abs(x - rx) < SIDEWALK_MARGIN + 3.5)) continue;
      positions.push({ x, z: rz - ROAD_WIDTH / 2 - 3.6 });
      positions.push({ x: x + 19, z: rz + ROAD_WIDTH / 2 + 3.6 });
    }
  }
  for (const rx of ROAD_COORDS) {
    if (!centralRoads.has(rx)) continue;
    for (let z = -200; z <= 200; z += 38) {
      if (ROAD_COORDS.some((rz) => Math.abs(z - rz) < SIDEWALK_MARGIN + 3.5)) continue;
      positions.push({ x: rx - ROAD_WIDTH / 2 - 3.6, z });
      positions.push({ x: rx + ROAD_WIDTH / 2 + 3.6, z: z + 19 });
    }
  }
  return positions;
}

/** Builds a weathered flagstone/concrete courtyard apron texture. */
function createCourtyardConcreteTexture(track: ResourceTracker): THREE.CanvasTexture {
  const size = 512;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const rng = createRng(60123);

  ctx.fillStyle = '#9b9890';
  ctx.fillRect(0, 0, size, size);

  const step = 64;
  for (let y = 0; y < size; y += step) {
    for (let x = 0; x < size; x += step) {
      const shade = Math.floor((rng() - 0.5) * 16);
      ctx.fillStyle = `rgb(${152 + shade}, ${149 + shade}, ${141 + shade})`;
      ctx.fillRect(x + 2, y + 2, step - 4, step - 4);
    }
  }
  ctx.strokeStyle = 'rgba(65, 63, 58, 0.35)';
  ctx.lineWidth = 2;
  for (let i = 0; i <= size; i += step) {
    ctx.beginPath();
    ctx.moveTo(i, 0);
    ctx.lineTo(i, size);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(0, i);
    ctx.lineTo(size, i);
    ctx.stroke();
  }
  for (let i = 0; i < 4500; i++) {
    ctx.fillStyle = i % 2 === 0 ? 'rgba(0,0,0,0.045)' : 'rgba(255,255,255,0.04)';
    ctx.fillRect(rng() * size, rng() * size, 2, 2);
  }

  const tex = track(new THREE.CanvasTexture(canvas));
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(6, 6);
  tex.anisotropy = 8;
  return tex;
}

/** Builds a manicured courtyard lawn texture. */
function createCourtyardGrassTexture(track: ResourceTracker): THREE.CanvasTexture {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const rng = createRng(70891);

  ctx.fillStyle = '#5f7d3a';
  ctx.fillRect(0, 0, size, size);
  for (let i = 0; i < 4000; i++) {
    const x = rng() * size;
    const y = rng() * size;
    ctx.fillStyle = i % 3 === 0 ? 'rgba(130, 165, 72, 0.32)' : 'rgba(34, 58, 22, 0.3)';
    ctx.fillRect(x, y, 2, 3);
  }

  const tex = track(new THREE.CanvasTexture(canvas));
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(3, 3);
  tex.anisotropy = 4;
  return tex;
}

/** Builds cast-iron manhole and storm drain textures. */
function createManholeTextures(track: ResourceTracker): { map: THREE.CanvasTexture; bump: THREE.CanvasTexture } {
  const size = 128;
  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = '#2a2e33';
  ctx.fillRect(0, 0, size, size);
  ctx.strokeStyle = '#181b1e';
  ctx.lineWidth = 4;
  for (const r of [18, 34, 50, 60]) {
    ctx.beginPath();
    ctx.arc(64, 64, r, 0, Math.PI * 2);
    ctx.stroke();
  }
  ctx.fillStyle = '#383d44';
  for (let i = 0; i < 12; i++) {
    const a = (i / 12) * Math.PI * 2;
    ctx.fillRect(64 + Math.cos(a) * 42 - 3, 64 + Math.sin(a) * 42 - 3, 6, 6);
  }
  const map = track(new THREE.CanvasTexture(c));
  map.colorSpace = THREE.SRGBColorSpace;

  const bump = track(new THREE.CanvasTexture(c));
  return { map, bump };
}

function createDrainGrateTexture(track: ResourceTracker): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 128;
  c.height = 128;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = '#2f343a';
  ctx.fillRect(0, 0, 128, 128);
  ctx.fillStyle = '#0c0e11';
  for (let y = 12; y < 116; y += 14) {
    ctx.fillRect(14, y, 42, 8);
    ctx.fillRect(72, y, 42, 8);
  }
  const tex = track(new THREE.CanvasTexture(c));
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function createHazardBollardTexture(track: ResourceTracker): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 128;
  c.height = 128;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = '#e0a91f';
  ctx.fillRect(0, 0, 128, 128);
  ctx.fillStyle = '#1b1f24';
  for (let y = 14; y < 112; y += 30) {
    ctx.fillRect(0, y, 128, 14);
  }
  const tex = track(new THREE.CanvasTexture(c));
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function createCarShadowTexture(track: ResourceTracker): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 128;
  c.height = 256;
  const ctx = c.getContext('2d')!;
  const grad = ctx.createRadialGradient(64, 128, 14, 64, 128, 62);
  grad.addColorStop(0, 'rgba(6, 9, 12, 0.72)');
  grad.addColorStop(0.65, 'rgba(6, 9, 12, 0.34)');
  grad.addColorStop(1, 'rgba(6, 9, 12, 0.0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 128, 256);
  const tex = track(new THREE.CanvasTexture(c));
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/**
 * Lays raised concrete/stone courtyard bases (`y = 0.018`), framed central lawns (`22m x 22m`),
 * raised granite curbs, and instanced corner shrubs inside every eligible city block.
 */
function addCourtyardApronsAndLawns(
  group: THREE.Group,
  track: ResourceTracker,
  buildingBoxes: BuildingAABB[],
  skipBlocks?: Set<string>
): Array<{ x: number; z: number; scale: number; colorIdx: number }> {
  const apronCenters: Vec2[] = [];
  const lawnPlacements: Array<{ x: number; z: number; size: number }> = [];
  const shrubTransforms: Array<{ x: number; z: number; scale: number; colorIdx: number }> = [];

  for (const cx of BLOCK_CENTERS) {
    for (const cz of BLOCK_CENTERS) {
      const key = `${cx},${cz}`;
      if (key === '-40,-40' || skipBlocks?.has(key)) continue;
      apronCenters.push({ x: cx, z: cz });

      // Prefer a full 22m x 22m central lawn; shift slightly if needed to clear block buildings
      const candidates: Vec2[] = [
        { x: cx, z: cz },
        { x: cx - 5, z: cz },
        { x: cx + 5, z: cz },
        { x: cx, z: cz - 4 },
        { x: cx, z: cz + 4 },
      ];
      let placed = false;
      for (const size of [22, 16]) {
        const half = size * 0.5;
        for (const cand of candidates) {
          if (!overlapsAnyBuilding(cand.x, cand.z, half, half, buildingBoxes, 1.0)) {
            lawnPlacements.push({ x: cand.x, z: cand.z, size });
            const cornerOff = half - 1.1;
            let idx = 0;
            for (const sx of [-1, 1]) {
              for (const sz of [-1, 1]) {
                shrubTransforms.push({
                  x: cand.x + sx * cornerOff,
                  z: cand.z + sz * cornerOff,
                  scale: 0.72 + ((idx++ + Math.abs(cx + cz)) % 3) * 0.12,
                  colorIdx: (idx + Math.abs(cx)) % 3,
                });
              }
            }
            placed = true;
            break;
          }
        }
        if (placed) break;
      }
    }
  }

  if (apronCenters.length > 0) {
    const apronGeo = track(new THREE.PlaneGeometry(59.8, 59.8));
    apronGeo.rotateX(-Math.PI / 2);
    const apronMat = track(
      new THREE.MeshStandardMaterial({
        map: createCourtyardConcreteTexture(track),
        color: 0xbcb8ae,
        roughness: 0.9,
        metalness: 0.02,
      })
    );
    const aprons = track(new THREE.InstancedMesh(apronGeo, apronMat, apronCenters.length));
    aprons.receiveShadow = true;
    const mat4 = new THREE.Matrix4();
    apronCenters.forEach((p, idx) => {
      mat4.makeTranslation(p.x, 0.018, p.z);
      aprons.setMatrixAt(idx, mat4);
    });
    aprons.instanceMatrix.needsUpdate = true;
    group.add(aprons);
  }

  if (lawnPlacements.length > 0) {
    const lawnGeo = track(new THREE.PlaneGeometry(1, 1));
    lawnGeo.rotateX(-Math.PI / 2);
    const lawnMat = track(
      new THREE.MeshStandardMaterial({
        map: createCourtyardGrassTexture(track),
        color: 0x99ab6c,
        roughness: 0.94,
      })
    );
    const lawns = track(new THREE.InstancedMesh(lawnGeo, lawnMat, lawnPlacements.length));
    lawns.receiveShadow = true;

    const curbGeo = track(new THREE.BoxGeometry(1, 0.14, 1));
    const curbMat = track(
      new THREE.MeshStandardMaterial({
        color: 0xa8a59e,
        roughness: 0.84,
        metalness: 0.03,
      })
    );
    const curbs = track(new THREE.InstancedMesh(curbGeo, curbMat, lawnPlacements.length * 4));
    curbs.receiveShadow = true;
    curbs.castShadow = true;

    const m4 = new THREE.Matrix4();
    const scaleVec = new THREE.Vector3();
    const quat = new THREE.Quaternion();
    const pos = new THREE.Vector3();
    let curbIdx = 0;

    lawnPlacements.forEach((lp, idx) => {
      m4.compose(pos.set(lp.x, 0.048, lp.z), quat, scaleVec.set(lp.size - 0.5, 1, lp.size - 0.5));
      lawns.setMatrixAt(idx, m4);

      const half = lp.size * 0.5;
      const curbThick = 0.42;
      // North & South curbs
      for (const sz of [-1, 1]) {
        m4.compose(pos.set(lp.x, 0.068, lp.z + sz * half), quat, scaleVec.set(lp.size + curbThick, 1, curbThick));
        curbs.setMatrixAt(curbIdx++, m4);
      }
      // East & West curbs
      for (const sx of [-1, 1]) {
        m4.compose(pos.set(lp.x + sx * half, 0.068, lp.z), quat, scaleVec.set(curbThick, 1, lp.size - curbThick));
        curbs.setMatrixAt(curbIdx++, m4);
      }
    });

    lawns.instanceMatrix.needsUpdate = true;
    curbs.instanceMatrix.needsUpdate = true;
    group.add(lawns, curbs);
  }

  return shrubTransforms;
}

/**
 * Adds instanced concrete/steel utility poles with crossbars, ceramic insulators,
 * pole-mounted transformers, and sagging black overhead catenary wires along outer avenues.
 */
function addUtilityPolesAndWires(
  physics: PhysicsWorld,
  staticBody: RAPIER.RigidBody,
  group: THREE.Group,
  track: ResourceTracker
): void {
  const { rapier, world } = physics;
  const propGroup = packCollisionGroups(CollisionBits.PROP, WORLD_SOLID_MASK);

  interface PolePlacement {
    x: number;
    z: number;
    rotY: number;
    lineKey: string;
    alongVal: number;
  }

  const poles: PolePlacement[] = [];
  const nsPositions = [-194, -146, -106, -58, -24, 24, 58, 106, 146, 194];
  const ewPositions = [-194, -142, -104, -56, -24, 24, 56, 104, 142, 194];

  for (const rx of [-160, -80, 80, 160]) {
    const poleX = rx + ROAD_WIDTH * 0.5 + 2.85;
    for (const z of nsPositions) {
      if (ROAD_COORDS.some((rz) => Math.abs(z - rz) < SIDEWALK_MARGIN + 3)) continue;
      if (isNearPlaza(poleX, z, 36) || isNearBusStopOrPickup(poleX, z, 6.5)) continue;
      poles.push({ x: poleX, z, rotY: 0, lineKey: `ns:${rx}`, alongVal: z });
    }
  }

  for (const rz of [-80, 80]) {
    const poleZ = rz + ROAD_WIDTH * 0.5 + 2.85;
    for (const x of ewPositions) {
      if (ROAD_COORDS.some((rx) => Math.abs(x - rx) < SIDEWALK_MARGIN + 3)) continue;
      if (isNearPlaza(x, poleZ, 36) || isNearBusStopOrPickup(x, poleZ, 6.5)) continue;
      poles.push({ x, z: poleZ, rotY: Math.PI * 0.5, lineKey: `ew:${rz}`, alongVal: x });
    }
  }

  if (poles.length === 0) return;

  const poleGeo = track(new THREE.CylinderGeometry(0.105, 0.165, 9.2, 8));
  const poleMat = track(new THREE.MeshStandardMaterial({ color: 0x878b8e, roughness: 0.88, metalness: 0.08 }));
  const crossbarGeo = track(new THREE.BoxGeometry(1.9, 0.1, 0.11));
  const steelMat = track(new THREE.MeshStandardMaterial({ color: 0x3b424b, roughness: 0.52, metalness: 0.62 }));
  const lowerBarGeo = track(new THREE.BoxGeometry(1.25, 0.08, 0.09));
  const insulatorGeo = track(new THREE.CylinderGeometry(0.045, 0.055, 0.18, 6));
  const insulatorMat = track(new THREE.MeshStandardMaterial({ color: 0x2c4b59, roughness: 0.3, metalness: 0.2 }));
  const txGeo = track(new THREE.CylinderGeometry(0.28, 0.28, 0.78, 10));
  const txMat = track(new THREE.MeshStandardMaterial({ color: 0x4f565d, roughness: 0.65, metalness: 0.35 }));

  const poleInst = track(new THREE.InstancedMesh(poleGeo, poleMat, poles.length));
  const topBarInst = track(new THREE.InstancedMesh(crossbarGeo, steelMat, poles.length));
  const lowBarInst = track(new THREE.InstancedMesh(lowerBarGeo, steelMat, poles.length));
  const insulInst = track(new THREE.InstancedMesh(insulatorGeo, insulatorMat, poles.length * 3));
  const txCount = Math.ceil(poles.length / 3);
  const txInst = track(new THREE.InstancedMesh(txGeo, txMat, txCount));

  poleInst.castShadow = true;
  poleInst.receiveShadow = true;
  topBarInst.castShadow = true;

  const m4 = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  const up = new THREE.Vector3(0, 1, 0);
  const s1 = new THREE.Vector3(1, 1, 1);
  const pos = new THREE.Vector3();
  const localOff = new THREE.Vector3();
  let insulIdx = 0;
  let txIdx = 0;

  poles.forEach((p, idx) => {
    q.setFromAxisAngle(up, p.rotY);

    m4.compose(pos.set(p.x, 4.45, p.z), q, s1);
    poleInst.setMatrixAt(idx, m4);

    m4.compose(pos.set(p.x, 8.35, p.z), q, s1);
    topBarInst.setMatrixAt(idx, m4);

    m4.compose(pos.set(p.x, 7.35, p.z), q, s1);
    lowBarInst.setMatrixAt(idx, m4);

    for (const ox of [-0.76, 0, 0.76]) {
      localOff.set(ox, 8.48, 0).applyQuaternion(q);
      m4.compose(pos.set(p.x + localOff.x, localOff.y, p.z + localOff.z), q, s1);
      insulInst.setMatrixAt(insulIdx++, m4);
    }

    if (idx % 3 === 0 && txIdx < txCount) {
      localOff.set(0.32, 6.4, 0.14).applyQuaternion(q);
      m4.compose(pos.set(p.x + localOff.x, localOff.y, p.z + localOff.z), q, s1);
      txInst.setMatrixAt(txIdx++, m4);
    }

    world.createCollider(
      rapier.ColliderDesc.cylinder(2.6, 0.2)
        .setTranslation(p.x, 2.6, p.z)
        .setCollisionGroups(propGroup),
      staticBody
    );
  });

  [poleInst, topBarInst, lowBarInst, insulInst, txInst].forEach((inst) => {
    inst.instanceMatrix.needsUpdate = true;
    group.add(inst);
  });

  // Connect consecutive poles per corridor with 3 sagging catenary cables
  const byCorridor = new Map<string, PolePlacement[]>();
  for (const p of poles) {
    const arr = byCorridor.get(p.lineKey) ?? [];
    arr.push(p);
    byCorridor.set(p.lineKey, arr);
  }

  const lineVerts: number[] = [];
  const wireSubs = 7;
  const pA = new THREE.Vector3();
  const pB = new THREE.Vector3();
  const offA = new THREE.Vector3();
  const offB = new THREE.Vector3();

  for (const list of byCorridor.values()) {
    list.sort((a, b) => a.alongVal - b.alongVal);
    for (let i = 0; i < list.length - 1; i++) {
      const a = list[i];
      const b = list[i + 1];
      const dist = Math.hypot(b.x - a.x, b.z - a.z);
      if (dist > 64) continue;

      const qA = new THREE.Quaternion().setFromAxisAngle(up, a.rotY);
      const qB = new THREE.Quaternion().setFromAxisAngle(up, b.rotY);
      const sag = Math.min(0.95, dist * 0.015);

      for (const [lx, ly] of [
        [-0.76, 8.55],
        [0.76, 8.55],
        [0.0, 7.36],
      ]) {
        offA.set(lx, ly, 0).applyQuaternion(qA);
        offB.set(lx, ly, 0).applyQuaternion(qB);
        pA.set(a.x + offA.x, offA.y, a.z + offA.z);
        pB.set(b.x + offB.x, offB.y, b.z + offB.z);

        for (let s = 0; s < wireSubs; s++) {
          const t0 = s / wireSubs;
          const t1 = (s + 1) / wireSubs;
          const sag0 = 4 * t0 * (1 - t0) * sag;
          const sag1 = 4 * t1 * (1 - t1) * sag;
          lineVerts.push(
            THREE.MathUtils.lerp(pA.x, pB.x, t0),
            THREE.MathUtils.lerp(pA.y, pB.y, t0) - sag0,
            THREE.MathUtils.lerp(pA.z, pB.z, t0),
            THREE.MathUtils.lerp(pA.x, pB.x, t1),
            THREE.MathUtils.lerp(pA.y, pB.y, t1) - sag1,
            THREE.MathUtils.lerp(pA.z, pB.z, t1)
          );
        }
      }
    }
  }

  if (lineVerts.length > 0) {
    const wireGeo = track(new THREE.BufferGeometry());
    wireGeo.setAttribute('position', new THREE.Float32BufferAttribute(lineVerts, 3));
    const wireMat = track(new THREE.LineBasicMaterial({ color: 0x171b20 }));
    const wires = new THREE.LineSegments(wireGeo, wireMat);
    wires.frustumCulled = false;
    group.add(wires);
  }
}

/**
 * Places ~18 static parked sedans/SUVs/vans along secondary curbs outside AI traffic lanes,
 * complete with mounted wheels, soft contact shadows, and Rapier static colliders.
 */
function addParkedCars(
  physics: PhysicsWorld,
  staticBody: RAPIER.RigidBody,
  group: THREE.Group,
  assets: GameAssets,
  track: ResourceTracker
): void {
  const { rapier, world } = physics;
  const propGroup = packCollisionGroups(CollisionBits.PROP, WORLD_SOLID_MASK);

  // Secondary curb slots kept safely clear of AI TrafficSystem loops, crosswalks, bus stops & pickups
  const spots: Array<{ x: number; z: number; yaw: number; variant: 'sedan' | 'modern' | 'van' }> = [
    { x: -124, z: -165.8, yaw: Math.PI * 0.5, variant: 'sedan' },
    { x: -46, z: -165.8, yaw: Math.PI * 0.5, variant: 'modern' },
    { x: 34, z: -165.8, yaw: -Math.PI * 0.5, variant: 'van' },
    { x: 118, z: -165.8, yaw: Math.PI * 0.5, variant: 'sedan' },
    { x: -126, z: 165.8, yaw: Math.PI * 0.5, variant: 'modern' },
    { x: -38, z: 165.8, yaw: -Math.PI * 0.5, variant: 'sedan' },
    { x: 42, z: 165.8, yaw: Math.PI * 0.5, variant: 'van' },
    { x: 122, z: 165.8, yaw: -Math.PI * 0.5, variant: 'modern' },
    { x: -118, z: -85.8, yaw: Math.PI * 0.5, variant: 'sedan' },
    { x: 114, z: -85.8, yaw: -Math.PI * 0.5, variant: 'modern' },
    { x: -128, z: 85.8, yaw: Math.PI * 0.5, variant: 'van' },
    { x: 126, z: 85.8, yaw: Math.PI * 0.5, variant: 'sedan' },
    { x: -116, z: -5.8, yaw: Math.PI * 0.5, variant: 'modern' },
    { x: 118, z: -5.8, yaw: -Math.PI * 0.5, variant: 'sedan' },
    { x: 165.8, z: -122, yaw: 0, variant: 'sedan' },
    { x: 165.8, z: 116, yaw: Math.PI, variant: 'modern' },
    { x: -154.2, z: -124, yaw: 0, variant: 'van' },
    { x: 5.8, z: 118, yaw: 0, variant: 'modern' },
  ];

  const paintPalette = [0x8d959d, 0x2a313a, 0xd4d2ca, 0x1f3652, 0x6b2429, 0x7b7265];
  const shadowTex = createCarShadowTexture(track);
  const shadowGeo = track(new THREE.PlaneGeometry(2.45, 5.1));
  shadowGeo.rotateX(-Math.PI / 2);
  const shadowMat = track(
    new THREE.MeshBasicMaterial({
      map: shadowTex,
      transparent: true,
      depthWrite: false,
      opacity: 0.85,
    })
  );

  const up = new THREE.Vector3(0, 1, 0);
  const tmpQuat = new THREE.Quaternion();

  spots.forEach((spot, idx) => {
    if (isNearPlaza(spot.x, spot.z, 36) || isNearBusStopOrPickup(spot.x, spot.z, 8.0)) return;

    const specKey =
      spot.variant === 'sedan' ? 'traffic_sedan' : spot.variant === 'modern' ? 'traffic_modern' : 'van';
    const spec = assets.vehicleCatalog[specKey];
    const bodyAsset =
      spot.variant === 'sedan'
        ? assets.trafficSedan
        : spot.variant === 'modern'
          ? assets.trafficModern
          : assets.van;
    const wheelAsset =
      spot.variant === 'sedan' ? assets.wheelE30 : spot.variant === 'modern' ? assets.wheel : assets.wheelSuv;

    if (!bodyAsset?.scene || !wheelAsset?.scene) return;

    const carGroup = new THREE.Group();
    const body = assets.cloneStatic(bodyAsset);
    const paintHex = paintPalette[idx % paintPalette.length];

    body.traverse((obj) => {
      const mesh = obj as THREE.Mesh;
      if (!mesh.isMesh) return;
      const paintNames = new Set(['CarPaint', 'AO_CarPaint']);
      if (Array.isArray(mesh.material)) {
        mesh.material = mesh.material.map((m) => {
          if (paintNames.has(m.name)) {
            const c = track((m as THREE.MeshStandardMaterial).clone());
            c.color.setHex(paintHex);
            return c;
          }
          return m;
        });
      } else if (mesh.material && paintNames.has(mesh.material.name)) {
        const c = track((mesh.material as THREE.MeshStandardMaterial).clone());
        c.color.setHex(paintHex);
        mesh.material = c;
      }
    });
    carGroup.add(body);

    const wxSpec = spec?.wheelX ?? 0.715;
    const zF = spec?.wheelZFront ?? 1.28;
    const zR = spec?.wheelZRear ?? -1.28;
    const ay = spec?.axleY ?? 0.31;

    for (const [wx, wz] of [
      [wxSpec, zF],
      [-wxSpec, zF],
      [wxSpec, zR],
      [-wxSpec, zR],
    ]) {
      const wheelWrap = new THREE.Group();
      wheelWrap.position.set(wx, ay, wz);
      if (wx < 0) wheelWrap.rotation.y = Math.PI;
      wheelWrap.add(assets.cloneStatic(wheelAsset));
      carGroup.add(wheelWrap);
    }

    const contactShadow = new THREE.Mesh(shadowGeo, shadowMat);
    contactShadow.position.y = 0.009;
    carGroup.add(contactShadow);

    carGroup.position.set(spot.x, 0.025, spot.z);
    carGroup.rotation.y = spot.yaw;
    group.add(carGroup);

    const cw = spec?.width ?? 1.85;
    const ch = spec?.height ?? 1.32;
    const cl = spec?.length ?? 4.35;
    tmpQuat.setFromAxisAngle(up, spot.yaw);
    world.createCollider(
      rapier.ColliderDesc.cuboid(cw * 0.5, ch * 0.5, cl * 0.5)
        .setTranslation(spot.x, ch * 0.5 + 0.02, spot.z)
        .setRotation({ x: tmpQuat.x, y: tmpQuat.y, z: tmpQuat.z, w: tmpQuat.w })
        .setCollisionGroups(propGroup),
      staticBody
    );
  });
}

/** Places instanced cast-iron manhole discs along roads and storm drain grates along road curbs. */
function addRoadDrainage(group: THREE.Group, track: ResourceTracker): void {
  const manholePos: Vec2[] = [];
  const drainPos: Array<{ x: number; z: number; rotY: number }> = [];

  for (const coord of ROAD_COORDS) {
    for (let along = -205; along <= 205; along += 34) {
      if (ROAD_COORDS.some((c) => Math.abs(along - c) < 12.5)) continue;
      // N-S roads
      if (!isNearPlaza(coord + 1.8, along, 35.5)) {
        manholePos.push({ x: coord + 1.8, z: along });
      }
      // E-W roads
      if (!isNearPlaza(along, coord - 1.8, 35.5)) {
        manholePos.push({ x: along, z: coord - 1.8 });
      }
    }

    for (let along = -196; along <= 196; along += 38) {
      if (ROAD_COORDS.some((c) => Math.abs(along - c) < 13.5)) continue;
      for (const side of [-1, 1]) {
        const curbOff = side * (ROAD_WIDTH * 0.5 - 0.42);
        if (!isNearPlaza(coord + curbOff, along, 35.5)) {
          drainPos.push({ x: coord + curbOff, z: along, rotY: 0 });
        }
        if (!isNearPlaza(along, coord + curbOff, 35.5)) {
          drainPos.push({ x: along, z: coord + curbOff, rotY: Math.PI * 0.5 });
        }
      }
    }
  }

  const m4 = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  const up = new THREE.Vector3(0, 1, 0);
  const s1 = new THREE.Vector3(1, 1, 1);
  const pos = new THREE.Vector3();

  if (manholePos.length > 0) {
    const mhTex = createManholeTextures(track);
    const mhGeo = track(new THREE.CylinderGeometry(0.42, 0.42, 0.018, 14));
    const mhMat = track(
      new THREE.MeshStandardMaterial({
        map: mhTex.map,
        bumpMap: mhTex.bump,
        bumpScale: 0.02,
        roughness: 0.56,
        metalness: 0.58,
      })
    );
    const mhInst = track(new THREE.InstancedMesh(mhGeo, mhMat, manholePos.length));
    mhInst.receiveShadow = true;
    manholePos.forEach((p, idx) => {
      m4.makeTranslation(p.x, 0.028, p.z);
      mhInst.setMatrixAt(idx, m4);
    });
    mhInst.instanceMatrix.needsUpdate = true;
    group.add(mhInst);
  }

  if (drainPos.length > 0) {
    const drainGeo = track(new THREE.BoxGeometry(0.54, 0.02, 0.86));
    const drainMat = track(
      new THREE.MeshStandardMaterial({
        map: createDrainGrateTexture(track),
        roughness: 0.62,
        metalness: 0.52,
      })
    );
    const drainInst = track(new THREE.InstancedMesh(drainGeo, drainMat, drainPos.length));
    drainInst.receiveShadow = true;
    drainPos.forEach((p, idx) => {
      q.setFromAxisAngle(up, p.rotY);
      m4.compose(pos.set(p.x, 0.026, p.z), q, s1);
      drainInst.setMatrixAt(idx, m4);
    });
    drainInst.instanceMatrix.needsUpdate = true;
    group.add(drainInst);
  }
}

/**
 * Adds instanced bollards, planter boxes, courtyard/planter shrubs, service dumpsters,
 * and parked commuter bicycles near storefronts.
 */
function addStreetFurnitureClutter(
  physics: PhysicsWorld,
  staticBody: RAPIER.RigidBody,
  group: THREE.Group,
  buildingBoxes: BuildingAABB[],
  courtyardShrubs: Array<{ x: number; z: number; scale: number; colorIdx: number }>,
  track: ResourceTracker,
  skipBlocks?: Set<string>
): void {
  const { rapier, world } = physics;
  const propGroup = packCollisionGroups(CollisionBits.PROP, WORLD_SOLID_MASK);
  const m4 = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  const up = new THREE.Vector3(0, 1, 0);
  const pos = new THREE.Vector3();
  const scaleV = new THREE.Vector3();
  const s1 = new THREE.Vector3(1, 1, 1);

  // 1. Yellow-black hazard bollards near plaza crosswalks & busy commercial corners
  const bollardPos: Vec2[] = [];
  for (let z = -47; z <= -33; z += 3.5) {
    if (Math.abs(z + 40) < 2.2) continue; // Keep plaza pedestrian crossing open
    bollardPos.push({ x: -11.6, z });
  }
  for (const [bx, bz] of [
    [-11.5, -13.5],
    [-11.5, -66.5],
    [11.5, -66.5],
    [11.5, -13.5],
    [11.5, 13.5],
    [11.5, 66.5],
    [-11.5, 13.5],
    [-11.5, 66.5],
    [-68.5, -13.5],
    [-68.5, -66.5],
    [68.5, 13.5],
    [68.5, 66.5],
  ]) {
    if (!isNearBusStopOrPickup(bx, bz, 5.5)) {
      bollardPos.push({ x: bx, z: bz });
    }
  }

  if (bollardPos.length > 0) {
    const bolGeo = track(new THREE.CylinderGeometry(0.11, 0.12, 0.88, 10));
    const bolMat = track(
      new THREE.MeshStandardMaterial({
        map: createHazardBollardTexture(track),
        roughness: 0.55,
        metalness: 0.18,
      })
    );
    const bolInst = track(new THREE.InstancedMesh(bolGeo, bolMat, bollardPos.length));
    bolInst.castShadow = true;
    bolInst.receiveShadow = true;
    bollardPos.forEach((p, idx) => {
      m4.makeTranslation(p.x, 0.42, p.z);
      bolInst.setMatrixAt(idx, m4);
    });
    bolInst.instanceMatrix.needsUpdate = true;
    group.add(bolInst);
  }

  // 2. Concrete street planter boxes + shrubs along major sidewalks
  const planters: Array<{ x: number; z: number; rotY: number }> = [];
  for (const [px, pz, ry] of [
    [11.4, -48, 0],
    [11.4, -30, 0],
    [11.4, 30, 0],
    [11.4, 48, 0],
    [-11.4, 32, 0],
    [-11.4, 48, 0],
    [-68.6, 30, 0],
    [-68.6, 50, 0],
    [68.6, -50, 0],
    [68.6, -30, 0],
    [-48, 11.4, Math.PI * 0.5],
    [-28, 11.4, Math.PI * 0.5],
    [28, 11.4, Math.PI * 0.5],
    [48, 11.4, Math.PI * 0.5],
    [-48, -68.6, Math.PI * 0.5],
    [28, -11.4, Math.PI * 0.5],
  ]) {
    if (
      !overlapsAnyBuilding(px, pz, 1.0, 1.0, buildingBoxes, 0.5) &&
      !isNearBusStopOrPickup(px, pz, 6.0)
    ) {
      planters.push({ x: px, z: pz, rotY: ry });
    }
  }

  if (planters.length > 0) {
    const boxGeo = track(new THREE.BoxGeometry(0.76, 0.46, 1.75));
    const boxMat = track(new THREE.MeshStandardMaterial({ color: 0x9b968d, roughness: 0.86 }));
    const soilGeo = track(new THREE.BoxGeometry(0.62, 0.08, 1.6));
    const soilMat = track(new THREE.MeshStandardMaterial({ color: 0x35271b, roughness: 0.96 }));

    const boxInst = track(new THREE.InstancedMesh(boxGeo, boxMat, planters.length));
    const soilInst = track(new THREE.InstancedMesh(soilGeo, soilMat, planters.length));
    boxInst.castShadow = true;
    boxInst.receiveShadow = true;

    planters.forEach((p, idx) => {
      q.setFromAxisAngle(up, p.rotY);
      m4.compose(pos.set(p.x, 0.25, p.z), q, s1);
      boxInst.setMatrixAt(idx, m4);
      m4.compose(pos.set(p.x, 0.47, p.z), q, s1);
      soilInst.setMatrixAt(idx, m4);
    });
    boxInst.instanceMatrix.needsUpdate = true;
    soilInst.instanceMatrix.needsUpdate = true;
    group.add(boxInst, soilInst);
  }

  // 3. Instanced shrubs (courtyard corners + planter boxes)
  const allShrubs: Array<{ x: number; y: number; z: number; scale: number; colorIdx: number }> = [
    ...courtyardShrubs.map((s) => ({ x: s.x, y: 0.42, z: s.z, scale: s.scale, colorIdx: s.colorIdx })),
    ...planters.map((p, i) => ({ x: p.x, y: 0.68, z: p.z, scale: 0.54, colorIdx: i % 3 })),
  ];

  if (allShrubs.length > 0) {
    const shrubGeo = track(new THREE.IcosahedronGeometry(0.7, 1));
    const shrubMat = track(new THREE.MeshStandardMaterial({ roughness: 0.92, flatShading: true }));
    const shrubColors = [new THREE.Color(0x365b29), new THREE.Color(0x4a7635), new THREE.Color(0x5c8a3e)];
    // 3 overlapping lobes per shrub for natural organic silhouette
    const shrubInst = track(new THREE.InstancedMesh(shrubGeo, shrubMat, allShrubs.length * 3));
    shrubInst.castShadow = true;
    shrubInst.receiveShadow = true;

    let sIdx = 0;
    allShrubs.forEach((sh, i) => {
      const col = shrubColors[sh.colorIdx % shrubColors.length];
      for (let lobe = 0; lobe < 3; lobe++) {
        const ang = lobe * 2.1 + i;
        const offR = lobe === 0 ? 0 : 0.34 * sh.scale;
        const sc = sh.scale * (lobe === 0 ? 1.0 : 0.78);
        m4.compose(
          pos.set(sh.x + Math.cos(ang) * offR, sh.y + (lobe === 0 ? 0.1 : 0), sh.z + Math.sin(ang) * offR),
          q.setFromAxisAngle(up, ang),
          scaleV.set(sc * 1.15, sc * 0.85, sc * 1.15)
        );
        shrubInst.setMatrixAt(sIdx, m4);
        shrubInst.setColorAt(sIdx, col);
        sIdx++;
      }
    });
    shrubInst.instanceMatrix.needsUpdate = true;
    if (shrubInst.instanceColor) shrubInst.instanceColor.needsUpdate = true;
    group.add(shrubInst);
  }

  // 4. Dark green metal dumpsters tucked behind/beside service corners of blocks
  const dumpsters: Array<{ x: number; z: number; rotY: number }> = [];
  for (const cx of BLOCK_CENTERS) {
    for (const cz of BLOCK_CENTERS) {
      if (cx === -40 && cz === -40) continue;
      if (skipBlocks?.has(`${cx},${cz}`)) continue;
      for (const [ox, oz, ry] of [
        [-25.5, -13.0, 0],
        [25.5, 13.0, Math.PI],
      ]) {
        const dx = cx + ox;
        const dz = cz + oz;
        if (!overlapsAnyBuilding(dx, dz, 1.3, 1.0, buildingBoxes, 0.35) && !isNearBusStopOrPickup(dx, dz, 6.0)) {
          dumpsters.push({ x: dx, z: dz, rotY: ry });
          break;
        }
      }
    }
  }

  if (dumpsters.length > 0) {
    const dumpBodyGeo = track(new THREE.BoxGeometry(1.9, 1.15, 1.25));
    const dumpBodyMat = track(new THREE.MeshStandardMaterial({ color: 0x263f2d, roughness: 0.72, metalness: 0.25 }));
    const dumpLidGeo = track(new THREE.BoxGeometry(1.96, 0.12, 1.32));
    const dumpLidMat = track(new THREE.MeshStandardMaterial({ color: 0x1a1e22, roughness: 0.85, metalness: 0.1 }));

    const bodyInst = track(new THREE.InstancedMesh(dumpBodyGeo, dumpBodyMat, dumpsters.length));
    const lidInst = track(new THREE.InstancedMesh(dumpLidGeo, dumpLidMat, dumpsters.length));
    bodyInst.castShadow = true;
    bodyInst.receiveShadow = true;
    lidInst.castShadow = true;

    dumpsters.forEach((d, idx) => {
      q.setFromAxisAngle(up, d.rotY);
      m4.compose(pos.set(d.x, 0.62, d.z), q, s1);
      bodyInst.setMatrixAt(idx, m4);
      m4.compose(pos.set(d.x, 1.24, d.z), q, s1);
      lidInst.setMatrixAt(idx, m4);

      world.createCollider(
        rapier.ColliderDesc.cuboid(0.98, 0.64, 0.66)
          .setTranslation(d.x, 0.64, d.z)
          .setRotation({ x: q.x, y: q.y, z: q.z, w: q.w })
          .setCollisionGroups(propGroup),
        staticBody
      );
    });
    bodyInst.instanceMatrix.needsUpdate = true;
    lidInst.instanceMatrix.needsUpdate = true;
    group.add(bodyInst, lidInst);
  }

  // 5. Low-poly instanced bicycles / e-scooters parked neatly near commercial shopfronts
  const bikes: Array<{ x: number; z: number; rotY: number; color: number }> = [];
  const bikeColors = [0x2a7b8c, 0xc83e2b, 0xedb424, 0xc4c9ce, 0x2c4b75];
  const bikeCandidates: Array<[number, number, number]> = [
    [11.4, -54, 0.12],
    [11.4, -52.2, -0.08],
    [11.4, 34, 0.05],
    [11.4, 35.8, 0.15],
    [-11.4, 36, -0.1],
    [-11.4, 37.8, 0.08],
    [-11.4, -22, 0.04],
    [68.6, 36, -0.12],
    [68.6, 37.9, 0.07],
    [91.4, 34, 0.1],
    [91.4, 35.8, -0.05],
    [-91.4, -34, 0.06],
    [-91.4, -35.8, -0.12],
    [-46, 11.4, Math.PI * 0.5 + 0.08],
    [-44.2, 11.4, Math.PI * 0.5 - 0.1],
    [34, 11.4, Math.PI * 0.5 + 0.05],
    [35.8, 11.4, Math.PI * 0.5 - 0.06],
    [-34, -68.6, Math.PI * 0.5 + 0.04],
    [34, -11.4, Math.PI * 0.5 - 0.08],
    [35.8, -11.4, Math.PI * 0.5 + 0.1],
  ];
  bikeCandidates.forEach(([bx, bz, ry], idx) => {
    if (!overlapsAnyBuilding(bx, bz, 0.6, 0.6, buildingBoxes, 0.4) && !isNearBusStopOrPickup(bx, bz, 5.5)) {
      bikes.push({ x: bx, z: bz, rotY: ry, color: bikeColors[idx % bikeColors.length] });
    }
  });

  if (bikes.length > 0) {
    const wheelGeo = track(new THREE.TorusGeometry(0.28, 0.035, 6, 12));
    wheelGeo.rotateY(Math.PI * 0.5);
    const tireMat = track(new THREE.MeshStandardMaterial({ color: 0x1a1d21, roughness: 0.88 }));
    const frameGeo = track(new THREE.BoxGeometry(0.05, 0.42, 0.95));
    const frameMat = track(new THREE.MeshStandardMaterial({ roughness: 0.45, metalness: 0.45 }));
    const barGeo = track(new THREE.BoxGeometry(0.46, 0.05, 0.05));

    const wheelInst = track(new THREE.InstancedMesh(wheelGeo, tireMat, bikes.length * 2));
    const frameInst = track(new THREE.InstancedMesh(frameGeo, frameMat, bikes.length));
    const barInst = track(new THREE.InstancedMesh(barGeo, tireMat, bikes.length));
    wheelInst.castShadow = true;
    frameInst.castShadow = true;

    const col = new THREE.Color();
    const localVec = new THREE.Vector3();

    bikes.forEach((b, idx) => {
      q.setFromAxisAngle(up, b.rotY);

      for (let w = 0; w < 2; w++) {
        localVec.set(0, 0.36, w === 0 ? 0.46 : -0.46).applyQuaternion(q);
        m4.compose(pos.set(b.x + localVec.x, localVec.y, b.z + localVec.z), q, s1);
        wheelInst.setMatrixAt(idx * 2 + w, m4);
      }

      localVec.set(0, 0.62, 0).applyQuaternion(q);
      m4.compose(pos.set(b.x + localVec.x, localVec.y, b.z + localVec.z), q, s1);
      frameInst.setMatrixAt(idx, m4);
      frameInst.setColorAt(idx, col.setHex(b.color));

      localVec.set(0, 0.94, 0.34).applyQuaternion(q);
      m4.compose(pos.set(b.x + localVec.x, localVec.y, b.z + localVec.z), q, s1);
      barInst.setMatrixAt(idx, m4);
    });

    wheelInst.instanceMatrix.needsUpdate = true;
    frameInst.instanceMatrix.needsUpdate = true;
    if (frameInst.instanceColor) frameInst.instanceColor.needsUpdate = true;
    barInst.instanceMatrix.needsUpdate = true;
    group.add(wheelInst, frameInst, barInst);
  }
}

/**
 * Adds slim Rapier static colliders (CollisionBits.PROP) for roadside streetlights,
 * traffic signal poles, bus stops, and central-corridor trees so vehicles collide cleanly.
 */
function addCityPropColliders(
  physics: PhysicsWorld,
  staticBody: RAPIER.RigidBody,
  lampPositions: Vec2[],
  centralTrees: Vec2[]
): void {
  const { rapier, world } = physics;
  const propGroup = packCollisionGroups(CollisionBits.PROP, WORLD_SOLID_MASK);

  for (const lamp of lampPositions) {
    world.createCollider(
      rapier.ColliderDesc.cylinder(2.6, 0.22)
        .setTranslation(lamp.x, 2.6, lamp.z)
        .setCollisionGroups(propGroup),
      staticBody
    );
  }

  for (const rx of ROAD_COORDS) {
    for (const rz of ROAD_COORDS) {
      if (Math.abs(rx) <= 80 && Math.abs(rz) <= 80) {
        const px = rx + ROAD_WIDTH * 0.5 + 1.2;
        const pz = rz + ROAD_WIDTH * 0.5 + 1.2;
        world.createCollider(
          rapier.ColliderDesc.cylinder(2.6, 0.22)
            .setTranslation(px, 2.6, pz)
            .setCollisionGroups(propGroup),
          staticBody
        );
      }
    }
  }

  for (const [bx, bz, rotY] of BUS_STOP_PLACEMENTS) {
    const rotated90 = Math.abs(Math.sin(rotY)) > 0.7;
    const hx = rotated90 ? 0.85 : 2.2;
    const hz = rotated90 ? 2.2 : 0.85;
    world.createCollider(
      rapier.ColliderDesc.cuboid(hx, 1.35, hz)
        .setTranslation(bx, 1.35, bz)
        .setCollisionGroups(propGroup),
      staticBody
    );
  }

  for (const tree of centralTrees) {
    world.createCollider(
      rapier.ColliderDesc.cylinder(2.0, 0.36)
        .setTranslation(tree.x, 2.0, tree.z)
        .setCollisionGroups(propGroup),
      staticBody
    );
  }
}

/**
 * Builds Hegang's urban clutter layer: courtyard stone aprons & framed lawns, utility poles
 * with sagging overhead wires, parked static vehicles, drainage grates, street furniture,
 * prop physics colliders, and a dynamic pool of 4 warm streetlamp PointLights.
 */
export function buildUrbanClutter(
  physics: PhysicsWorld,
  group: THREE.Group,
  assets: GameAssets,
  track: ResourceTracker,
  opts?: UrbanClutterOptions
): UrbanClutterResult {
  const { rapier, world } = physics;
  const staticBody = world.createRigidBody(rapier.RigidBodyDesc.fixed());

  const buildingBoxes = computeBuildingAABBs(assets);
  const lampPositions = collectStreetlampPositions();
  const centralTrees = collectCentralTreePositions();

  const courtyardShrubs = addCourtyardApronsAndLawns(group, track, buildingBoxes, opts?.skipCourtyardBlocks);
  addUtilityPolesAndWires(physics, staticBody, group, track);
  addParkedCars(physics, staticBody, group, assets, track);
  addRoadDrainage(group, track);
  addStreetFurnitureClutter(physics, staticBody, group, buildingBoxes, courtyardShrubs, track, opts?.skipCourtyardBlocks);
  addCityPropColliders(physics, staticBody, lampPositions, centralTrees);

  // Pool of 4 warm PointLights dynamically tracking the 4 closest streetlights around the player
  const lightPool = Array.from({ length: 4 }, () => {
    const light = new THREE.PointLight(0xffbe73, 0, 26, 1.6);
    light.castShadow = false;
    group.add(light);
    return { light, lampIndex: -1 };
  });

  const nearestIndices: number[] = [-1, -1, -1, -1];
  const nearestDists: number[] = [Infinity, Infinity, Infinity, Infinity];

  const update = (dt: number, playerX: number, playerZ: number, nightFactor: number): void => {
    const clampedNight = THREE.MathUtils.clamp(nightFactor, 0, 1);
    const targetIntensity = clampedNight * 16;

    if (lampPositions.length === 0 || targetIntensity <= 0.02) {
      for (const slot of lightPool) {
        slot.light.intensity = 0;
      }
      return;
    }

    nearestIndices.fill(-1);
    nearestDists.fill(Infinity);

    for (let i = 0; i < lampPositions.length; i++) {
      const lp = lampPositions[i];
      const dx = lp.x - playerX;
      const dz = lp.z - playerZ;
      const d2 = dx * dx + dz * dz;
      if (d2 >= nearestDists[3]) continue;

      let insertAt = 3;
      while (insertAt > 0 && d2 < nearestDists[insertAt - 1]) {
        nearestDists[insertAt] = nearestDists[insertAt - 1];
        nearestIndices[insertAt] = nearestIndices[insertAt - 1];
        insertAt--;
      }
      nearestDists[insertAt] = d2;
      nearestIndices[insertAt] = i;
    }

    // Keep stable slot assignments for lamps still in top-4 to avoid popping while driving
    const usedLamps = new Set<number>();
    const openSlots: number[] = [];
    for (let s = 0; s < 4; s++) {
      const idx = lightPool[s].lampIndex;
      if (idx !== -1 && nearestIndices.includes(idx)) {
        usedLamps.add(idx);
      } else {
        openSlots.push(s);
      }
    }

    let openCursor = 0;
    for (const targetLampIdx of nearestIndices) {
      if (targetLampIdx === -1 || usedLamps.has(targetLampIdx)) continue;
      if (openCursor >= openSlots.length) break;
      const slot = lightPool[openSlots[openCursor++]];
      const lp = lampPositions[targetLampIdx];
      slot.lampIndex = targetLampIdx;
      slot.light.position.set(lp.x, 4.8, lp.z);
      slot.light.intensity = 0;
    }

    const blend = 1 - Math.exp(-Math.max(0, dt) * 8);
    for (const slot of lightPool) {
      slot.light.intensity = THREE.MathUtils.lerp(slot.light.intensity, targetIntensity, blend);
    }
  };

  const dispose = (): void => {
    for (const slot of lightPool) {
      group.remove(slot.light);
      slot.light.dispose();
    }
  };

  return { update, dispose };
}
