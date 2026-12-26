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
import { createVehicleContactShadow } from '../world/ContactShadows';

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

/**
 * Generates a high-resolution Chinese blue license plate CanvasTexture.
 */
function createLicensePlateTexture(plateText: string): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 80;
  const ctx = canvas.getContext('2d')!;

  const grad = ctx.createLinearGradient(0, 0, 0, canvas.height);
  grad.addColorStop(0, '#1458c2');
  grad.addColorStop(0.55, '#0b3f96');
  grad.addColorStop(1, '#072c6b');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, canvas.width, canvas.height);

  // Subtle dark outer edge + crisp white inner border
  ctx.strokeStyle = '#041a42';
  ctx.lineWidth = 4;
  ctx.strokeRect(2, 2, canvas.width - 4, canvas.height - 4);

  ctx.strokeStyle = '#f2f7ff';
  ctx.lineWidth = 3;
  ctx.strokeRect(7, 7, canvas.width - 14, canvas.height - 14);

  // Four plate mounting rivets
  ctx.fillStyle = '#dce8f8';
  for (const [rx, ry] of [
    [62, 13],
    [194, 13],
    [62, 67],
    [194, 67],
  ]) {
    ctx.beginPath();
    ctx.arc(rx, ry, 2.2, 0, Math.PI * 2);
    ctx.fill();
  }

  // Bold license plate characters
  ctx.fillStyle = '#ffffff';
  ctx.shadowColor = 'rgba(0, 12, 36, 0.55)';
  ctx.shadowBlur = 2;
  ctx.shadowOffsetY = 1;
  ctx.font = 'bold 40px "Microsoft YaHei", "SimHei", "PingFang SC", sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(plateText, canvas.width * 0.5, canvas.height * 0.52);

  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 8;
  texture.needsUpdate = true;
  return texture;
}

/**
 * Generates a crisp taxi roof lightbox CanvasTexture ('鹤岗出租 · TAXI').
 */
function createTaxiRoofSignTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 80;
  const ctx = canvas.getContext('2d')!;

  const grad = ctx.createLinearGradient(0, 0, 0, canvas.height);
  grad.addColorStop(0, '#f7e5b2');
  grad.addColorStop(1, '#e8c26b');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, canvas.width, canvas.height);

  ctx.strokeStyle = '#9c1d18';
  ctx.lineWidth = 5;
  ctx.strokeRect(4, 4, canvas.width - 8, canvas.height - 8);

  ctx.fillStyle = '#9c1d18';
  ctx.font = 'bold 34px "Microsoft YaHei", "PingFang SC", sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('鹤岗出租 TAXI', canvas.width * 0.5, canvas.height * 0.52);

  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 8;
  texture.needsUpdate = true;
  return texture;
}

/**
 * Inspects vertex positions and UV coordinates of a plate mesh and flips UVs
 * horizontally or vertically as needed so text always reads upright and
 * left-to-right from a viewer facing along `facingSignZ` (+1 front, -1 rear).
 */
export function ensurePlateReadable(mesh: THREE.Mesh, facingSignZ: 1 | -1): void {
  const geometry = mesh.geometry as THREE.BufferGeometry;
  const posAttr = geometry.getAttribute('position');
  const uvAttr = geometry.getAttribute('uv');
  if (!posAttr || !uvAttr || posAttr.count === 0) return;

  const firstMat = Array.isArray(mesh.material) ? mesh.material[0] : mesh.material;
  const mapTex = (firstMat as THREE.MeshStandardMaterial | undefined)?.map;
  const textureFlipY = mapTex ? mapTex.flipY : true;

  let meanRight = 0;
  let meanY = 0;
  let meanU = 0;
  let meanV = 0;
  let minU = Infinity;
  let maxU = -Infinity;
  let minV = Infinity;
  let maxV = -Infinity;

  for (let i = 0; i < posAttr.count; i++) {
    const sx = posAttr.getX(i) * facingSignZ;
    const y = posAttr.getY(i);
    const u = uvAttr.getX(i);
    const v = uvAttr.getY(i);
    meanRight += sx;
    meanY += y;
    meanU += u;
    meanV += v;
    if (u < minU) minU = u;
    if (u > maxU) maxU = u;
    if (v < minV) minV = v;
    if (v > maxV) maxV = v;
  }

  meanRight /= posAttr.count;
  meanY /= posAttr.count;
  meanU /= posAttr.count;
  meanV /= posAttr.count;

  let covRightU = 0;
  let covYV = 0;
  for (let i = 0; i < posAttr.count; i++) {
    const sx = posAttr.getX(i) * facingSignZ - meanRight;
    const y = posAttr.getY(i) - meanY;
    covRightU += sx * (uvAttr.getX(i) - meanU);
    covYV += y * (uvAttr.getY(i) - meanV);
  }

  const flipU = covRightU < 0;
  const flipV = textureFlipY ? covYV < 0 : covYV > 0;
  if (!flipU && !flipV) return;

  const uSum = minU >= -0.02 && maxU <= 1.02 && Math.abs(minU + maxU - 1) < 0.08 ? 1.0 : minU + maxU;
  const vSum = minV >= -0.02 && maxV <= 1.02 && Math.abs(minV + maxV - 1) < 0.08 ? 1.0 : minV + maxV;

  for (let i = 0; i < uvAttr.count; i++) {
    if (flipU) uvAttr.setX(i, uSum - uvAttr.getX(i));
    if (flipV) uvAttr.setY(i, vSum - uvAttr.getY(i));
  }
  uvAttr.needsUpdate = true;
}

/**
 * Upgrades a source paint material into a GTA-style clearcoat MeshPhysicalMaterial.
 */
function upgradeCarPaintMaterial(source: THREE.Material): THREE.MeshPhysicalMaterial {
  const std = source as THREE.MeshStandardMaterial;
  return new THREE.MeshPhysicalMaterial({
    name: std.name,
    color: std.color ? std.color.clone() : new THREE.Color(0xffffff),
    map: std.map ?? null,
    normalMap: std.normalMap ?? null,
    roughnessMap: std.roughnessMap ?? null,
    metalnessMap: std.metalnessMap ?? null,
    aoMap: std.aoMap ?? null,
    roughness: 0.22,
    metalness: 0.32,
    clearcoat: 1.0,
    clearcoatRoughness: 0.08,
    envMapIntensity: 1.45,
  });
}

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
  private paint: THREE.MeshPhysicalMaterial | null = null;
  private plateMat: THREE.MeshStandardMaterial | null = null;
  private taxiSignMat: THREE.MeshStandardMaterial | null = null;
  private spotLights: THREE.SpotLight[] = [];
  private contactShadow: THREE.Mesh;
  private contactShadowPivot = new THREE.Group();
  private disposables: Array<{ dispose: () => void }> = [];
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
    if (preset.kind === 'taxi') {
      this.alignPaint(bodyModel);
    }

    const plateTex = createLicensePlateTexture(preset.kind === 'taxi' ? '黑H·88612' : '黑H·62351');
    this.disposables.push(plateTex);
    this.plateMat = new THREE.MeshStandardMaterial({
      map: plateTex,
      emissiveMap: plateTex,
      emissive: new THREE.Color(0xffffff),
      emissiveIntensity: 0.12,
      roughness: 0.3,
      metalness: 0.15,
      side: THREE.DoubleSide,
    });
    this.disposables.push(this.plateMat);

    bodyModel.traverse((obj) => {
      const m = obj as THREE.Mesh;
      if (!m.isMesh) return;
      m.castShadow = true;
      m.receiveShadow = true;

      const matName = Array.isArray(m.material)
        ? m.material.map((item) => item.name).join(',')
        : m.material.name;

      if (m.name.includes('Headlights')) {
        const cloned = (m.material as THREE.MeshStandardMaterial).clone();
        m.material = cloned;
        this.headLightMats.push(cloned);
      } else if (m.name.includes('Taillights')) {
        const cloned = (m.material as THREE.MeshStandardMaterial).clone();
        m.material = cloned;
        this.brakeLightMats.push(cloned);
      } else if (m.name.includes('TaxiSign')) {
        // Hide source TaxiSignMesh (mirrored UV/high white bloom) and replace with crisp dual-sided lightbox
        m.visible = false;
      } else if (
        preset.kind === 'taxi' &&
        (m.name.toLowerCase().includes('chepai') || matName.includes('HegangPlateMat'))
      ) {
        // Clone shared geometry before fixing UVs so cached asset geometry stays untouched.
        m.geometry = m.geometry.clone();
        this.disposables.push(m.geometry);
        m.material = this.plateMat!;
        m.geometry.computeBoundingBox();
        const centerZ = m.geometry.boundingBox
          ? (m.geometry.boundingBox.min.z + m.geometry.boundingBox.max.z) * 0.5
          : 0;
        ensurePlateReadable(m, centerZ < 0 ? -1 : 1);
      } else if (preset.kind === 'van') {
        if (Array.isArray(m.material)) {
          m.material = m.material.map((mat) => {
            if (mat.name === 'AO_CarPaint') {
              const upgraded = upgradeCarPaintMaterial(mat);
              this.disposables.push(upgraded);
              return upgraded;
            }
            return mat;
          });
        } else if (m.material.name === 'AO_CarPaint') {
          const upgraded = upgradeCarPaintMaterial(m.material);
          this.disposables.push(upgraded);
          m.material = upgraded;
        }
      }
    });

    if (preset.kind === 'taxi') {
      this.attachTaxiRoofSign(bodyModel);
    }

    if (preset.kind === 'van') {
      this.attachVanPlates(bodyModel);
    }

    this.group.add(bodyModel);

    // Grounded contact shadow kept flat at road height under the vehicle footprint
    this.contactShadow = createVehicleContactShadow(carWidth * 1.15, carLength * 1.08);
    this.contactShadowPivot.add(this.contactShadow);
    scene.add(this.contactShadowPivot);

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
      const wheelModel = assets.cloneStatic(wheelAsset);
      wheelModel.traverse((obj) => {
        const mesh = obj as THREE.Mesh;
        if (mesh.isMesh) {
          mesh.castShadow = true;
          mesh.receiveShadow = true;
        }
      });
      flipGroup.add(wheelModel);
      spinGroup.add(flipGroup);
      pivot.add(spinGroup);
      this.group.add(pivot);
      this.wheelPivots.push(pivot);
      this.wheelMeshes.push(spinGroup);
    });

    scene.add(this.group);
    this.syncVisual(false);
  }

  /** Mounts a clean, non-mirrored dual-sided Hegang Taxi roof lightbox. */
  private attachTaxiRoofSign(bodyModel: THREE.Group): void {
    const signTex = createTaxiRoofSignTexture();
    const housingMat = new THREE.MeshStandardMaterial({
      color: 0x22262c,
      roughness: 0.45,
      metalness: 0.35,
    });
    const faceMat = new THREE.MeshStandardMaterial({
      map: signTex,
      emissiveMap: signTex,
      emissive: new THREE.Color(0xffdfa0),
      emissiveIntensity: 0.08,
      roughness: 0.35,
      metalness: 0.05,
    });
    this.taxiSignMat = faceMat;
    const boxGeo = new THREE.BoxGeometry(0.62, 0.16, 0.21);
    const baseGeo = new THREE.BoxGeometry(0.66, 0.03, 0.24);
    this.disposables.push(signTex, housingMat, boxGeo, baseGeo);

    const signGroup = new THREE.Group();
    signGroup.position.set(0, 1.37, 0.02);

    const base = new THREE.Mesh(baseGeo, housingMat);
    base.position.y = -0.075;
    base.castShadow = true;

    const signBox = new THREE.Mesh(boxGeo, [
      housingMat,
      housingMat,
      housingMat,
      housingMat,
      faceMat,
      faceMat,
    ]);
    signBox.castShadow = true;
    signBox.receiveShadow = true;

    signGroup.add(base, signBox);
    bodyModel.add(signGroup);
  }

  /** Mounts crisp front and rear Chinese license plates onto the SUV bumpers. */
  private attachVanPlates(bodyModel: THREE.Group): void {
    if (!this.plateMat) return;
    const frameGeo = new THREE.BoxGeometry(0.43, 0.145, 0.012);
    const frameMat = new THREE.MeshStandardMaterial({
      color: 0x161a20,
      roughness: 0.45,
      metalness: 0.4,
    });
    const faceGeo = new THREE.PlaneGeometry(0.41, 0.128);
    this.disposables.push(frameGeo, frameMat, faceGeo);

    const mounts: Array<{ z: number; rotY: number }> = [
      { z: 2.216, rotY: 0 },
      { z: -2.226, rotY: Math.PI },
    ];

    for (const mount of mounts) {
      const plateGroup = new THREE.Group();
      plateGroup.position.set(0, 0.54, mount.z);
      plateGroup.rotation.y = mount.rotY;

      const backing = new THREE.Mesh(frameGeo, frameMat);
      backing.castShadow = true;
      backing.receiveShadow = true;

      const face = new THREE.Mesh(faceGeo, this.plateMat);
      face.position.z = 0.007;
      face.castShadow = true;
      face.receiveShadow = true;
      ensurePlateReadable(face, 1);

      plateGroup.add(backing, face);
      bodyModel.add(plateGroup);
    }
  }

  /** 按车体局部高度插值两色涂装，消除模型按三角面分色造成的锯齿。 */
  private alignPaint(model: THREE.Group): void {
    const paint = new THREE.MeshPhysicalMaterial({
      metalness: 0.32,
      roughness: 0.22,
      clearcoat: 1.0,
      clearcoatRoughness: 0.08,
      envMapIntensity: 1.45,
    });
    const colors = new Uint8Array([255, 170, 24, 255, 176, 26, 30, 255]);
    const map = new THREE.DataTexture(colors, 1, 2);
    map.colorSpace = THREE.SRGBColorSpace;
    map.magFilter = map.minFilter = THREE.LinearFilter;
    map.needsUpdate = true;
    paint.map = map;
    this.paint = paint;
    model.traverse((obj) => {
      if (!(obj instanceof THREE.Mesh) || !['TaxiTopRed', 'TaxiBottomYellow'].includes(obj.material.name)) return;
      const clonedGeo = (obj.geometry as THREE.BufferGeometry).clone();
      this.disposables.push(clonedGeo);
      const vertices = clonedGeo.getAttribute('position');
      const uv = new Float32Array(vertices.count * 2);
      // 两种漆的交界位于模型轮轴上方约 23 厘米，过渡带宽约 1 厘米。
      for (let i = 0; i < vertices.count; i++) uv[i * 2 + 1] = 0.5 + (vertices.getY(i) - 0.54) * 50;
      clonedGeo.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
      obj.geometry = clonedGeo;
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

  /** 从物理状态更新车身、轮胎、接触阴影和昼夜灯光。 */
  syncVisual(isNight: boolean): void {
    const t = this.chassisBody.translation();
    const r = this.chassisBody.rotation();
    this.group.position.set(t.x, t.y, t.z);
    this.group.quaternion.set(r.x, r.y, r.z, r.w);

    // Keep contact shadow flat at road level directly under chassis X/Z and yaw
    this.contactShadowPivot.position.set(t.x, 0.04, t.z);
    this.contactShadowPivot.rotation.y = this.getForwardYaw();

    const headOn = isNight || this.isDriven;
    for (const hm of this.headLightMats) {
      hm.emissiveIntensity = isNight ? 2.6 : this.isDriven ? 1.2 : 0.35;
    }
    if (this.taxiSignMat) {
      this.taxiSignMat.emissiveIntensity = isNight ? 0.85 : 0.08;
    }
    if (this.plateMat) {
      this.plateMat.emissiveIntensity = isNight ? 0.38 : 0.12;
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

  /** 移除车辆刚体并释放独占的涂装、车牌、接触阴影和灯光材质。 */
  dispose(): void {
    this.physics.world.removeVehicleController(this.controller);
    this.physics.world.removeRigidBody(this.chassisBody);
    this.contactShadowPivot.removeFromParent();
    this.contactShadow.geometry.dispose();
    if (Array.isArray(this.contactShadow.material)) {
      for (const m of this.contactShadow.material) m.dispose();
    } else {
      this.contactShadow.material.dispose();
    }
    for (const bm of this.brakeLightMats) bm.dispose();
    for (const hm of this.headLightMats) hm.dispose();
    this.taxiSignMat?.dispose();
    this.paint?.map?.dispose();
    this.paint?.dispose();
    for (const d of this.disposables) d.dispose();
  }
}
