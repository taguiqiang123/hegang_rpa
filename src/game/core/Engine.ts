import * as THREE from 'three';
import { TrafficSystem } from '../ai/TrafficSystem';
import { AudioManager } from '../audio/AudioManager';
import { ThirdPersonCamera } from '../camera/ThirdPersonCamera';
import { GameAssets } from './AssetLoader';
import { engineEvents, uiCommands } from './EventBus';
import { InputManager } from './InputManager';
import type { ControlMode, GameSnapshot, SaveData } from './types';
import { PlayerController } from '../entities/PlayerController';
import { VEHICLE_PRESETS, VehicleController } from '../entities/VehicleController';
import { MissionSystem } from '../gameplay/MissionSystem';
import { PhysicsWorld } from '../physics/PhysicsWorld';
import { clearGameDb, loadGameFromDb, saveGameToDb } from '../save/SaveManager';
import { buildHegangCity, type CityBuildResult } from '../world/CityBuilder';
import { LANDMARKS, getDistrictName } from '../world/CityBlueprint';
import { WeatherTimeSystem } from '../world/WeatherTime';

const FIXED_DT = 1 / 60;

export class GameEngine {
  private container: HTMLElement;
  private renderer: THREE.WebGLRenderer;
  private scene: THREE.Scene;
  private physics!: PhysicsWorld;
  private assets = new GameAssets();
  private city!: CityBuildResult;
  private weather!: WeatherTimeSystem;
  private input!: InputManager;
  private cameraCtrl!: ThirdPersonCamera;
  private player!: PlayerController;
  private vehicles: VehicleController[] = [];
  private activeVehicle: VehicleController | null = null;
  private traffic!: TrafficSystem;
  private missions!: MissionSystem;
  private audio = new AudioManager();

  private mode: ControlMode = 'foot';
  private paused = true;
  private hasSave = false;
  private needsRender = true;
  private agencyOpen = false;
  private renderScale = 1.0;
  private accumulator = 0;
  private lastTime = 0;
  private rafId = 0;
  private uiSyncAccum = 0;
  private autoSaveAccum = 0;
  private toastId = 0;
  private fpsFrames = 0;
  private fpsAccum = 0;
  private currentFps = 0;
  private destroyed = false;
  private unsubs: Array<() => void> = [];

  private tmpFocusPos = new THREE.Vector3();

  /** Creates the renderer and initializes the Hegang scene state containers. */
  /** function Object() { [native code] } */
  constructor(container: HTMLElement) {
    this.container = container;
    this.scene = new THREE.Scene();
    this.renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 0.92;
    this.updateRendererSize();
    this.container.appendChild(this.renderer.domElement);

    window.addEventListener('resize', this.handleResize);
  }

  /** 并行加载资源和物理系统，场景装配完毕后再允许游玩。 */
  async init(onProgress?: (loaded: number, total: number) => void): Promise<void> {
    const [physics] = await Promise.all([PhysicsWorld.create(), this.assets.loadAll(onProgress)]);
    if (this.destroyed) {
      physics.dispose();
      return;
    }
    this.physics = physics;

    this.city = buildHegangCity(this.physics, this.assets);
    this.scene.add(this.city.group);

    this.weather = new WeatherTimeSystem(this.scene, this.renderer, this.city.nightControls);
    this.input = new InputManager(this.renderer.domElement, () => this.paused, (locked, exitedLock) => {
      if (locked) {
        this.audio.unlock();
        this.paused = false;
      } else if (exitedLock && !this.agencyOpen) {
        this.paused = true;
      }
      this.emitSnapshot();
    });

    this.cameraCtrl = new ThirdPersonCamera(
      this.physics,
      Math.max(1, this.container.clientWidth) / Math.max(1, this.container.clientHeight)
    );

    // 新世纪广场的步行起点与两辆可驾驶车辆。
    this.player = new PlayerController(this.physics, this.scene, this.assets, -11, -18);

    const taxi = new VehicleController(
      this.physics,
      this.scene,
      this.assets,
      VEHICLE_PRESETS.taxi,
      -3.2,
      -16,
      0
    );
    const van = new VehicleController(
      this.physics,
      this.scene,
      this.assets,
      VEHICLE_PRESETS.van,
      -21,
      -26,
      Math.PI * 0.5
    );
    this.vehicles.push(taxi, van);

    this.traffic = new TrafficSystem(this.physics, this.scene, this.assets, this.city.trafficLights);
    this.missions = new MissionSystem(this.scene);

    // Restore save if present
    const saved = await loadGameFromDb();
    if (this.destroyed) return;
    this.hasSave = Boolean(saved);
    if (saved) this.applySave(saved);

    this.framePlayer();
    this.bindUiCommands();
    this.emitSnapshot();

    this.lastTime = performance.now();
    this.rafId = requestAnimationFrame(this.loop);
  }

  /** 开局与重置时让角色背对镜头，防止相机从世界原点穿过场景。 */
  private framePlayer(): void {
    this.player.yaw = Math.PI + this.cameraCtrl.yaw;
    this.player.syncVisual(0);
    const pos = this.player.getPosition(this.tmpFocusPos);
    this.cameraCtrl.reset(pos);
    this.weather.update(0, pos.x, pos.z);
    for (const vehicle of this.vehicles) vehicle.syncVisual(this.weather.isNight());
    this.needsRender = true;
  }

  /** 集中绑定菜单和游戏命令，销毁时统一退订。 */
  private bindUiCommands(): void {
    this.unsubs.push(
      uiCommands.on('requestPointerLock', () => {
        this.audio.unlock();
        this.paused = false;
        this.agencyOpen = false;
        this.input.requestPointerLock();
        this.emitSnapshot();
      }),
      uiCommands.on('setPaused', (p) => {
        this.paused = p;
        if (p) this.input.exitPointerLock();
        this.emitSnapshot();
      }),
      uiCommands.on('toggleMute', () => {
        this.audio.setMuted(!this.audio.muted);
        this.emitSnapshot();
      }),
      uiCommands.on('cycleTime', () => {
        this.weather.cyclePreset();
        this.needsRender = true;
        for (const vehicle of this.vehicles) vehicle.syncVisual(this.weather.isNight());
        this.emitSnapshot();
      }),
      uiCommands.on('setRenderScale', (scale) => {
        this.renderScale = THREE.MathUtils.clamp(scale, 0.5, 1.0);
        this.updateRendererSize();
        this.emitSnapshot();
      }),
      uiCommands.on('startMission', () => {
        this.handleMissionKey();
      }),
      uiCommands.on('cancelMission', () => {
        this.missions.cancelMission();
        this.pushToast('已取消当前任务', 'warning');
        this.emitSnapshot();
      }),
      uiCommands.on('buyHouse', (houseId) => {
        const res = this.missions.buyHouse(houseId);
        if (res.ok) {
          this.audio.playChime('house');
          this.pushToast(`已购入「${res.houseName}」`, 'success');
          void this.saveNow();
        } else {
          this.pushToast(res.reason ?? '购房失败', 'warning');
        }
        this.emitSnapshot();
      }),
      uiCommands.on('saveGame', () => {
        void this.saveNow().then((ok) => {
          this.pushToast(ok ? '已保存到本机' : '存档失败，请检查浏览器存储权限', ok ? 'success' : 'warning');
          this.emitSnapshot();
        });
      }),
      uiCommands.on('resetSave', () => {
        void clearGameDb().then((ok) => {
          if (!ok) {
            this.pushToast('未能清除本地存档，已保留当前进度', 'warning');
            return;
          }
          this.hasSave = false;
          this.autoSaveAccum = 0;
          this.missions.money = 120;
          this.missions.completedMissions = 0;
          this.missions.ownedHouses = [];
          this.missions.cancelMission();
          if (this.mode === 'vehicle' && this.activeVehicle) {
            this.activeVehicle.setDriven(false);
            this.activeVehicle = null;
            this.mode = 'foot';
          }
          this.player.setActive(true, { x: -11, y: 0.94, z: -18 });
          const spawns: Array<[string, number, number, number]> = [
            ['veh-taxi', -3.2, -16, 0],
            ['veh-van', -21, -26, Math.PI * 0.5],
          ];
          for (const [id, x, z, yaw] of spawns) {
            const v = this.vehicles.find((item) => item.id === id);
            if (v) {
              const q = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), yaw);
              v.chassisBody.setTranslation({ x, y: 0.85, z }, true);
              v.chassisBody.setRotation({ x: q.x, y: q.y, z: q.z, w: q.w }, true);
              v.chassisBody.setLinvel({ x: 0, y: 0, z: 0 }, true);
              v.chassisBody.setAngvel({ x: 0, y: 0, z: 0 }, true);
            }
          }
          this.framePlayer();
          this.pushToast('存档已重置为初始状态', 'warning');
          this.emitSnapshot();
        });
      })
    );
  }

  /** 窗口或全屏变化后同步相机宽高比。 */
  private handleResize = (): void => {
    this.updateRendererSize();
    if (this.cameraCtrl) {
      this.cameraCtrl.setAspect(
        Math.max(1, this.container.clientWidth) / Math.max(1, this.container.clientHeight)
      );
    }
  };

  /** 渲染倍率只改变像素密度，画布尺寸由容器确定。 */
  private updateRendererSize(): void {
    const w = Math.max(1, this.container.clientWidth);
    const h = Math.max(1, this.container.clientHeight);
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2) * this.renderScale);
    this.renderer.setSize(w, h, false);
    this.needsRender = true;
  }

  /** 为提示编号，连续触发时可独立过期。 */
  private pushToast(text: string, tone: 'info' | 'success' | 'warning'): void {
    this.toastId += 1;
    engineEvents.emit('toast', { id: this.toastId, text, tone });
  }

  /** 暂停保留最后一帧，仅在场景或窗口变化后重绘。 */
  private loop = (now: number): void => {
    if (this.destroyed) return;
    this.rafId = requestAnimationFrame(this.loop);

    const frameDt = Math.min(0.05, Math.max(0.001, (now - this.lastTime) / 1000));
    this.lastTime = now;

    if (this.paused) {
      this.input.consumeMouseDelta();
      this.input.endFrame();
      if (this.needsRender) this.renderer.render(this.scene, this.cameraCtrl.camera);
      this.needsRender = false;
      return;
    }

    this.fpsFrames += 1;
    this.fpsAccum += frameDt;
    if (this.fpsAccum >= 0.5) {
      this.currentFps = Math.round(this.fpsFrames / this.fpsAccum);
      this.fpsFrames = 0;
      this.fpsAccum = 0;
    }

    if (this.input.wasPressed('Tab') || this.input.wasPressed('Escape')) {
      this.paused = true;
      this.input.exitPointerLock();
      this.emitSnapshot();
      this.input.endFrame();
      return;
    }
    this.handleActions();

    const mouse = this.input.consumeMouseDelta();
    this.cameraCtrl.applyMouseInput(mouse.dx, mouse.dy, mouse.wheel);

    this.accumulator += frameDt;
    while (this.accumulator >= FIXED_DT) {
      this.stepPhysics(FIXED_DT);
      this.accumulator -= FIXED_DT;
    }

    const focusPos = this.getFocusPosition(this.tmpFocusPos);
    this.weather.update(frameDt, focusPos.x, focusPos.z);
    this.city.updateEffects(frameDt);

    const isNight = this.weather.isNight();
    this.player.syncVisual(frameDt);
    for (const v of this.vehicles) {
      v.syncVisual(isNight);
    }
    this.traffic.syncVisual(frameDt);

    this.cameraCtrl.update(
      frameDt,
      focusPos,
      this.mode === 'vehicle',
      this.activeVehicle?.speedKmh ?? 0,
      this.activeVehicle?.chassisBody,
      this.activeVehicle?.getForwardYaw()
    );

    this.audio.updateEngine(
      this.mode === 'vehicle',
      this.activeVehicle?.speedKmh ?? 0,
      this.activeVehicle?.throttleNorm ?? 0
    );

    // Update mission distance & completion
    const mRes = this.missions.update(
      frameDt,
      focusPos.x,
      focusPos.z,
      this.activeVehicle?.speedKmh ?? 0
    );
    if (mRes.completed) {
      this.audio.playChime('cash');
      this.pushToast(`送达「${mRes.completed.target}」！入账 ¥${mRes.completed.reward}`, 'success');
      void this.saveNow();
      this.emitSnapshot();
    } else if (mRes.expired) {
      this.pushToast('订单超时啦，按 F 重新接单！', 'warning');
      this.emitSnapshot();
    }

    this.autoSaveAccum += frameDt;
    if (this.autoSaveAccum >= 20) {
      this.autoSaveAccum = 0;
      void this.saveNow();
    }

    this.input.endFrame();
    this.renderer.render(this.scene, this.cameraCtrl.camera);

    this.uiSyncAccum += frameDt;
    if (this.uiSyncAccum >= 0.1) {
      this.uiSyncAccum = 0;
      this.emitSnapshot();
    }
  };

  /** 单次按键处理，连续移动交给固定时间步。 */
  private handleActions(): void {
    if (this.input.wasPressed('KeyT')) {
      const label = this.weather.cyclePreset();
      this.pushToast(`时段切换：${label}`, 'info');
    }

    if (this.input.wasPressed('KeyM')) {
      this.audio.setMuted(!this.audio.muted);
      this.pushToast(this.audio.muted ? '已静音' : '已开启音效', 'info');
    }

    if (this.input.wasPressed('KeyF')) {
      this.handleMissionKey();
    }

    if (this.input.wasPressed('KeyH') && this.mode === 'vehicle') {
      this.audio.playHorn();
    }

    if (this.input.wasPressed('KeyR') && this.mode === 'vehicle' && this.activeVehicle) {
      this.activeVehicle.unflip();
      this.pushToast('已扶正车辆', 'info');
    }

    if (this.input.wasPressed('KeyE')) {
      if (this.mode === 'vehicle' && this.activeVehicle) {
        this.exitVehicle();
      } else {
        const nearest = this.findNearestVehicle(4.4);
        if (nearest) {
          this.enterVehicle(nearest);
        } else {
          const p = this.player.getPosition(this.tmpFocusPos);
          if (this.missions.isNearAgency(p.x, p.z)) {
            this.input.exitPointerLock();
            this.paused = true;
            this.agencyOpen = true;
            engineEvents.emit('agencyModal', { open: true });
          }
        }
      }
    }
  }

  /** 同一按键接单或取消，出租车决定任务类型。 */
  private handleMissionKey(): void {
    if (this.missions.activeMission) {
      this.missions.cancelMission();
      this.pushToast('已取消当前订单', 'warning');
    } else {
      const pos = this.getFocusPosition(this.tmpFocusPos);
      this.missions.startRandomMission(
        pos.x,
        pos.z,
        this.activeVehicle?.preset.kind === 'taxi'
      );
      this.audio.playChime('start');
    }
    this.emitSnapshot();
  }

  /** 固定步长同步角色、车辆和交通系统。 */
  private stepPhysics(dt: number): void {
    const move = this.input.getMoveAxes();
    const sprint = this.input.isDown('ShiftLeft') || this.input.isDown('ShiftRight');
    const space = this.input.isDown('Space');

    if (this.mode === 'foot') {
      this.player.updateFixed(
        dt,
        move.x,
        move.y,
        this.cameraCtrl.yaw,
        sprint,
        space,
        () => this.audio.playFootstep()
      );
      for (const v of this.vehicles) {
        v.updateFixed(dt, 0, 0, true);
      }
    } else if (this.activeVehicle) {
      for (const v of this.vehicles) {
        if (v === this.activeVehicle) {
          v.updateFixed(dt, move.y, move.x, space);
        } else {
          v.updateFixed(dt, 0, 0, true);
        }
      }
    }

    const focus = this.getFocusPosition(this.tmpFocusPos);
    this.traffic.updateFixed(dt, focus.x, focus.z);
    this.physics.step();
  }

  /** 按地面距离筛选可交互车辆。 */
  private findNearestVehicle(maxDist: number): VehicleController | null {
    const p = this.player.getPosition(this.tmpFocusPos);
    let best: VehicleController | null = null;
    let bestD = maxDist;
    for (const v of this.vehicles) {
      const vp = v.getPosition();
      const d = Math.hypot(vp.x - p.x, vp.z - p.z);
      if (d < bestD) {
        bestD = d;
        best = v;
      }
    }
    return best;
  }

  /** 将输入和镜头焦点交给车辆。 */
  private enterVehicle(v: VehicleController): void {
    this.mode = 'vehicle';
    this.activeVehicle = v;
    v.setDriven(true);
    this.player.setActive(false);
    this.pushToast('WASD 驾驶，空格键拉手刹', 'info');
    this.emitSnapshot();
  }

  /** 在车辆附近的安全位置恢复步行。 */
  private exitVehicle(): void {
    if (!this.activeVehicle) return;
    const safePos = this.activeVehicle.findSafeExitPosition();
    this.activeVehicle.setDriven(false);
    this.activeVehicle = null;
    this.mode = 'foot';
    this.player.setActive(true, safePos);
    this.emitSnapshot();
  }

  /** 读取当前操作对象的世界坐标。 */
  private getFocusPosition(out: THREE.Vector3): THREE.Vector3 {
    if (this.mode === 'vehicle' && this.activeVehicle) {
      return this.activeVehicle.getPosition(out);
    }
    return this.player.getPosition(out);
  }

  /** 按可用交互的优先顺序生成提示。 */
  private computeInteractionPrompt(): string | null {
    if (this.mode === 'vehicle') {
      return '按 [E] 下车 · [H] 鸣笛 · [R] 扶正车辆';
    }
    const nearCar = this.findNearestVehicle(4.4);
    if (nearCar) {
      return `按 [E] 驾驶 ${nearCar.name}`;
    }
    const p = this.player.getPosition(this.tmpFocusPos);
    if (this.missions.isNearAgency(p.x, p.z)) {
      return '按 [E] 咨询「鹤岗圆梦房产中介」买房';
    }
    return null;
  }

  /** 同步菜单、游戏画面与音效状态。 */
  private emitSnapshot(): void {
    if (this.paused) this.audio.updateEngine(false, 0, 0);
    const pos = this.getFocusPosition(this.tmpFocusPos);
    const headingYaw =
      this.mode === 'vehicle' && this.activeVehicle
        ? this.activeVehicle.getForwardYaw()
        : this.player.yaw;

    const snapshot: GameSnapshot = {
      ready: true,
      hasSave: this.hasSave,
      pointerLocked: this.input.isPointerLocked(),
      paused: this.paused,
      mode: this.mode,
      money: this.missions.money,
      completedMissions: this.missions.completedMissions,
      ownedHouses: [...this.missions.ownedHouses],
      playerX: pos.x,
      playerZ: pos.z,
      cameraYaw: this.cameraCtrl.yaw,
      headingYaw,
      speedKmh: this.activeVehicle?.speedKmh ?? 0,
      vehicleName: this.activeVehicle?.name ?? '',
      district: getDistrictName(pos.x, pos.z),
      timeOfDayHours: this.weather.timeHours,
      timeLabel: this.weather.getTimeLabel(),
      muted: this.audio.muted,
      renderScale: this.renderScale,
      interactionPrompt: this.computeInteractionPrompt(),
      nearAgency: this.missions.isNearAgency(pos.x, pos.z),
      mission: this.missions.activeMission ? { ...this.missions.activeMission } : null,
      vehicles: this.vehicles.map((v) => {
        const vp = v.getPosition();
        return {
          id: v.id,
          name: v.name,
          x: vp.x,
          z: vp.z,
          isCurrent: v === this.activeVehicle,
        };
      }),
      landmarks: LANDMARKS,
      fps: this.currentFps,
    };
    engineEvents.emit('snapshot', snapshot);
  }

  /** 仅在存档提交成功后标记为可续玩。 */
  private async saveNow(): Promise<boolean> {
    const pos = this.getFocusPosition(this.tmpFocusPos);
    const data: SaveData = {
      money: this.missions.money,
      completedMissions: this.missions.completedMissions,
      ownedHouses: [...this.missions.ownedHouses],
      timeOfDayHours: this.weather.timeHours,
      playerPos: { x: pos.x, y: Math.max(1.1, pos.y), z: pos.z },
      vehiclePos: this.vehicles.map((v) => {
        const t = v.chassisBody.translation();
        const r = v.chassisBody.rotation();
        return { id: v.id, x: t.x, y: Math.max(0.85, t.y), z: t.z, qx: r.x, qy: r.y, qz: r.z, qw: r.w };
      }),
      updatedAt: Date.now(),
    };
    const saved = await saveGameToDb(data);
    if (saved) this.hasSave = true;
    return saved;
  }

  /** 将旧存档应用到物理实体。 */
  private applySave(data: SaveData): void {
    this.missions.money = data.money;
    this.missions.completedMissions = data.completedMissions;
    this.missions.ownedHouses = data.ownedHouses ?? [];
    this.weather.timeHours = data.timeOfDayHours ?? 15.5;
    if (data.playerPos) {
      this.player.setActive(true, data.playerPos);
    }
    if (data.vehiclePos) {
      for (const vp of data.vehiclePos) {
        const v = this.vehicles.find((item) => item.id === vp.id);
        if (v) {
          v.chassisBody.setTranslation({ x: vp.x, y: vp.y, z: vp.z }, true);
          v.chassisBody.setRotation({ x: vp.qx, y: vp.qy, z: vp.qz, w: vp.qw }, true);
          v.chassisBody.setLinvel({ x: 0, y: 0, z: 0 }, true);
          v.chassisBody.setAngvel({ x: 0, y: 0, z: 0 }, true);
        }
      }
    }
  }

  /** 注销输入与命令并释放物理和图形资源。 */
  dispose(): void {
    this.destroyed = true;
    cancelAnimationFrame(this.rafId);
    window.removeEventListener('resize', this.handleResize);
    for (const u of this.unsubs) u();
    this.input?.dispose();
    this.player?.dispose();
    for (const v of this.vehicles) v.dispose();
    this.traffic?.dispose();
    this.missions?.dispose();
    this.weather?.dispose();
    this.city?.dispose();
    this.audio.dispose();
    this.physics?.dispose();
    this.renderer.dispose();
    this.renderer.domElement.remove();
  }
}
