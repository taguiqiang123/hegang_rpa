import * as THREE from 'three';
import type RAPIER from '@dimforge/rapier3d-compat';
import type { GameAssets } from '../core/AssetLoader';
import { CollisionBits, WORLD_SOLID_MASK, packCollisionGroups } from '../physics/CollisionGroups';
import type { PhysicsWorld } from '../physics/PhysicsWorld';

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

    const carLoops: Array<{ pts: Array<{ x: number; z: number }>; color: number; speed: number }> = [
      {
        pts: [
          { x: -83.4, z: -83.4 },
          { x: -83.4, z: 76.6 },
          { x: 76.6, z: 76.6 },
          { x: 76.6, z: -83.4 },
        ],
        color: 0x7c1f24,
        speed: 10.5,
      },
      {
        pts: [
          { x: 83.4, z: 83.4 },
          { x: 83.4, z: -76.6 },
          { x: -76.6, z: -76.6 },
          { x: -76.6, z: 83.4 },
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
          { x: -3.4, z: -156.6 },
          { x: -3.4, z: 156.6 },
          { x: 156.6, z: 156.6 },
          { x: 156.6, z: -156.6 },
        ],
        color: 0x1f242b,
        speed: 10.8,
      },
      {
        pts: [
          { x: -163.4, z: -163.4 },
          { x: -163.4, z: 156.6 },
          { x: -83.4, z: 156.6 },
          { x: -83.4, z: -163.4 },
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
          if (Array.isArray(m.material)) {
            m.material = m.material.map((mat) => {
              if (mat.name === 'CarPaint') {
                const cloned = (mat as THREE.MeshStandardMaterial).clone();
                cloned.color.setHex(paintHex);
                this.disposables.push(cloned);
                return cloned;
              }
              return mat;
            });
          } else if (m.material.name === 'CarPaint') {
            const cloned = (m.material as THREE.MeshStandardMaterial).clone();
            cloned.color.setHex(paintHex);
            this.disposables.push(cloned);
            m.material = cloned;
          }
        });
        carGroup.add(sedanModel);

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
          flip.add(assets.cloneStatic(wheelAsset));
          spin.add(flip);
          carGroup.add(spin);
          wheels.push(spin);
        }

        carGroup.position.set(p.x, 0, p.z);
        carGroup.rotation.y = yaw;
        scene.add(carGroup);

        const cw = spec?.width ?? 1.85;
        const ch = spec?.height ?? 1.30;
        const cl = spec?.length ?? 4.35;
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

    // Spawn 16 real ReadyPlayerMe human pedestrians with Motion-Capture Walk/Idle animations
    const sidewalkLoops = [
      [
        { x: -71, z: -71 },
        { x: -71, z: -9 },
        { x: -9, z: -9 },
        { x: -9, z: -71 },
      ],
      [
        { x: 9, z: -71 },
        { x: 9, z: -9 },
        { x: 71, z: -9 },
        { x: 71, z: -71 },
      ],
      [
        { x: 9, z: 9 },
        { x: 9, z: 71 },
        { x: 71, z: 71 },
        { x: 71, z: 9 },
      ],
      [
        { x: -71, z: 9 },
        { x: -71, z: 71 },
        { x: -9, z: 71 },
        { x: -9, z: 9 },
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

      let blocked = false;
      const pDx = playerX - pos.x;
      const pDz = playerZ - pos.z;
      const pDist = Math.hypot(pDx, pDz);
      if (pDist < 10.5) {
        const dot = (pDx * dirX + pDz * dirZ) / Math.max(0.01, pDist);
        if (dot > 0.72) blocked = true;
      }

      if (!blocked) {
        for (let j = 0; j < this.cars.length; j++) {
          if (i === j) continue;
          const otherPos = this.cars[j].body.translation();
          const odx = otherPos.x - pos.x;
          const odz = otherPos.z - pos.z;
          const odist = Math.hypot(odx, odz);
          if (odist < 9.5) {
            const dot = (odx * dirX + odz * dirZ) / Math.max(0.01, odist);
            if (dot > 0.75) {
              blocked = true;
              break;
            }
          }
        }
      }

      if (!blocked) {
        const movingNS = Math.abs(dirZ) > Math.abs(dirX);
        const greenForMe = movingNS ? this.nsGreen : !this.nsGreen;
        if (!greenForMe) {
          for (const tl of this.trafficLights) {
            const tdx = tl.x - pos.x;
            const tdz = tl.z - pos.z;
            const tdist = Math.hypot(tdx, tdz);
            if (tdist > 8 && tdist < 14) {
              const dot = (tdx * dirX + tdz * dirZ) / tdist;
              if (dot > 0.85) {
                blocked = true;
                break;
              }
            }
          }
        }
      }

      const desiredSpeed = blocked ? 0 : car.maxSpeed;
      car.speed += (desiredSpeed - car.speed) * Math.min(1, dt * (blocked ? 7 : 2.8));
      car.wheelAngle += (car.speed / 0.34) * dt;

      const nx = pos.x + Math.sin(car.yaw) * car.speed * dt;
      const nz = pos.z + Math.cos(car.yaw) * car.speed * dt;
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
      const dx = target.x - ped.x;
      const dz = target.z - ped.z;
      const dist = Math.hypot(dx, dz);
      if (dist < 1.2) {
        ped.wpIdx = (ped.wpIdx + 1) % ped.waypoints.length;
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
      if (!nearPlayer && dist > 0.05) {
        const dirX = dx / dist;
        const dirZ = dz / dist;
        ped.x += dirX * ped.speed * dt;
        ped.z += dirZ * ped.speed * dt;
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

  /** 停止行人动画并回收独立车漆。 */
  dispose(): void {
    for (const ped of this.peds) {
      ped.mixer.stopAllAction();
    }
    for (const d of this.disposables) {
      d.dispose();
    }
  }
}
