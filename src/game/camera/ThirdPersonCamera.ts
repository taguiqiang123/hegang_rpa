import * as THREE from 'three';
import type RAPIER from '@dimforge/rapier3d-compat';
import { CAMERA_RAY_FILTER } from '../physics/CollisionGroups';
import type { PhysicsWorld } from '../physics/PhysicsWorld';

export class ThirdPersonCamera {
  public readonly camera: THREE.PerspectiveCamera;
  public yaw = 1.18;
  public pitch = 0.065;
  public distanceOffset = 0;

  private currentTarget = new THREE.Vector3();
  private currentPos = new THREE.Vector3();
  private desiredPos = new THREE.Vector3();
  private rayDir = new THREE.Vector3();
  private freeLookTime = 0;
  private physics: PhysicsWorld;

  /** 按可视区域宽高比创建跟随镜头。 */
  constructor(physics: PhysicsWorld, aspect: number) {
    this.physics = physics;
    this.camera = new THREE.PerspectiveCamera(62, aspect, 0.2, 960);
  }

  /** 传送或首次对焦时跳过上一位置的平滑插值。 */
  reset(position: THREE.Vector3): void {
    this.currentPos.setScalar(0);
    this.currentTarget.setScalar(0);
    this.update(0.2, position, false, 0);
  }

  /** 尺寸变更时重算透视投影。 */
  setAspect(aspect: number): void {
    this.camera.aspect = aspect;
    this.camera.updateProjectionMatrix();
  }

  /** 根据指针位移转向，并限制仰角和缩放距离。 */
  applyMouseInput(dx: number, dy: number, wheel: number): void {
    if (dx || dy) this.freeLookTime = 2.5;
    this.yaw -= dx * 0.0024;
    this.pitch = THREE.MathUtils.clamp(this.pitch + dy * 0.0022, -0.25, 1.15);
    this.distanceOffset = THREE.MathUtils.clamp(this.distanceOffset + wheel * 0.65, -2.0, 5.5);
  }

  /** 平滑跟随玩家或车辆，碰到墙壁时缩短镜头距离。 */
  update(
    dt: number,
    targetCenter: THREE.Vector3,
    isDriving: boolean,
    speedKmh: number,
    excludeBody?: RAPIER.RigidBody,
    vehicleYaw?: number,
    isBathing = false
  ): void {
    // 停车可自由观察。起步和转弯后沿最短弧回到车尾，手动转向始终优先。
    this.freeLookTime = Math.max(0, this.freeLookTime - dt);
    if (isBathing && !this.freeLookTime) {
      this.yaw += dt * 0.18;
      this.pitch = THREE.MathUtils.lerp(this.pitch, 0.28, 1 - Math.exp(-dt * 2.5));
    } else if (isDriving && vehicleYaw !== undefined && speedKmh > 3 && !this.freeLookTime) {
      const delta = vehicleYaw + Math.PI - this.yaw;
      this.yaw += Math.atan2(Math.sin(delta), Math.cos(delta)) * (1 - Math.exp(-dt * 3.4));
      this.pitch = THREE.MathUtils.lerp(this.pitch, 0.19, 1 - Math.exp(-dt * 2.2));
    }
    const smooth = 1 - Math.exp(-dt * (isDriving ? 11 : 14));
    const targetY = targetCenter.y + (isDriving ? 1.15 : isBathing ? 0.55 : 0.85);

    if (this.currentTarget.lengthSq() === 0) {
      this.currentTarget.set(targetCenter.x, targetY, targetCenter.z);
    } else {
      this.currentTarget.x = THREE.MathUtils.lerp(this.currentTarget.x, targetCenter.x, smooth);
      this.currentTarget.y = THREE.MathUtils.lerp(this.currentTarget.y, targetY, smooth);
      this.currentTarget.z = THREE.MathUtils.lerp(this.currentTarget.z, targetCenter.z, smooth);
    }

    const baseDist = (isDriving ? 6.8 : isBathing ? 3.5 : 4.1) + this.distanceOffset + (isDriving ? Math.min(2.2, speedKmh * 0.022) : 0);
    const cosP = Math.cos(this.pitch);
    const sinP = Math.sin(this.pitch);
    const sinY = Math.sin(this.yaw);
    const cosY = Math.cos(this.yaw);

    // Camera sits behind look direction (+sinY*cosP, +sinP, +cosY*cosP)
    this.desiredPos.set(
      this.currentTarget.x + sinY * cosP * baseDist,
      this.currentTarget.y + sinP * baseDist,
      this.currentTarget.z + cosY * cosP * baseDist
    );

    // Anti-wall clipping raycast
    this.rayDir.subVectors(this.desiredPos, this.currentTarget);
    const maxLen = this.rayDir.length();
    if (maxLen > 0.1) {
      this.rayDir.divideScalar(maxLen);
      const ray = new this.physics.rapier.Ray(
        { x: this.currentTarget.x, y: this.currentTarget.y, z: this.currentTarget.z },
        { x: this.rayDir.x, y: this.rayDir.y, z: this.rayDir.z }
      );
      const hit = this.physics.world.castRay(
        ray,
        maxLen,
        true,
        this.physics.rapier.QueryFilterFlags.EXCLUDE_SENSORS,
        CAMERA_RAY_FILTER,
        undefined,
        excludeBody
      );
      if (hit && hit.timeOfImpact < maxLen) {
        const safeDist = Math.max(1.2, hit.timeOfImpact - 0.35);
        this.desiredPos.copy(this.currentTarget).addScaledVector(this.rayDir, safeDist);
      }
    }

    this.desiredPos.y = Math.max(0.55, this.desiredPos.y);

    if (this.currentPos.lengthSq() === 0) {
      this.currentPos.copy(this.desiredPos);
    } else {
      this.currentPos.lerp(this.desiredPos, 1 - Math.exp(-dt * 18));
    }

    // Driving FOV speed feel
    const targetFov = isDriving ? 62 + Math.min(14, speedKmh * 0.14) : 60;
    if (Math.abs(this.camera.fov - targetFov) > 0.1) {
      this.camera.fov = THREE.MathUtils.lerp(this.camera.fov, targetFov, Math.min(1, dt * 6));
      this.camera.updateProjectionMatrix();
    }

    this.camera.position.copy(this.currentPos);
    this.camera.lookAt(this.currentTarget);
  }
}
