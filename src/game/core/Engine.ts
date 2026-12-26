import * as THREE from 'three';
import { TrafficSystem } from '../ai/TrafficSystem';
import { AudioManager } from '../audio/AudioManager';
import { ThirdPersonCamera } from '../camera/ThirdPersonCamera';
import { GameAssets } from './AssetLoader';
import { engineEvents, uiCommands } from './EventBus';
import { InputManager } from './InputManager';
import type { BathServiceKind, ControlMode, GameSnapshot, SaveData } from './types';
import { PlayerController } from '../entities/PlayerController';
import { VEHICLE_PRESETS, VehicleController } from '../entities/VehicleController';
import { MissionSystem } from '../gameplay/MissionSystem';
import { PhysicsWorld } from '../physics/PhysicsWorld';
import { clearGameDb, loadGameFromDb, saveGameToDb } from '../save/SaveManager';
import { buildHegangCity, type CityBuildResult } from '../world/CityBuilder';
import { LANDMARKS, getDistrictName } from '../world/CityBlueprint';
import { createPostPipeline, type PostPipeline } from '../world/PostProcessing';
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
  private modalOpen = false;
  private renderScale = 1.0;
  private post: PostPipeline | null = null;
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
      } else if (exitedLock && !this.modalOpen) {
        this.paused = true;
      }
      this.emitSnapshot();
    });

    this.cameraCtrl = new ThirdPersonCamera(
      this.physics,
      Math.max(1, this.container.clientWidth) / Math.max(1, this.container.clientHeight)
    );
    this.post = createPostPipeline(this.renderer, this.scene, this.cameraCtrl.camera);
    this.updateRendererSize();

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
    this.city.updateEffects(0, pos.x, pos.z, this.weather.getNightFactor());
    for (const vehicle of this.vehicles) vehicle.syncVisual(this.weather.isNight());
    this.needsRender = true;
  }

  /** 集中绑定菜单和游戏命令，销毁时统一退订。 */
  private bindUiCommands(): void {
    this.unsubs.push(
      uiCommands.on('requestPointerLock', () => {
        this.audio.unlock();
        this.paused = false;
        this.modalOpen = false;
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
        const pos = this.getFocusPosition(this.tmpFocusPos);
        this.city.updateEffects(0, pos.x, pos.z, this.weather.getNightFactor());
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
      uiCommands.on('startBathService', (kind) => {
        this.beginBathService(kind);
      }),
      uiCommands.on('stopBathing', () => {
        this.endBathing(true);
      }),
      uiCommands.on('startBathQuest', (questId) => {
        const pos = this.getFocusPosition(this.tmpFocusPos);
        const res = this.missions.startBathQuest(questId, pos.x, pos.z);
        if (res.ok && this.missions.activeMission) {
          this.audio.playChime('start');
          this.pushToast(`已接取澡堂委托：${this.missions.activeMission.title}`, 'info');
        } else {
          this.pushToast(res.reason ?? '暂时无法接取该委托', 'warning');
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
          this.missions.completedBathQuests = [];
          this.missions.bathVip = false;
          this.missions.bathBuff = { active: false, label: '', timeLeft: 0, rewardMultiplier: 1, speedMultiplier: 1 };
          if (this.missions.bathingState?.active) {
            this.endBathing(true);
          }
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
    const pixelRatio = Math.min(window.devicePixelRatio || 1, 2) * this.renderScale;
    this.renderer.setPixelRatio(pixelRatio);
    this.renderer.setSize(w, h, false);
    this.post?.setSize(w, h, pixelRatio);
    this.needsRender = true;
  }

  /** 为提示编号，连续触发时可独立过期。 */
  private pushToast(text: string, tone: 'info' | 'success' | 'warning'): void {
    this.toastId += 1;
    engineEvents.emit('toast', { id: this.toastId, text, tone });
  }

  /** 触发当前帧渲染，带后处理泛光与调色管线。 */
  private renderFrame(): void {
    if (this.post && this.weather) {
      const p = this.getFocusPosition(this.tmpFocusPos);
      const insideBath = this.city?.bathhouse.isInside(p.x, p.z) ?? false;
      const bathSteam = this.missions?.bathingState?.active ? 0.95 : insideBath ? 0.42 : 0;
      this.post.update({
        daylight: this.weather.getDaylight(),
        isNight: this.weather.isNight(),
        bathSteam,
      });
      this.post.render();
    } else {
      this.renderer.render(this.scene, this.cameraCtrl.camera);
    }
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
      if (this.needsRender) this.renderFrame();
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

    this.player.speedMultiplier = this.missions.bathBuff.active ? this.missions.bathBuff.speedMultiplier : 1.0;

    this.accumulator += frameDt;
    while (this.accumulator >= FIXED_DT) {
      this.stepPhysics(FIXED_DT);
      this.accumulator -= FIXED_DT;
    }

    const focusPos = this.getFocusPosition(this.tmpFocusPos);
    this.weather.update(frameDt, focusPos.x, focusPos.z);
    this.city.updateEffects(frameDt, focusPos.x, focusPos.z, this.weather.getNightFactor());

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
      this.activeVehicle?.getForwardYaw(),
      this.player.isBathing
    );

    this.audio.updateEngine(
      this.mode === 'vehicle',
      this.activeVehicle?.speedKmh ?? 0,
      this.activeVehicle?.throttleNorm ?? 0
    );

    // Update mission distance, bathhouse timer & completion
    const mRes = this.missions.update(
      frameDt,
      focusPos.x,
      focusPos.z,
      this.activeVehicle?.speedKmh ?? 0
    );
    if (mRes.bathFinished) {
      this.endBathing(false, mRes.bathFinished.buffLabel);
    }
    if (mRes.stageAdvanced) {
      this.audio.playChime('start');
      this.pushToast(mRes.stageAdvanced, 'info');
      this.emitSnapshot();
    }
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
    this.renderFrame();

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
      if (this.missions.bathingState?.active) {
        this.endBathing(true);
        return;
      }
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
            this.modalOpen = true;
            engineEvents.emit('agencyModal', { open: true });
          } else {
            const bathZone = this.city.bathhouse.getActiveZone(p.x, p.z);
            if (bathZone === 'pool') {
              this.beginBathService('soak');
            } else if (bathZone) {
              this.input.exitPointerLock();
              this.paused = true;
              this.modalOpen = true;
              engineEvents.emit('bathhouseModal', { open: true });
            }
          }
        }
      }
    }
  }

  /** 启动池浴/搓澡/汗蒸，将角色安置至对应体验区。 */
  private beginBathService(kind: BathServiceKind): void {
    if (this.mode === 'vehicle' && this.activeVehicle) {
      this.exitVehicle();
    }
    const res = this.missions.startBathService(kind);
    if (!res.ok) {
      this.pushToast(res.reason ?? '余额不足', 'warning');
      this.emitSnapshot();
      return;
    }

    const z = this.city.bathhouse.zones;
    // Exact Y offsets so seated torso/shoulders/towel emerge above pool water (y=0.20), scrub lies flush on bed, sauna sits on bench
    const seat =
      kind === 'soak'
        ? { x: z.poolSeat.x, y: z.poolWaterY - 0.52, z: z.poolSeat.z, yaw: Math.PI * 0.5 }
        : kind === 'scrub'
          ? { x: -27.8, y: z.scrub.y + 0.92, z: 32.0, yaw: 0 }
          : { x: -16.25, y: z.sauna.y + 0.36, z: 47.8, yaw: -Math.PI * 0.5 };

    this.player.setBathingState(true, seat, kind);
    this.audio.setBathAmbient(true);
    this.audio.playChime('bath');
    this.pushToast(
      `开始「${res.label}」${res.cost ? `(-¥${res.cost})` : '(股东免费)'}，按 [E] 可提前起身`,
      'info'
    );
    this.emitSnapshot();
  }

  /** 结束泡澡并恢复步行控制。 */
  private endBathing(early: boolean, finishedBuffLabel?: string): void {
    const wasKind = this.missions.bathingState?.kind;
    if (early) {
      const res = this.missions.finishBathService(true);
      if (res.finished && res.buffLabel) {
        finishedBuffLabel = res.buffLabel;
      }
    }

    const z = this.city.bathhouse.zones;
    const exitSpot =
      wasKind === 'soak'
        ? { x: z.pool.x, y: z.pool.y + 0.88, z: z.pool.z }
        : wasKind === 'scrub'
          ? { x: z.scrub.x, y: z.scrub.y + 0.88, z: z.scrub.z + 1.2 }
          : { x: z.sauna.x - 1.2, y: z.sauna.y + 0.88, z: z.sauna.z };

    this.player.setBathingState(false, exitSpot);
    this.audio.setBathAmbient(false);
    if (finishedBuffLabel) {
      this.audio.playChime('bath');
      this.pushToast(`舒爽出浴！获得「${finishedBuffLabel}」加成`, 'success');
      void this.saveNow();
    } else if (early) {
      this.pushToast('已提前离开浴池', 'info');
    }
    this.emitSnapshot();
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
    if (this.missions.bathingState?.active) {
      return `正在${this.missions.bathingState.label} · 按 [E] 起身`;
    }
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
    const bathZone = this.city.bathhouse.getActiveZone(p.x, p.z);
    if (bathZone === 'pool') {
      return this.missions.bathVip ? '按 [E] 下大池泡澡放松 (股东免费)' : '按 [E] 下大池泡澡放松 (¥18)';
    }
    if (bathZone === 'reception') {
      return '按 [E] 打开「禧龙大众浴池」洗浴与委托面板';
    }
    if (bathZone === 'scrub') {
      return '按 [E] 找张大爷搓澡 / 接取澡堂委托';
    }
    if (bathZone === 'sauna') {
      return '按 [E] 体验松木汗蒸 / 查看浴池服务';
    }
    return null;
  }

  /** 同步菜单、游戏画面与音效状态。 */
  private emitSnapshot(): void {
    if (this.paused) {
      this.audio.updateEngine(false, 0, 0);
      this.audio.setBathAmbient(false);
    }
    const pos = this.getFocusPosition(this.tmpFocusPos);
    const headingYaw =
      this.mode === 'vehicle' && this.activeVehicle
        ? this.activeVehicle.getForwardYaw()
        : this.player.yaw;

    const bathZone = this.mode === 'foot' ? this.city.bathhouse.getActiveZone(pos.x, pos.z) : null;
    const bs = this.missions.bathingState;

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
      nearBathhouseZone: bathZone,
      isBathing: Boolean(bs?.active),
      bathLabel: bs?.label ?? '',
      bathProgress: bs && bs.duration > 0 ? Math.min(1, bs.elapsed / bs.duration) : 0,
      bathBuff: this.missions.bathBuff.active ? { ...this.missions.bathBuff } : null,
      bathVip: this.missions.bathVip,
      completedBathQuests: this.missions.completedBathQuests.length,
      bathQuests: this.missions.getBathQuestsSummary(),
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
      completedBathQuests: [...this.missions.completedBathQuests],
      bathVip: this.missions.bathVip,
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
    this.missions.completedBathQuests = data.completedBathQuests ?? [];
    this.missions.bathVip = Boolean(data.bathVip);
    this.weather.timeHours = data.timeOfDayHours ?? 15.5;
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
    if (data.playerPos) {
      const safePos = { ...data.playerPos };
      // Prevent restoring inside a parked vehicle collider (e.g., if saved mid-drive)
      for (const v of this.vehicles) {
        const vp = v.chassisBody.translation();
        if (Math.hypot(safePos.x - vp.x, safePos.z - vp.z) < 2.8) {
          safePos.x = vp.x - 2.9;
          safePos.y = Math.max(1.05, safePos.y);
        }
      }
      this.player.setActive(true, safePos);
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
    this.post?.dispose();
    this.audio.dispose();
    this.physics?.dispose();
    this.renderer.dispose();
    this.renderer.domElement.remove();
  }
}
