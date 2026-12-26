import * as THREE from 'three';
import type RAPIER from '@dimforge/rapier3d-compat';
import type { GameAssets } from '../core/AssetLoader';
import { CollisionBits, WORLD_SOLID_MASK, packCollisionGroups } from '../physics/CollisionGroups';
import type { PhysicsWorld } from '../physics/PhysicsWorld';
import { createContactShadow } from '../world/ContactShadows';

type AnimName = 'Idle' | 'Walk' | 'Run';
type BathMode = 'soak' | 'scrub' | 'sauna';

export class PlayerController {
  public readonly group = new THREE.Group();
  public readonly body: RAPIER.RigidBody;
  public readonly collider: RAPIER.Collider;
  public readonly controller: RAPIER.KinematicCharacterController;

  public yaw = 0;
  public verticalVelocity = 0;
  public isGrounded = true;
  public isMoving = false;
  public isSprinting = false;
  public active = true;
  public speedMultiplier = 1.0;
  public isBathing = false;

  private visualRoot: THREE.Group;
  private mixer: THREE.AnimationMixer;
  private actions: Record<AnimName, THREE.AnimationAction | null> = {
    Idle: null,
    Walk: null,
    Run: null,
  };
  private currentAnim: AnimName = 'Idle';
  private stepAccum = 0;

  private outfitMeshes: THREE.Mesh[] = [];
  private bathClothingParts: THREE.Object3D[] = [];
  private bones: {
    hips?: THREE.Object3D;
    spine1?: THREE.Object3D;
    spine2?: THREE.Object3D;
    neck?: THREE.Object3D;
    head?: THREE.Object3D;
    leftUpLeg?: THREE.Object3D;
    leftLeg?: THREE.Object3D;
    rightUpLeg?: THREE.Object3D;
    rightLeg?: THREE.Object3D;
    leftArm?: THREE.Object3D;
    leftForeArm?: THREE.Object3D;
    rightArm?: THREE.Object3D;
    rightForeArm?: THREE.Object3D;
  } = {};

  private contactShadow: THREE.Mesh;
  private contactShadowMat: THREE.MeshBasicMaterial;
  private lastGroundedFootY = 0;

  private rippleRing: THREE.Mesh;
  private rippleMat: THREE.MeshBasicMaterial;
  private bathingMode: BathMode = 'soak';
  private bathTime = 0;
  private preBathPos: { x: number; y: number; z: number } | null = null;
  private bathDisposables: Array<{ dispose: () => void }> = [];

  private tmpVecA = new THREE.Vector3();
  private tmpQuatA = new THREE.Quaternion();
  private tmpQuatB = new THREE.Quaternion();
  private tmpQuatC = new THREE.Quaternion();
  private readonly rootRightAxis = new THREE.Vector3(1, 0, 0);
  private readonly rootForwardAxis = new THREE.Vector3(0, 0, 1);

  private readonly capsuleHalfHeight = 0.45;
  private readonly capsuleRadius = 0.32;
  private readonly centerHeight = 0.79;

  private desiredDelta = { x: 0, y: 0, z: 0 };
  private nextPos = { x: 0, y: 0, z: 0 };

  constructor(
    physics: PhysicsWorld,
    scene: THREE.Scene,
    assets: GameAssets,
    startX: number,
    startZ: number
  ) {
    const { rapier, world } = physics;

    const bodyDesc = rapier.RigidBodyDesc.kinematicPositionBased().setTranslation(
      startX,
      this.centerHeight + 0.15,
      startZ
    );
    this.body = world.createRigidBody(bodyDesc);

    const colDesc = rapier.ColliderDesc.capsule(this.capsuleHalfHeight, this.capsuleRadius).setCollisionGroups(
      packCollisionGroups(CollisionBits.PLAYER, WORLD_SOLID_MASK)
    );
    this.collider = world.createCollider(colDesc, this.body);

    this.controller = world.createCharacterController(0.02);
    this.controller.setMaxSlopeClimbAngle((50 * Math.PI) / 180);
    this.controller.setMinSlopeSlideAngle((35 * Math.PI) / 180);
    this.controller.enableAutostep(0.42, 0.22, true);
    this.controller.enableSnapToGround(0.35);
    this.controller.setApplyImpulsesToDynamicBodies(true);
    this.controller.setCharacterMass(75);

    // ReadyPlayerMe realistic winter jacket character + Motion-Capture animations
    this.visualRoot = new THREE.Group();
    const model = assets.cloneSkinned(assets.player);
    model.position.y = -this.centerHeight;
    this.visualRoot.add(model);
    this.group.add(this.visualRoot);

    this.initBathAttire(model);

    // Grounded soft contact shadow under the player's boots
    this.contactShadow = createContactShadow(0.42, 0.42, 0.45);
    this.contactShadowMat = this.contactShadow.material as THREE.MeshBasicMaterial;
    this.contactShadow.position.y = -this.centerHeight + 0.025;
    this.group.add(this.contactShadow);

    // Translucent animated water-ripple ring around the waist when soaking in the bathhouse pool
    const rippleGeo = new THREE.RingGeometry(0.42, 0.72, 32);
    this.rippleMat = new THREE.MeshBasicMaterial({
      color: 0x9cf4ff,
      transparent: true,
      opacity: 0.42,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    this.rippleRing = new THREE.Mesh(rippleGeo, this.rippleMat);
    this.rippleRing.rotation.x = -Math.PI / 2;
    this.rippleRing.position.y = 0.05;
    this.rippleRing.visible = false;
    this.rippleRing.renderOrder = 2;
    this.group.add(this.rippleRing);

    this.mixer = new THREE.AnimationMixer(model);
    const clipMap: Record<AnimName, THREE.AnimationClip> = {
      Idle: assets.maleClips.idle,
      Walk: assets.maleClips.walk,
      Run: assets.maleClips.run,
    };
    for (const name of ['Idle', 'Walk', 'Run'] as const) {
      const act = this.mixer.clipAction(clipMap[name]);
      act.setLoop(THREE.LoopRepeat, Infinity);
      this.actions[name] = act;
    }
    this.actions.Idle?.play();

    this.group.position.set(startX, this.centerHeight + 0.15, startZ);
    scene.add(this.group);
  }

  setActive(active: boolean, pos?: { x: number; y: number; z: number }): void {
    this.active = active;
    this.group.visible = active;
    if (!active && this.isBathing) {
      this.isBathing = false;
      this.rippleRing.visible = false;
      this.visualRoot.position.y = 0;
    }
    this.collider.setEnabled(active && !this.isBathing);
    if (pos) {
      this.body.setNextKinematicTranslation(pos);
      this.body.setTranslation(pos, true);
      this.group.position.set(pos.x, pos.y, pos.z);
      this.verticalVelocity = 0;
      this.lastGroundedFootY = pos.y - this.centerHeight;
    }
  }

  /**
   * Enters or exits bathhouse soaking/scrub/sauna posture, disabling physics pushout
   * while seated and toggling the animated water-ripple ring around the waist.
   */
  setBathingState(
    bathing: boolean,
    seatPos?: { x: number; y: number; z: number; yaw?: number },
    mode: BathMode = 'soak'
  ): void {
    if (bathing) {
      if (!this.isBathing) {
        const curr = this.body.translation();
        this.preBathPos = { x: curr.x, y: Math.max(this.centerHeight + 0.15, curr.y), z: curr.z };
      }
      this.isBathing = true;
      this.bathingMode = mode;
      this.bathTime = 0;
      this.isMoving = false;
      this.isSprinting = false;
      this.verticalVelocity = 0;
      this.collider.setEnabled(false);

      this.setBathAttireVisible(true);
      this.visualRoot.rotation.set(0, seatPos?.yaw ?? this.yaw, 0);

      if (seatPos) {
        const target = { x: seatPos.x, y: seatPos.y, z: seatPos.z };
        this.body.setNextKinematicTranslation(target);
        this.body.setTranslation(target, true);
        this.group.position.set(target.x, target.y, target.z);
        if (seatPos.yaw !== undefined) {
          this.yaw = seatPos.yaw;
          this.visualRoot.rotation.y = seatPos.yaw;
        }
      }

      this.rippleRing.visible = mode === 'soak';
      this.contactShadow.visible = false;
      this.switchAnim('Idle');
      return;
    }

    this.isBathing = false;
    this.rippleRing.visible = false;
    this.setBathAttireVisible(false);
    this.visualRoot.position.y = 0;
    this.visualRoot.rotation.set(0, this.yaw, 0);
    this.contactShadow.visible = true;
    this.collider.setEnabled(this.active);

    const curr = this.body.translation();
    const restore = seatPos
      ? { x: seatPos.x, y: seatPos.y, z: seatPos.z }
      : this.preBathPos ?? { x: curr.x, y: Math.max(this.centerHeight + 0.15, curr.y), z: curr.z };
    this.preBathPos = null;

    this.body.setNextKinematicTranslation(restore);
    this.body.setTranslation(restore, true);
    this.group.position.set(restore.x, restore.y, restore.z);
    if (seatPos?.yaw !== undefined) {
      this.yaw = seatPos.yaw;
      this.visualRoot.rotation.y = seatPos.yaw;
    }
    this.verticalVelocity = 0;
    this.isGrounded = true;
    this.lastGroundedFootY = restore.y - this.centerHeight;
  }

  getPosition(out = new THREE.Vector3()): THREE.Vector3 {
    const t = this.body.translation();
    return out.set(t.x, t.y, t.z);
  }

  private switchAnim(next: AnimName): void {
    if (this.currentAnim === next) return;
    const prevAct = this.actions[this.currentAnim];
    const nextAct = this.actions[next];
    this.currentAnim = next;
    if (!nextAct) return;
    nextAct.reset().setEffectiveTimeScale(1).setEffectiveWeight(1).play();
    if (prevAct) {
      prevAct.crossFadeTo(nextAct, 0.22, true);
    }
  }

  updateFixed(
    dt: number,
    moveX: number,
    moveZ: number,
    cameraYaw: number,
    sprint: boolean,
    jumpPressed: boolean,
    onFootstep?: () => void
  ): void {
    if (!this.active) return;

    if (this.isBathing) {
      this.isMoving = false;
      this.isSprinting = false;
      this.verticalVelocity = 0;
      return;
    }

    const len = Math.hypot(moveX, moveZ);
    this.isMoving = len > 0.05;
    this.isSprinting = this.isMoving && sprint;

    let worldDx = 0;
    let worldDz = 0;
    if (this.isMoving) {
      const nx = moveX / len;
      const ny = moveZ / len;
      const sinY = Math.sin(cameraYaw);
      const cosY = Math.cos(cameraYaw);
      worldDx = nx * cosY - ny * sinY;
      worldDz = -nx * sinY - ny * cosY;

      const targetYaw = Math.atan2(worldDx, worldDz);
      let diff = targetYaw - this.yaw;
      while (diff > Math.PI) diff -= Math.PI * 2;
      while (diff < -Math.PI) diff += Math.PI * 2;
      this.yaw += diff * Math.min(1, dt * 12);
    }

    const speed = (this.isSprinting ? 8.6 : 4.8) * this.speedMultiplier;

    if (this.isGrounded && jumpPressed) {
      this.verticalVelocity = 6.2;
      this.isGrounded = false;
    } else {
      this.verticalVelocity = Math.max(-24, this.verticalVelocity - 19.6 * dt);
    }

    this.desiredDelta.x = worldDx * speed * dt;
    this.desiredDelta.y = this.verticalVelocity * dt;
    this.desiredDelta.z = worldDz * speed * dt;

    this.controller.computeColliderMovement(this.collider, this.desiredDelta, undefined, undefined, (c) => {
      return !c.isSensor();
    });

    const corrected = this.controller.computedMovement();
    this.isGrounded = this.controller.computedGrounded();
    if (this.isGrounded && this.verticalVelocity < 0) {
      this.verticalVelocity = -0.5;
    }

    const curr = this.body.translation();
    this.nextPos.x = curr.x + corrected.x;
    this.nextPos.y = Math.max(this.centerHeight - 0.05, curr.y + corrected.y);
    this.nextPos.z = curr.z + corrected.z;
    this.body.setNextKinematicTranslation(this.nextPos);

    if (this.isMoving && this.isGrounded) {
      const freq = (this.isSprinting ? 14 : 9.5) * Math.max(1, this.speedMultiplier * 0.95);
      this.stepAccum += dt * freq;
      if (this.stepAccum >= Math.PI) {
        this.stepAccum -= Math.PI;
        onFootstep?.();
      }
    }
  }

  /** Caches winter clothing meshes, skeleton bones, and attaches toggleable bathhouse trunks + sculpted bare torso/arms. */
  private initBathAttire(model: THREE.Group): void {
    model.traverse((obj) => {
      const m = obj as THREE.Mesh;
      if (m.isMesh) {
        if (
          m.name === 'Wolf3D_Outfit_Top' ||
          m.name === 'Wolf3D_Outfit_Bottom' ||
          m.name === 'Wolf3D_Outfit_Footwear'
        ) {
          this.outfitMeshes.push(m);
        }
      }
      if (obj.name === 'Hips') this.bones.hips = obj;
      else if (obj.name === 'Spine1') this.bones.spine1 = obj;
      else if (obj.name === 'Spine2') this.bones.spine2 = obj;
      else if (obj.name === 'Neck') this.bones.neck = obj;
      else if (obj.name === 'Head') this.bones.head = obj;
      else if (obj.name === 'LeftUpLeg') this.bones.leftUpLeg = obj;
      else if (obj.name === 'LeftLeg') this.bones.leftLeg = obj;
      else if (obj.name === 'RightUpLeg') this.bones.rightUpLeg = obj;
      else if (obj.name === 'RightLeg') this.bones.rightLeg = obj;
      else if (obj.name === 'LeftArm') this.bones.leftArm = obj;
      else if (obj.name === 'LeftForeArm') this.bones.leftForeArm = obj;
      else if (obj.name === 'RightArm') this.bones.rightArm = obj;
      else if (obj.name === 'RightForeArm') this.bones.rightForeArm = obj;
    });

    // Striped blue-and-white Northeast bathhouse swim shorts / towel texture
    const c = document.createElement('canvas');
    c.width = 128;
    c.height = 128;
    const ctx = c.getContext('2d')!;
    ctx.fillStyle = '#1b558c';
    ctx.fillRect(0, 0, 128, 128);
    ctx.fillStyle = '#eef5fb';
    ctx.fillRect(0, 10, 128, 12);
    ctx.fillRect(0, 96, 128, 10);
    ctx.fillStyle = '#337abf';
    ctx.fillRect(0, 32, 128, 52);
    const towelTex = new THREE.CanvasTexture(c);
    towelTex.colorSpace = THREE.SRGBColorSpace;
    const trunksMat = new THREE.MeshStandardMaterial({
      map: towelTex,
      roughness: 0.88,
      metalness: 0.0,
    });
    const shoulderTowelMat = new THREE.MeshStandardMaterial({
      color: 0xf4f1e8,
      roughness: 0.92,
      metalness: 0.0,
    });
    const bareSkinMat = new THREE.MeshStandardMaterial({
      color: 0xd9ad92,
      roughness: 0.72,
      metalness: 0.0,
      envMapIntensity: 0.25,
    });

    const addPart = (parent: THREE.Object3D | undefined, geo: THREE.BufferGeometry, mat: THREE.Material, x: number, y: number, z: number, sx = 1, sy = 1, sz = 1, rx = 0): void => {
      if (!parent) return;
      const mesh = new THREE.Mesh(geo, mat);
      mesh.position.set(x, y, z);
      mesh.scale.set(sx, sy, sz);
      if (rx !== 0) mesh.rotation.x = rx;
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      mesh.visible = false;
      parent.add(mesh);
      this.bathClothingParts.push(mesh);
    };

    const waistGeo = new THREE.CylinderGeometry(0.16, 0.17, 0.24, 16);
    const trunkLegGeo = new THREE.CylinderGeometry(0.082, 0.074, 0.24, 12);
    const lowerThighGeo = new THREE.CylinderGeometry(0.068, 0.056, 0.24, 12);
    const shinGeo = new THREE.CylinderGeometry(0.055, 0.038, 0.43, 12);
    const abdomenGeo = new THREE.CylinderGeometry(0.16, 0.145, 0.28, 16);
    const chestGeo = new THREE.SphereGeometry(0.175, 16, 14);
    const shoulderCapGeo = new THREE.SphereGeometry(0.058, 12, 10);
    const upperArmGeo = new THREE.CylinderGeometry(0.056, 0.047, 0.285, 12);
    const forearmGeo = new THREE.CylinderGeometry(0.046, 0.035, 0.252, 12);
    const neckGeo = new THREE.CylinderGeometry(0.056, 0.076, 0.2, 14);
    const neckTowelGeo = new THREE.TorusGeometry(0.095, 0.026, 10, 20, Math.PI * 1.45);

    this.bathDisposables.push(
      towelTex,
      trunksMat,
      shoulderTowelMat,
      bareSkinMat,
      waistGeo,
      trunkLegGeo,
      lowerThighGeo,
      shinGeo,
      abdomenGeo,
      chestGeo,
      shoulderCapGeo,
      upperArmGeo,
      forearmGeo,
      neckGeo,
      neckTowelGeo
    );

    // Swim shorts + lower bare legs
    addPart(this.bones.hips, waistGeo, trunksMat, 0, 0.02, 0, 1.05, 1, 0.8);
    for (const thigh of [this.bones.leftUpLeg, this.bones.rightUpLeg]) {
      addPart(thigh, trunkLegGeo, trunksMat, 0, 0.12, 0);
      addPart(thigh, lowerThighGeo, bareSkinMat, 0, 0.34, 0);
    }
    addPart(this.bones.leftLeg, shinGeo, bareSkinMat, 0, 0.22, 0);
    addPart(this.bones.rightLeg, shinGeo, bareSkinMat, 0, 0.22, 0);

    // Sculpted bare torso, chest, shoulders, neck, and bath towel drape across neck/collar
    addPart(this.bones.spine1, abdomenGeo, bareSkinMat, 0, 0.04, 0, 1.05, 1, 0.72);
    addPart(this.bones.spine2, chestGeo, bareSkinMat, 0, 0.06, 0.01, 1.28, 0.86, 0.72);
    addPart(this.bones.neck, neckGeo, bareSkinMat, 0, 0.06, 0);
    addPart(this.bones.spine2, neckTowelGeo, shoulderTowelMat, 0, 0.165, 0.01, 1.02, 0.85, 1.02, Math.PI * 0.48);

    // Sculpted bare shoulders, upper arms & forearms
    for (const upperArm of [this.bones.leftArm, this.bones.rightArm]) {
      addPart(upperArm, shoulderCapGeo, bareSkinMat, 0, 0.015, 0, 1.0, 1.0, 1.0);
      addPart(upperArm, upperArmGeo, bareSkinMat, 0, 0.142, 0);
    }
    addPart(this.bones.leftForeArm, forearmGeo, bareSkinMat, 0, 0.126, 0);
    addPart(this.bones.rightForeArm, forearmGeo, bareSkinMat, 0, 0.126, 0);
  }

  private setBathAttireVisible(bathing: boolean): void {
    for (const m of this.outfitMeshes) m.visible = !bathing;
    for (const p of this.bathClothingParts) p.visible = bathing;
  }

  /** Rotates a skeleton bone cleanly around an axis defined in `visualRoot` space. */
  private rotateBoneInRoot(bone: THREE.Object3D | undefined, rootAxis: THREE.Vector3, angleRad: number): void {
    if (!bone || !bone.parent) return;
    this.visualRoot.getWorldQuaternion(this.tmpQuatA);
    this.tmpVecA.copy(rootAxis).applyQuaternion(this.tmpQuatA).normalize();
    bone.parent.getWorldQuaternion(this.tmpQuatB).invert();
    this.tmpVecA.applyQuaternion(this.tmpQuatB).normalize();
    this.tmpQuatC.setFromAxisAngle(this.tmpVecA, angleRad);
    bone.quaternion.premultiply(this.tmpQuatC);
  }

  syncVisual(dt: number): void {
    if (!this.active) return;
    const t = this.body.translation();
    this.group.position.set(t.x, t.y, t.z);

    if (this.isBathing) {
      this.bathTime += dt;
      this.switchAnim('Idle');
      this.mixer.update(dt);

      if (this.bathingMode === 'scrub') {
        this.visualRoot.rotation.order = 'YXZ';
        this.visualRoot.rotation.set(-Math.PI * 0.5, this.yaw, 0);
        this.visualRoot.position.set(0, Math.sin(this.bathTime * 1.4) * 0.008, 0);
        return;
      }

      this.visualRoot.rotation.order = 'YXZ';
      this.visualRoot.rotation.set(0, this.yaw, 0);
      const bobAmp = this.bathingMode === 'soak' ? 0.024 : 0.01;
      const bobSpeed = this.bathingMode === 'soak' ? 2.1 : 1.5;
      this.visualRoot.position.set(0, Math.sin(this.bathTime * bobSpeed) * bobAmp, 0);

      // Apply seated soaking / sauna posture onto skeleton bones after AnimationMixer update
      this.visualRoot.updateMatrixWorld(true);
      this.rotateBoneInRoot(this.bones.leftUpLeg, this.rootRightAxis, -1.28);
      this.rotateBoneInRoot(this.bones.rightUpLeg, this.rootRightAxis, -1.28);
      this.rotateBoneInRoot(this.bones.leftLeg, this.rootRightAxis, 1.32);
      this.rotateBoneInRoot(this.bones.rightLeg, this.rootRightAxis, 1.32);
      this.rotateBoneInRoot(this.bones.leftArm, this.rootRightAxis, -0.24);
      this.rotateBoneInRoot(this.bones.rightArm, this.rootRightAxis, -0.24);
      this.rotateBoneInRoot(this.bones.leftArm, this.rootForwardAxis, -0.18);
      this.rotateBoneInRoot(this.bones.rightArm, this.rootForwardAxis, 0.18);
      this.rotateBoneInRoot(this.bones.head, this.rootRightAxis, -0.14);

      if (this.bathingMode === 'soak') {
        const wave = 0.5 + 0.5 * Math.sin(this.bathTime * 2.8);
        const ringScale = 0.96 + wave * 0.3;
        this.rippleRing.scale.set(ringScale, ringScale, 1);
        this.rippleRing.position.y = 0.525;
        this.rippleRing.rotation.z = this.bathTime * 0.45;
        this.rippleMat.opacity = 0.28 + (1 - wave) * 0.26;
      }
      return;
    }

    this.visualRoot.rotation.order = 'YXZ';
    this.visualRoot.rotation.set(0, this.yaw, 0);
    this.visualRoot.position.set(0, 0, 0);

    if (this.isGrounded) {
      this.lastGroundedFootY = t.y - this.centerHeight;
    }
    const airHeight = Math.max(0, t.y - this.centerHeight - this.lastGroundedFootY);
    this.contactShadow.position.y = this.lastGroundedFootY - t.y + 0.025;
    const shadowScale = Math.max(0.65, 1 - airHeight * 0.22);
    this.contactShadow.scale.set(shadowScale, shadowScale, 1);
    this.contactShadowMat.opacity = 0.45 * Math.max(0.25, 1 - airHeight * 0.45);

    if (this.isMoving) {
      this.switchAnim(this.isSprinting ? 'Run' : 'Walk');
    } else {
      this.switchAnim('Idle');
    }
    this.mixer.update(dt);
  }

  dispose(): void {
    this.mixer.stopAllAction();
    this.contactShadow.geometry.dispose();
    this.contactShadowMat.dispose();
    this.rippleRing.geometry.dispose();
    this.rippleMat.dispose();
    for (const d of this.bathDisposables) d.dispose();
  }
}
