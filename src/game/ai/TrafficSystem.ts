import * as THREE from 'three';
import type RAPIER from '@dimforge/rapier3d-compat';
import type { GameAssets } from '../core/AssetLoader';
import { CollisionBits, WORLD_SOLID_MASK, packCollisionGroups } from '../physics/CollisionGroups';
import type { PhysicsWorld } from '../physics/PhysicsWorld';
import { createContactShadow, createVehicleContactShadow } from '../world/ContactShadows';

interface TrafficCar {
  mesh: THREE.Group;
  wheels: THREE.Object3D[];
  body: RAPIER.RigidBody;
  waypoints: Array<{ x: number; z: number }>;
  wpIdx: number;
  speed: number;
  maxSpeed: number;
  yaw: number;
  wheelAngle: number;
}

interface Pedestrian {
  mesh: THREE.Group;
  mixer: THREE.AnimationMixer;
  walkAction: THREE.AnimationAction;
  idleAction: THREE.AnimationAction;
  waypoints: Array<{ x: number; z: number }>;
  wpIdx: number;
  speed: number;
  x: number;
  z: number;
  yaw: number;
  paused: boolean;
}

/**
 * Upgrades AI traffic CarPaint material to a clearcoat MeshPhysicalMaterial.
 */
function upgradeTrafficPaint(source: THREE.Material, paintHex: number): THREE.MeshPhysicalMaterial {
  const std = source as THREE.MeshStandardMaterial;
  const mat = new THREE.MeshPhysicalMaterial({
    name: std.name,
    color: new THREE.Color(paintHex),
    map: std.map ?? null,
    normalMap: std.normalMap ?? null,
    roughnessMap: std.roughnessMap ?? null,
    metalnessMap: std.metalnessMap ?? null,
    aoMap: std.aoMap ?? null,
    roughness: 0.24,
    metalness: 0.34,
    clearcoat: 0.9,
    clearcoatRoughness: 0.1,
    envMapIntensity: 1.35,
  });
  return mat;
}

export class TrafficSystem {
  public nsGreen = true;
  private lightTimer = 0;

  private cars: TrafficCar[] = [];
  private peds: Pedestrian[] = [];
  private disposables: Array<{ dispose: () => void }> = [];
  private trafficLights: Array<{
    x: number;
    z: number;
    nsMat: THREE.MeshBasicMaterial;
    ewMat: THREE.MeshBasicMaterial;
  }>;

  private tmpQuat = new THREE.Quaternion();
  private tmpAxis = new THREE.Vector3(0, 1, 0);

  /** 按街区道路安排行车环线与人行路线。 */
  constructor(
    physics: PhysicsWorld,
    scene: THREE.Scene,
    assets: GameAssets,
    trafficLights: Array<{ x: number; z: number; nsMat: THREE.MeshBasicMaterial; ewMat: THREE.MeshBasicMaterial }>
  ) {
    this.trafficLights = trafficLights;
    const { rapier, world } = physics;

    // Right-hand traffic loops aligned cleanly to each lane centerline (±3.4m from road center)
    const carLoops: Array<{ pts: Array<{ x: number; z: number }>; color: number; speed: number }> = [
      {
        pts: [
          { x: -83.4, z: -83.4 },
          { x: -83.4, z: 83.4 },
          { x: 83.4, z: 83.4 },
          { x: 83.4, z: -83.4 },
        ],
        color: 0x7c1f24,
        speed: 10.5,
      },
      {
        pts: [
          { x: -76.6, z: 76.6 },
          { x: -76.6, z: -76.6 },
          { x: 76.6, z: -76.6 },
          { x: 76.6, z: 76.6 },
        ],
        color: 0x1e3554,
        speed: 11.2,
      },
      {
        pts: [
          { x: -156.6, z: 3.4 },
          { x: 156.6, z: 3.4 },
          { x: 156.6, z: 76.6 },
          { x: -156.6, z: 76.6 },
        ],
        color: 0xb8bfc7,
        speed: 11.8,
      },
      {
        pts: [
          { x: -3.4, z: -163.4 },
          { x: -3.4, z: 163.4 },
          { x: 163.4, z: 163.4 },
          { x: 163.4, z: -163.4 },
        ],
        color: 0x1f242b,
        speed: 10.8,
      },
      {
        pts: [
          { x: -163.4, z: -163.4 },
          { x: -163.4, z: 163.4 },
          { x: -76.6, z: 163.4 },
          { x: -76.6, z: -163.4 },
        ],
        color: 0x264b3b,
        speed: 10.0,
      },
    ];

    const altColors = [0x919aa6, 0x243447, 0x6e282e, 0xd8dce0, 0x455a64];
    const trafficColGroup = packCollisionGroups(CollisionBits.TRAFFIC, WORLD_SOLID_MASK);

    carLoops.forEach((loop, li) => {
      for (let copy = 0; copy < 2; copy++) {
        const startIdx = (copy * 2) % loop.pts.length;
        const p = loop.pts[startIdx];
        const nextP = loop.pts[(startIdx + 1) % loop.pts.length];
        const yaw = Math.atan2(nextP.x - p.x, nextP.z - p.z);

        const useClassic = (li + copy) % 2 === 0;
        const specKey = useClassic ? 'traffic_sedan' : 'traffic_modern';
        const spec = assets.vehicleCatalog[specKey];
        const bodyAsset = useClassic ? assets.trafficSedan : assets.trafficModern;
        const wheelAsset = useClassic ? assets.wheelE30 : assets.wheel;

        const carGroup = new THREE.Group();
        const sedanModel = assets.cloneStatic(bodyAsset);
        const paintHex = copy === 0 ? loop.color : altColors[(li + copy) % altColors.length];
        sedanModel.traverse((obj) => {
          const m = obj as THREE.Mesh;
          if (!m.isMesh) return;
          m.castShadow = true;
          m.receiveShadow = true;
          if (Array.isArray(m.material)) {
            m.material = m.material.map((mat) => {
              if (mat.name === 'CarPaint') {
                const upgraded = upgradeTrafficPaint(mat, paintHex);
                this.disposables.push(upgraded);
                return upgraded;
              }
              return mat;
            });
          } else if (m.material.name === 'CarPaint') {
            const upgraded = upgradeTrafficPaint(m.material, paintHex);
            this.disposables.push(upgraded);
            m.material = upgraded;
          }
        });
        carGroup.add(sedanModel);

        const cw = spec?.width ?? 1.85;
        const ch = spec?.height ?? 1.30;
        const cl = spec?.length ?? 4.35;

        // Grounded contact shadow beneath each traffic car
        const carShadow = createVehicleContactShadow(cw * 1.12, cl * 1.06);
        carShadow.position.y = 0.04;
        carGroup.add(carShadow);
        this.disposables.push(carShadow.geometry);
        if (Array.isArray(carShadow.material)) {
          for (const mat of carShadow.material) this.disposables.push(mat);
        } else {
          this.disposables.push(carShadow.material);
        }

        const wxSpec = spec?.wheelX ?? 0.715;
        const zF = spec?.wheelZFront ?? 1.30;
        const zR = spec?.wheelZRear ?? -1.30;
        const ay = spec?.axleY ?? 0.31;
        const wheels: THREE.Object3D[] = [];
        for (const [wx, wz] of [
          [wxSpec, zF],
          [-wxSpec, zF],
          [wxSpec, zR],
          [-wxSpec, zR],
        ]) {
          const spin = new THREE.Group();
          spin.position.set(wx, ay, wz);
          const flip = new THREE.Group();
          if (wx < 0) flip.rotation.y = Math.PI;
          const wheelModel = assets.cloneStatic(wheelAsset);
          wheelModel.traverse((obj) => {
            const wm = obj as THREE.Mesh;
            if (wm.isMesh) {
              wm.castShadow = true;
              wm.receiveShadow = true;
            }
          });
          flip.add(wheelModel);
          spin.add(flip);
          carGroup.add(spin);
          wheels.push(spin);
        }

        carGroup.position.set(p.x, 0, p.z);
        carGroup.rotation.y = yaw;
        scene.add(carGroup);

        this.tmpQuat.setFromAxisAngle(this.tmpAxis, yaw);
        const rbDesc = rapier.RigidBodyDesc.kinematicPositionBased()
          .setTranslation(p.x, ch * 0.45, p.z)
          .setRotation({ x: this.tmpQuat.x, y: this.tmpQuat.y, z: this.tmpQuat.z, w: this.tmpQuat.w });
        const rb = world.createRigidBody(rbDesc);
        world.createCollider(
          rapier.ColliderDesc.cuboid(cw * 0.48, ch * 0.42, cl * 0.48).setCollisionGroups(trafficColGroup),
          rb
        );

        this.cars.push({
          mesh: carGroup,
          wheels,
          body: rb,
          waypoints: loop.pts,
          wpIdx: (startIdx + 1) % loop.pts.length,
          speed: loop.speed * 0.8,
          maxSpeed: loop.speed + (li % 2),
          yaw,
          wheelAngle: 0,
        });
      }
    });

    // Spawn 16 ReadyPlayerMe pedestrians along the center of the 3.2m sidewalks (±8.6 / ±71.4), outside ±7.15 guardrails
    const sidewalkLoops = [
      [
        { x: -71.4, z: -71.4 },
        { x: -71.4, z: -8.6 },
        { x: -8.6, z: -8.6 },
        { x: -8.6, z: -71.4 },
      ],
      [
        { x: 8.6, z: -71.4 },
        { x: 8.6, z: -8.6 },
        { x: 71.4, z: -8.6 },
        { x: 71.4, z: -71.4 },
      ],
      [
        { x: 8.6, z: 8.6 },
        { x: 8.6, z: 71.4 },
        { x: 71.4, z: 71.4 },
        { x: 71.4, z: 8.6 },
      ],
      [
        { x: -71.4, z: 8.6 },
        { x: -71.4, z: 71.4 },
        { x: -8.6, z: 71.4 },
        { x: -8.6, z: 8.6 },
      ],
    ];

    for (let i = 0; i < 16; i++) {
      const loop = sidewalkLoops[i % sidewalkLoops.length];
      // 街区与起始边分开取值，避免同一个路口叠出四名相同的行人。
      const side = Math.floor(i / sidewalkLoops.length);
      const idx = (i + side) % loop.length;
      const start = loop[idx];
      const next = loop[(idx + 1) % loop.length];

      const pedDef = assets.pedestrians[(i + side * 3) % assets.pedestrians.length];
      const g = assets.cloneSkinned(pedDef.asset);
      g.traverse((obj) => {
        const pm = obj as THREE.Mesh;
        if (pm.isMesh) {
          pm.castShadow = true;
          pm.receiveShadow = true;
        }
      });

      const pedShadow = createContactShadow(0.42, 0.42, 0.42);
      pedShadow.position.y = 0.02;
      g.add(pedShadow);
      this.disposables.push(pedShadow.geometry);
      if (Array.isArray(pedShadow.material)) {
        for (const mat of pedShadow.material) this.disposables.push(mat);
      } else {
        this.disposables.push(pedShadow.material);
      }

      const progress = 0.12 + ((i * 13) % 17) * 0.045;
      const px = THREE.MathUtils.lerp(start.x, next.x, progress);
      const pz = THREE.MathUtils.lerp(start.z, next.z, progress);
      g.position.set(px, 0.085, pz);
      scene.add(g);

      const mixer = new THREE.AnimationMixer(g);
      const walkClip = pedDef.isFemale ? assets.femaleClips.walk : assets.maleClips.walk;
      const idleClip = pedDef.isFemale ? assets.femaleClips.idle : assets.maleClips.idle;

      const walkAction = mixer.clipAction(walkClip);
      walkAction.setLoop(THREE.LoopRepeat, Infinity);
      walkAction.time = (i * 0.25) % walkClip.duration;
      walkAction.play();

      const idleAction = mixer.clipAction(idleClip);
      idleAction.setLoop(THREE.LoopRepeat, Infinity);

      this.peds.push({
        mesh: g,
        mixer,
        walkAction,
        idleAction,
        waypoints: loop,
        wpIdx: (idx + 1) % loop.length,
        speed: 1.42 + (i % 3) * 0.2,
        x: px,
        z: pz,
        yaw: Math.atan2(next.x - start.x, next.z - start.z),
        paused: false,
      });
    }
  }

  /** 结合红绿灯、前车和玩家位置推进交通与行人。 */
  updateFixed(dt: number, playerX: number, playerZ: number): void {
    this.lightTimer += dt;
    if (this.lightTimer >= 12) {
      this.lightTimer = 0;
      this.nsGreen = !this.nsGreen;
      const nsHex = this.nsGreen ? 0x22ee66 : 0xee3333;
      const ewHex = this.nsGreen ? 0xee3333 : 0x22ee66;
      for (const tl of this.trafficLights) {
        tl.nsMat.color.setHex(nsHex);
        tl.ewMat.color.setHex(ewHex);
      }
    }

    for (let i = 0; i < this.cars.length; i++) {
      const car = this.cars[i];
      const pos = car.body.translation();
      const target = car.waypoints[car.wpIdx];
      const dx = target.x - pos.x;
      const dz = target.z - pos.z;
      const dist = Math.hypot(dx, dz);

      if (dist < 2.2) {
        car.wpIdx = (car.wpIdx + 1) % car.waypoints.length;
      }

      const dirX = dist > 0.01 ? dx / dist : Math.sin(car.yaw);
      const dirZ = dist > 0.01 ? dz / dist : Math.cos(car.yaw);
      const targetYaw = Math.atan2(dirX, dirZ);

      let yawDiff = targetYaw - car.yaw;
      while (yawDiff > Math.PI) yawDiff -= Math.PI * 2;
      while (yawDiff < -Math.PI) yawDiff += Math.PI * 2;
      car.yaw += yawDiff * Math.min(1, dt * 6);

      const fwdX = Math.sin(car.yaw);
      const fwdZ = Math.cos(car.yaw);

      let blocked = false;

      // 1. Yield to player / player vehicle in a tight 16m forward corridor
      const pDx = playerX - pos.x;
      const pDz = playerZ - pos.z;
      const pDist = Math.hypot(pDx, pDz);
      const pAlong = pDx * fwdX + pDz * fwdZ;
      const pLateral = Math.abs(pDx * fwdZ - pDz * fwdX);
      const pDot = pAlong / Math.max(0.01, pDist);
      if (
        (pAlong > 0 && pAlong < 16 && pDot > 0.82 && pLateral < 2.4) ||
        (pDist < 6.2 && pAlong > 0 && pLateral < 2.5)
      ) {
        blocked = true;
      }

      // 2. Yield to other AI vehicles in the forward lane or close emergency bumper zone
      if (!blocked) {
        for (let j = 0; j < this.cars.length; j++) {
          if (i === j) continue;
          const other = this.cars[j];
          const otherPos = other.body.translation();
          const odx = otherPos.x - pos.x;
          const odz = otherPos.z - pos.z;
          const odist = Math.hypot(odx, odz);
          const oAlong = odx * fwdX + odz * fwdZ;
          const oLateral = Math.abs(odx * fwdZ - odz * fwdX);
          const oDot = oAlong / Math.max(0.01, odist);

          if (oAlong > 0 && oAlong < 16 && oDot > 0.82 && oLateral < 2.4) {
            blocked = true;
            break;
          }

          const sameDirDot = fwdX * Math.sin(other.yaw) + fwdZ * Math.cos(other.yaw);
          if (odist < 6.2 && sameDirDot > 0.35 && oAlong > -0.35) {
            blocked = true;
            break;
          }
        }
      }

      // 3. Queue neatly BEFORE intersection zebra crossings on red signals
      if (!blocked) {
        const movingNS = Math.abs(fwdZ) > Math.abs(fwdX);
        const greenForMe = movingNS ? this.nsGreen : !this.nsGreen;
        if (!greenForMe) {
          for (const tl of this.trafficLights) {
            const tdx = tl.x - pos.x;
            const tdz = tl.z - pos.z;
            const tdist = Math.hypot(tdx, tdz);
            if (tdist > 10.5 && tdist < 17.5) {
              const tAlong = tdx * fwdX + tdz * fwdZ;
              const tDot = tAlong / Math.max(0.01, tdist);
              if (tDot > 0.88) {
                blocked = true;
                break;
              }
            }
          }
        }
      }

      const desiredSpeed = blocked ? 0 : car.maxSpeed;
      car.speed += (desiredSpeed - car.speed) * Math.min(1, dt * (blocked ? 11 : 2.8));
      if (blocked && car.speed < 0.22) car.speed = 0;
      car.wheelAngle += (car.speed / 0.32) * dt;

      const nx = pos.x + fwdX * car.speed * dt;
      const nz = pos.z + fwdZ * car.speed * dt;
      this.tmpQuat.setFromAxisAngle(this.tmpAxis, car.yaw);
      car.body.setNextKinematicTranslation({ x: nx, y: 0.65, z: nz });
      car.body.setNextKinematicRotation({
        x: this.tmpQuat.x,
        y: this.tmpQuat.y,
        z: this.tmpQuat.z,
        w: this.tmpQuat.w,
      });
    }

    for (const ped of this.peds) {
      const target = ped.waypoints[ped.wpIdx];
      let dx = target.x - ped.x;
      let dz = target.z - ped.z;
      let dist = Math.hypot(dx, dz);

      // Tight corner threshold prevents diagonal shortcutting across curbs or roadway lanes
      if (dist < 0.25) {
        ped.x = target.x;
        ped.z = target.z;
        ped.wpIdx = (ped.wpIdx + 1) % ped.waypoints.length;
        const nextTarget = ped.waypoints[ped.wpIdx];
        dx = nextTarget.x - ped.x;
        dz = nextTarget.z - ped.z;
        dist = Math.hypot(dx, dz);
      }

      const nearPlayer = Math.hypot(playerX - ped.x, playerZ - ped.z) < 4.5;
      if (nearPlayer !== ped.paused) {
        ped.paused = nearPlayer;
        if (ped.paused) {
          ped.idleAction.reset().play();
          ped.walkAction.crossFadeTo(ped.idleAction, 0.25, true);
        } else {
          ped.walkAction.reset().play();
          ped.idleAction.crossFadeTo(ped.walkAction, 0.25, true);
        }
      }
      if (!nearPlayer && dist > 0.01) {
        const dirX = dx / dist;
        const dirZ = dz / dist;
        const step = Math.min(dist, ped.speed * dt);
        ped.x += dirX * step;
        ped.z += dirZ * step;
        ped.yaw = Math.atan2(dirX, dirZ);
      }
      ped.mesh.position.set(ped.x, 0.085, ped.z);
      ped.mesh.rotation.y = ped.yaw;
    }
  }

  /** 从物理位置更新车轮旋转和行走动画。 */
  syncVisual(dt: number): void {
    for (const car of this.cars) {
      const p = car.body.translation();
      const r = car.body.rotation();
      car.mesh.position.set(p.x, 0, p.z);
      car.mesh.quaternion.set(r.x, r.y, r.z, r.w);
      for (const w of car.wheels) {
        w.rotation.x = car.wheelAngle;
      }
    }
    for (const ped of this.peds) {
      ped.mixer.update(dt);
    }
  }

  /** 停止行人动画并回收独立车漆与接触阴影资源。 */
  dispose(): void {
    for (const ped of this.peds) {
      ped.mixer.stopAllAction();
    }
    for (const d of this.disposables) {
      d.dispose();
    }
  }
}
