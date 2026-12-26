import * as THREE from 'three';
import type RAPIER from '@dimforge/rapier3d-compat';
import type { GameAssets } from '../core/AssetLoader';
import { CollisionBits, WORLD_SOLID_MASK, packCollisionGroups } from '../physics/CollisionGroups';
import type { PhysicsWorld } from '../physics/PhysicsWorld';

type AnimName = 'Idle' | 'Walk' | 'Run';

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

  private visualRoot: THREE.Group;
  private mixer: THREE.AnimationMixer;
  private actions: Record<AnimName, THREE.AnimationAction | null> = {
    Idle: null,
    Walk: null,
    Run: null,
  };
  private currentAnim: AnimName = 'Idle';
  private stepAccum = 0;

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
    this.collider.setEnabled(active);
    if (pos) {
      this.body.setNextKinematicTranslation(pos);
      this.body.setTranslation(pos, true);
      this.group.position.set(pos.x, pos.y, pos.z);
      this.verticalVelocity = 0;
    }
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

    const speed = this.isSprinting ? 8.6 : 4.8;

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
      const freq = this.isSprinting ? 14 : 9.5;
      this.stepAccum += dt * freq;
      if (this.stepAccum >= Math.PI) {
        this.stepAccum -= Math.PI;
        onFootstep?.();
      }
    }
  }

  syncVisual(dt: number): void {
    if (!this.active) return;
    const t = this.body.translation();
    this.group.position.set(t.x, t.y, t.z);
    this.visualRoot.rotation.y = this.yaw;

    if (this.isMoving) {
      this.switchAnim(this.isSprinting ? 'Run' : 'Walk');
    } else {
      this.switchAnim('Idle');
    }
    this.mixer.update(dt);
  }

  dispose(): void {
    this.mixer.stopAllAction();
  }
}
