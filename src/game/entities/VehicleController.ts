import * as THREE from 'three';
import type RAPIER from '@dimforge/rapier3d-compat';
import type { GameAssets } from '../core/AssetLoader';
import {
  CollisionBits,
  VEHICLE_RAY_FILTER,
  WORLD_SOLID_MASK,
  packCollisionGroups,
} from '../physics/CollisionGroups';
import type { PhysicsWorld } from '../physics/PhysicsWorld';

export interface VehiclePreset {
  id: string;
  name: string;
  kind: 'taxi' | 'van';
  mass: number;
  engineForce: number;
  maxSpeedMs: number;
  brakeForce: number;
  width: number;
  height: number;
  length: number;
  wheelX: number;
  wheelZ: number;
  wheelRadius: number;
  suspensionRest: number;
}

export const VEHICLE_PRESETS: Record<'taxi' | 'van', VehiclePreset> = {
  taxi: {
    id: 'veh-taxi',
    name: '鹤岗红黄出租车 (黑H·88612)',
    kind: 'taxi',
    mass: 1320,
    engineForce: 5200,
    maxSpeedMs: 32,
    brakeForce: 64,
    width: 1.88,
    height: 1.32,
    length: 4.28,
    wheelX: 0.712,
    wheelZ: 1.244,
    wheelRadius: 0.307,
    suspensionRest: 0.36,
  },
  van: {
    id: 'veh-van',
    name: '东北雪地奥迪越野 SUV',
    kind: 'van',
    mass: 1580,
    engineForce: 5900,
    maxSpeedMs: 30,
    brakeForce: 68,
    width: 1.96,
    height: 1.62,
    length: 4.42,
    wheelX: 0.757,
    wheelZ: 1.327,
    wheelRadius: 0.36,
    suspensionRest: 0.38,
  },
};

export class VehicleController {
  public readonly id: string;
  public readonly name: string;
  public readonly preset: VehiclePreset;
  public readonly group = new THREE.Group();
  public readonly chassisBody: RAPIER.RigidBody;
  public readonly chassisCollider: RAPIER.Collider;
  public readonly controller: RAPIER.DynamicRayCastVehicleController;

  public speedKmh = 0;
  public signedSpeedMs = 0;
  public throttleNorm = 0;

  private physics: PhysicsWorld;
  private wheelPivots: THREE.Group[] = [];
  private wheelMeshes: THREE.Object3D[] = [];
  private wheelConnectionY: number[] = [];
  private brakeLightMats: THREE.MeshStandardMaterial[] = [];
  private headLightMats: THREE.MeshStandardMaterial[] = [];
  private paint: THREE.MeshStandardMaterial | null = null;
  private taxiSignMat: THREE.MeshStandardMaterial | null = null;
  private spotLights: THREE.SpotLight[] = [];
  private currentSteer = 0;
  private isDriven = false;

  private tmpVecA = new THREE.Vector3();
  private tmpVecB = new THREE.Vector3();
  private tmpQuat = new THREE.Quaternion();
  private tmpEuler = new THREE.Euler(0, 0, 0, 'YXZ');

  /** 按车辆目录匹配模型、轮轴、悬挂及车身物理参数。 */
  constructor(
    physics: PhysicsWorld,
    scene: THREE.Scene,
    assets: GameAssets,
    preset: VehiclePreset,
    spawnX: number,
    spawnZ: number,
    spawnYaw = 0
  ) {
    this.physics = physics;
    this.id = preset.id;
    this.name = preset.name;
    this.preset = preset;

    const { rapier, world } = physics;
    const specKey = preset.kind === 'taxi' ? 'taxi' : 'van';
    const spec = assets.vehicleCatalog[specKey];
    const carWidth = spec?.width ?? preset.width;
    const carLength = spec?.length ?? preset.length;
    const carHeight = spec?.height ?? preset.height;
    const wheelX = spec?.wheelX ?? preset.wheelX;
    const wheelZFront = spec?.wheelZFront ?? preset.wheelZ;
    const wheelZRear = spec?.wheelZRear ?? -preset.wheelZ;
    const wheelRadius = spec?.wheelRadius ?? preset.wheelRadius;
    const axleY = spec?.axleY ?? wheelRadius;
    const halfY = carHeight * 0.5;

    const quat = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), spawnYaw);
    const bodyDesc = rapier.RigidBodyDesc.dynamic()
      .setTranslation(spawnX, 0.85, spawnZ)
      .setRotation({ x: quat.x, y: quat.y, z: quat.z, w: quat.w })
      .setLinearDamping(0.22)
      .setAngularDamping(1.35)
      .setCanSleep(false);

    this.chassisBody = world.createRigidBody(bodyDesc);

    const chassisColDesc = rapier.ColliderDesc.cuboid(carWidth * 0.47, 0.28, carLength * 0.47)
      .setTranslation(0, -0.14, 0)
      .setDensity(preset.mass / (carWidth * 0.56 * carLength))
      .setFriction(0.25)
      .setRestitution(0.08)
      .setCollisionGroups(packCollisionGroups(CollisionBits.VEHICLE, WORLD_SOLID_MASK));
    this.chassisCollider = world.createCollider(chassisColDesc, this.chassisBody);

    const cabinColDesc = rapier.ColliderDesc.cuboid(
      carWidth * 0.42,
      halfY * 0.42,
      carLength * (preset.kind === 'van' ? 0.36 : 0.28)
    )
      .setTranslation(0, 0.42, preset.kind === 'van' ? -0.1 : -0.18)
      .setDensity(0.15)
      .setFriction(0.2)
      .setCollisionGroups(packCollisionGroups(CollisionBits.VEHICLE, WORLD_SOLID_MASK));
    world.createCollider(cabinColDesc, this.chassisBody);

    this.controller = world.createVehicleController(this.chassisBody);
    this.controller.indexUpAxis = 1;
    this.controller.setIndexForwardAxis = 2;

    const connY = -0.04;
    const wheelConfigs = [
      { x: wheelX, y: connY, z: wheelZFront, isFront: true },
      { x: -wheelX, y: connY, z: wheelZFront, isFront: true },
      { x: wheelX, y: connY, z: wheelZRear, isFront: false },
      { x: -wheelX, y: connY, z: wheelZRear, isFront: false },
    ];

    wheelConfigs.forEach((wc, idx) => {
      this.controller.addWheel(
        { x: wc.x, y: wc.y, z: wc.z },
        { x: 0, y: -1, z: 0 },
        { x: -1, y: 0, z: 0 },
        preset.suspensionRest,
        wheelRadius
      );
      this.controller.setWheelSuspensionStiffness(idx, 38);
      this.controller.setWheelSuspensionCompression(idx, 4.8);
      this.controller.setWheelSuspensionRelaxation(idx, 5.4);
      this.controller.setWheelMaxSuspensionTravel(idx, 0.24);
      this.controller.setWheelMaxSuspensionForce(idx, 20000);
      this.controller.setWheelFrictionSlip(idx, wc.isFront ? 2.45 : 2.15);
      this.controller.setWheelSideFrictionStiffness(idx, wc.isFront ? 1.55 : 1.38);
      this.wheelConnectionY.push(wc.y);
    });

    // Attach open-source Blender vehicle body mesh aligned flush to wheel arches
    const bodyModel = assets.cloneStatic(preset.kind === 'taxi' ? assets.taxi : assets.van);
    bodyModel.position.y = connY - preset.suspensionRest * 0.80 - axleY;
    if (preset.kind === 'taxi') this.alignPaint(bodyModel);
    bodyModel.traverse((obj) => {
      const m = obj as THREE.Mesh;
      if (!m.isMesh) return;
      if (m.name.includes('Headlights')) {
        const cloned = (m.material as THREE.MeshStandardMaterial).clone();
        m.material = cloned;
        this.headLightMats.push(cloned);
      } else if (m.name.includes('Taillights')) {
        const cloned = (m.material as THREE.MeshStandardMaterial).clone();
        m.material = cloned;
        this.brakeLightMats.push(cloned);
      } else if (m.name.includes('TaxiSign')) {
        m.material = (m.material as THREE.MeshStandardMaterial).clone();
        this.taxiSignMat = m.material as THREE.MeshStandardMaterial;
      }
    });
    this.group.add(bodyModel);

    // 夜间车灯随车身转向，照亮前方路面。
    for (const sx of [-0.62, 0.62]) {
      const spot = new THREE.SpotLight(0xfff1c9, 0, 44, Math.PI / 4.8, 0.55, 1.3);
      spot.position.set(sx, bodyModel.position.y + 0.72, carLength * 0.47);
      spot.target.position.set(sx * 0.8, -1.5, 18);
      this.group.add(spot);
      this.group.add(spot.target);
      this.spotLights.push(spot);
    }

    // Attach 4 matched open-source alloy wheels (flipped outward on -X side while keeping +X forward spin!)
    const wheelAsset = preset.kind === 'taxi' ? assets.wheel : assets.wheelSuv;
    wheelConfigs.forEach((wc) => {
      const pivot = new THREE.Group();
      pivot.position.set(wc.x, wc.y - preset.suspensionRest, wc.z);
      const spinGroup = new THREE.Group();
      const flipGroup = new THREE.Group();
      if (wc.x < 0) {
        flipGroup.rotation.y = Math.PI;
      }
      flipGroup.add(assets.cloneStatic(wheelAsset));
      spinGroup.add(flipGroup);
      pivot.add(spinGroup);
      this.group.add(pivot);
      this.wheelPivots.push(pivot);
      this.wheelMeshes.push(spinGroup);
    });

    scene.add(this.group);
    this.syncVisual(false);
  }

  /** 按车体局部高度插值两色涂装，消除模型按三角面分色造成的锯齿。 */
  private alignPaint(model: THREE.Group): void {
    const paint = new THREE.MeshStandardMaterial({ metalness: 0.28, roughness: 0.27 });
    const colors = new Uint8Array([255, 170, 24, 255, 176, 26, 30, 255]);
    const map = new THREE.DataTexture(colors, 1, 2);
    map.colorSpace = THREE.SRGBColorSpace;
    map.magFilter = map.minFilter = THREE.LinearFilter;
    map.needsUpdate = true;
    paint.map = map;
    this.paint = paint;
    model.traverse((obj) => {
      if (!(obj instanceof THREE.Mesh) || !['TaxiTopRed', 'TaxiBottomYellow'].includes(obj.material.name)) return;
      const geometry = obj.geometry as THREE.BufferGeometry;
      const vertices = geometry.getAttribute('position');
      const uv = new Float32Array(vertices.count * 2);
      // 两种漆的交界位于模型轮轴上方约 23 厘米，过渡带宽约 1 厘米。
      for (let i = 0; i < vertices.count; i++) uv[i * 2 + 1] = 0.5 + (vertices.getY(i) - 0.54) * 50;
      geometry.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
      obj.material = paint;
    });
  }

  /** 按驾驶状态控制大灯和车辆反馈。 */
  setDriven(driven: boolean): void {
    this.isDriven = driven;
  }

  /** 读取刚体中心坐标作为跟拍与交互位置。 */
  getPosition(out = new THREE.Vector3()): THREE.Vector3 {
    const t = this.chassisBody.translation();
    return out.set(t.x, t.y, t.z);
  }

  /** 将车身姿态转换为水平朝向，供跟拍和小地图使用。 */
  getForwardYaw(): number {
    const r = this.chassisBody.rotation();
    this.tmpQuat.set(r.x, r.y, r.z, r.w);
    this.tmpEuler.setFromQuaternion(this.tmpQuat);
    return this.tmpEuler.y;
  }

  /** 保持水平朝向扶正车身，并消除翻滚速度。 */
  unflip(): void {
    const t = this.chassisBody.translation();
    const yaw = this.getForwardYaw();
    this.tmpQuat.setFromAxisAngle(this.tmpVecA.set(0, 1, 0), yaw);
    this.chassisBody.setTranslation({ x: t.x, y: t.y + 1.0, z: t.z }, true);
    this.chassisBody.setRotation(
      { x: this.tmpQuat.x, y: this.tmpQuat.y, z: this.tmpQuat.z, w: this.tmpQuat.w },
      true
    );
    this.chassisBody.setLinvel({ x: 0, y: 0, z: 0 }, true);
    this.chassisBody.setAngvel({ x: 0, y: 0, z: 0 }, true);
  }

  /** 依次检查两侧、后方和车顶，避免下车时陷入建筑。 */
  findSafeExitPosition(): { x: number; y: number; z: number } {
    const { rapier, world } = this.physics;
    const pos = this.chassisBody.translation();
    const r = this.chassisBody.rotation();
    this.tmpQuat.set(r.x, r.y, r.z, r.w);

    const offsets = [
      new THREE.Vector3(1.85, 0.55, 0),
      new THREE.Vector3(-1.85, 0.55, 0),
      new THREE.Vector3(0, 0.55, -2.9),
      new THREE.Vector3(0, 1.9, 0),
    ];

    const probeShape = new rapier.Capsule(0.42, 0.3);
    const rotId = { x: 0, y: 0, z: 0, w: 1 };

    for (const off of offsets) {
      this.tmpVecB.copy(off).applyQuaternion(this.tmpQuat).add(this.tmpVecA.set(pos.x, pos.y, pos.z));
      const candidate = { x: this.tmpVecB.x, y: Math.max(1.05, this.tmpVecB.y), z: this.tmpVecB.z };
      const hit = world.intersectionWithShape(
        candidate,
        rotId,
        probeShape,
        rapier.QueryFilterFlags.EXCLUDE_SENSORS,
        undefined,
        undefined,
        this.chassisBody
      );
      if (!hit) {
        return candidate;
      }
    }

    return { x: pos.x, y: Math.max(2.2, pos.y + 1.8), z: pos.z };
  }

  /** 按固定时间步计算转向、驱动、手刹和悬挂。 */
  updateFixed(dt: number, throttle: number, steer: number, handbrake: boolean): void {
    const currentSpeed = this.controller.currentVehicleSpeed();
    this.signedSpeedMs = currentSpeed;
    this.speedKmh = Math.round(Math.abs(currentSpeed) * 3.6);
    this.throttleNorm = Math.abs(throttle);

    const speedRatio = Math.min(1, Math.abs(currentSpeed) / this.preset.maxSpeedMs);
    const maxSteer = THREE.MathUtils.lerp(0.56, 0.2, speedRatio);
    const targetSteer = steer * maxSteer;
    this.currentSteer += (targetSteer - this.currentSteer) * Math.min(1, dt * 10);

    const steerAngle = -this.currentSteer;
    this.controller.setWheelSteering(0, steerAngle);
    this.controller.setWheelSteering(1, steerAngle);

    let driveForce = 0;
    let frontBrake = 0;
    let rearBrake = 0;

    if (throttle > 0.05) {
      if (currentSpeed < -1.5) {
        frontBrake = this.preset.brakeForce;
        rearBrake = this.preset.brakeForce;
      } else if (currentSpeed < this.preset.maxSpeedMs) {
        driveForce = this.preset.engineForce * throttle;
      }
    } else if (throttle < -0.05) {
      if (currentSpeed > 1.5) {
        frontBrake = this.preset.brakeForce;
        rearBrake = this.preset.brakeForce;
      } else if (currentSpeed > -11) {
        driveForce = -this.preset.engineForce * 0.65 * Math.abs(throttle);
      }
    } else {
      frontBrake = 1.6;
      rearBrake = 1.6;
    }

    if (handbrake) {
      rearBrake = this.preset.brakeForce * 1.6;
      this.controller.setWheelSideFrictionStiffness(2, 0.55);
      this.controller.setWheelSideFrictionStiffness(3, 0.55);
    } else {
      this.controller.setWheelSideFrictionStiffness(2, 1.38);
      this.controller.setWheelSideFrictionStiffness(3, 1.38);
    }

    if (this.preset.kind === 'taxi') {
      this.controller.setWheelEngineForce(0, driveForce * 0.5);
      this.controller.setWheelEngineForce(1, driveForce * 0.5);
      this.controller.setWheelEngineForce(2, 0);
      this.controller.setWheelEngineForce(3, 0);
    } else {
      for (let i = 0; i < 4; i++) {
        this.controller.setWheelEngineForce(i, driveForce * 0.25);
      }
    }

    this.controller.setWheelBrake(0, frontBrake);
    this.controller.setWheelBrake(1, frontBrake);
    this.controller.setWheelBrake(2, rearBrake);
    this.controller.setWheelBrake(3, rearBrake);

    const braking =
      handbrake || (throttle < -0.05 && currentSpeed > 1.0) || (throttle > 0.05 && currentSpeed < -1.0);
    for (const bm of this.brakeLightMats) {
      bm.emissiveIntensity = braking ? 3.2 : 0.45;
    }

    this.controller.updateVehicle(
      dt,
      this.physics.rapier.QueryFilterFlags.EXCLUDE_SENSORS,
      VEHICLE_RAY_FILTER,
      (col) => col !== this.chassisCollider
    );

    const ang = this.chassisBody.angvel();
    this.chassisBody.setAngvel(
      {
        x: ang.x * 0.94,
        y: ang.y * 0.985,
        z: ang.z * 0.9,
      },
      true
    );
  }

  /** 从物理状态更新车身、轮胎和昼夜灯光。 */
  syncVisual(isNight: boolean): void {
    const t = this.chassisBody.translation();
    const r = this.chassisBody.rotation();
    this.group.position.set(t.x, t.y, t.z);
    this.group.quaternion.set(r.x, r.y, r.z, r.w);

    const headOn = isNight || this.isDriven;
    for (const hm of this.headLightMats) {
      hm.emissiveIntensity = isNight ? 2.6 : this.isDriven ? 1.2 : 0.35;
    }
    if (this.taxiSignMat) {
      this.taxiSignMat.emissiveIntensity = isNight ? 2.2 : 0.7;
    }
    for (const s of this.spotLights) {
      s.intensity = isNight && this.isDriven ? 28 : headOn && isNight ? 10 : 0;
    }

    for (let i = 0; i < 4; i++) {
      const suspLen = this.controller.wheelSuspensionLength(i) ?? this.preset.suspensionRest;
      const steer = this.controller.wheelSteering(i) ?? 0;
      const rot = this.controller.wheelRotation(i) ?? 0;

      this.wheelPivots[i].position.y = this.wheelConnectionY[i] - suspLen;
      this.wheelPivots[i].rotation.y = steer;
      this.wheelMeshes[i].rotation.x = rot;
    }
  }

  /** 移除车辆刚体并释放独占的涂装和灯光材质。 */
  dispose(): void {
    this.physics.world.removeVehicleController(this.controller);
    this.physics.world.removeRigidBody(this.chassisBody);
    for (const bm of this.brakeLightMats) bm.dispose();
    for (const hm of this.headLightMats) hm.dispose();
    this.taxiSignMat?.dispose();
    this.paint?.map?.dispose();
    this.paint?.dispose();
  }
}
