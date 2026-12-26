import * as THREE from 'three';
import type {
  ActiveMissionSnapshot,
  BathBuffSnapshot,
  BathQuestSummary,
  BathServiceKind,
  LandmarkDef,
} from '../core/types';
import { HOUSE_OFFERS, LANDMARKS } from '../world/CityBlueprint';

export interface BathServiceDef {
  kind: BathServiceKind;
  name: string;
  price: number;
  duration: number;
  buffLabel: string;
  buffDuration: number;
  speedMultiplier: number;
  rewardMultiplier: number;
  desc: string;
}

export interface BathQuestDef {
  id: string;
  title: string;
  giver: string;
  desc: string;
  targetLandmarkId: string;
  reward: number;
  bonusText: string;
  totalTime: number;
}

export const BATH_SERVICES: BathServiceDef[] = [
  {
    kind: 'soak',
    name: '大池泡澡放松',
    price: 18,
    duration: 8,
    buffLabel: '神清气爽',
    buffDuration: 180,
    speedMultiplier: 1.14,
    rewardMultiplier: 1.25,
    desc: '在42°C热汤池里彻底泡透，恢复精力并提升25%跑单收益。',
  },
  {
    kind: 'scrub',
    name: '东北搓澡 + 敲背',
    price: 48,
    duration: 10,
    buffLabel: '通体舒泰',
    buffDuration: 240,
    speedMultiplier: 1.18,
    rewardMultiplier: 1.35,
    desc: '老师傅亲自上手去尘搓背，奔跑更快，订单收益+35%！',
  },
  {
    kind: 'sauna',
    name: '全套汗蒸 + 药浴',
    price: 88,
    duration: 12,
    buffLabel: '元气满格',
    buffDuration: 300,
    speedMultiplier: 1.22,
    rewardMultiplier: 1.50,
    desc: '松木汗蒸配中药汤池，满血复活，全城跑单收益+50%！',
  },
];

export const BATH_QUESTS: BathQuestDef[] = [
  {
    id: 'bq-supplies',
    title: '澡堂急缺：抢购搓澡巾与冰汽水',
    giver: '搓澡张大爷',
    desc: '前往比优特时代广场超市抢购搓澡巾与冰汽水，再送回禧龙大众浴池。',
    targetLandmarkId: 'lm-store',
    reward: 260,
    bonusText: '解锁澡堂老客好感 + ¥260',
    totalTime: 135,
  },
  {
    id: 'bq-vip',
    title: '老铁下班局：接贵宾回浴池泡澡',
    giver: '老板娘',
    desc: '前往新世纪广场地球仪雕塑接贵宾老铁，安全护送回禧龙大众浴池。',
    targetLandmarkId: 'lm-plaza',
    reward: 340,
    bonusText: '丰厚车费 + ¥340',
    totalTime: 120,
  },
  {
    id: 'bq-boiler',
    title: '锅炉告急！供暖站抢修蒸汽阀',
    giver: '老板娘',
    desc: '火速赶往北方一号供暖站取回备用蒸汽阀并送回禧龙大众浴池！',
    targetLandmarkId: 'lm-heating',
    reward: 500,
    bonusText: '成为荣誉股东：永久免费泡澡！',
    totalTime: 150,
  },
];

export interface MissionUpdateResult {
  completed?: { reward: number; target: string; questId?: string; unlockedVip?: boolean };
  expired?: boolean;
  stageAdvanced?: string;
  bathFinished?: { buffLabel: string };
  buffExpired?: boolean;
}

const BATH_RETURN_X = -11.5;
const BATH_RETURN_Z = 40;

export class MissionSystem {
  public money = 120;
  public completedMissions = 0;
  public ownedHouses: string[] = [];
  public activeMission: ActiveMissionSnapshot | null = null;

  public bathVip = false;
  public completedBathQuests: string[] = [];
  public bathBuff: BathBuffSnapshot = {
    active: false,
    label: '',
    timeLeft: 0,
    rewardMultiplier: 1,
    speedMultiplier: 1,
  };
  public bathingState: {
    active: boolean;
    kind: BathServiceKind;
    label: string;
    elapsed: number;
    duration: number;
  } | null = null;

  private beaconGroup: THREE.Group;
  private beaconRing: THREE.Mesh;
  private beaconDiamond: THREE.Mesh;
  private beaconMat: THREE.MeshBasicMaterial;
  private targetLandmark: LandmarkDef | null = null;
  private missionCounter = 0;
  private animTime = 0;
  private disposables: Array<{ dispose: () => void }> = [];

  constructor(scene: THREE.Scene) {
    this.beaconGroup = new THREE.Group();
    this.beaconGroup.visible = false;

    const track = <T extends { dispose: () => void }>(d: T): T => {
      this.disposables.push(d);
      return d;
    };

    this.beaconMat = track(
      new THREE.MeshBasicMaterial({
        color: 0x35ff9b,
        transparent: true,
        opacity: 0.36,
        side: THREE.DoubleSide,
        depthWrite: false,
      })
    );
    const pillar = new THREE.Mesh(track(new THREE.CylinderGeometry(3.2, 3.2, 28, 16, 1, true)), this.beaconMat);
    pillar.position.y = 14;

    this.beaconRing = new THREE.Mesh(
      track(new THREE.RingGeometry(2.8, 3.8, 24)),
      track(new THREE.MeshBasicMaterial({ color: 0x55ffb0, side: THREE.DoubleSide }))
    );
    this.beaconRing.rotation.x = -Math.PI / 2;
    this.beaconRing.position.y = 0.08;

    this.beaconDiamond = new THREE.Mesh(
      track(new THREE.OctahedronGeometry(1.1, 0)),
      track(new THREE.MeshBasicMaterial({ color: 0xffdf4d }))
    );
    this.beaconDiamond.position.y = 4.2;

    this.beaconGroup.add(pillar, this.beaconRing, this.beaconDiamond);
    scene.add(this.beaconGroup);
  }

  /** Returns UI-ready summary items for all three bathhouse quests. */
  getBathQuestsSummary(): BathQuestSummary[] {
    return BATH_QUESTS.map((q) => ({
      id: q.id,
      title: q.title,
      giver: q.giver,
      desc: q.desc,
      reward: q.reward,
      bonusText: q.bonusText,
      completed: this.completedBathQuests.includes(q.id),
      active: this.activeMission?.kind === 'bath_quest' && this.activeMission.questId === q.id,
    }));
  }

  /** Starts a paid (or VIP-free) bathhouse service session and begins its progress timer. */
  startBathService(
    kind: BathServiceKind
  ): { ok: boolean; reason?: string; duration?: number; label?: string; cost?: number } {
    const svc = BATH_SERVICES.find((s) => s.kind === kind);
    if (!svc) return { ok: false, reason: '未找到该洗浴服务' };
    if (this.bathingState?.active) return { ok: false, reason: '正在洗浴舒缓中' };

    const cost = this.bathVip ? 0 : svc.price;
    if (this.money < cost) {
      return { ok: false, reason: `余额不足，还差 ¥${cost - this.money}` };
    }

    this.money -= cost;
    this.bathingState = {
      active: true,
      kind: svc.kind,
      label: svc.name,
      elapsed: 0,
      duration: svc.duration,
    };

    return {
      ok: true,
      duration: svc.duration,
      label: svc.name,
      cost,
    };
  }

  /**
   * Completes or exits an active bathhouse service session.
   * Normal completion grants the full buff; exiting early only grants a proportional buff if >=50% soaked.
   */
  finishBathService(early = false): { finished: boolean; buffLabel?: string } {
    if (!this.bathingState || !this.bathingState.active) {
      return { finished: false };
    }

    const session = this.bathingState;
    const svc = BATH_SERVICES.find((s) => s.kind === session.kind);
    this.bathingState = null;

    if (!svc) {
      return { finished: true };
    }

    const progress = session.duration > 0 ? session.elapsed / session.duration : 1;
    if (early && progress < 0.5) {
      return { finished: true };
    }

    const durationScale = early ? Math.min(1, progress) : 1;
    this.bathBuff = {
      active: true,
      label: svc.buffLabel,
      timeLeft: Math.round(svc.buffDuration * durationScale),
      rewardMultiplier: svc.rewardMultiplier,
      speedMultiplier: svc.speedMultiplier,
    };

    return { finished: true, buffLabel: svc.buffLabel };
  }

  /** Starts one of the multi-stage bathhouse errand/escort/repair quests. */
  startBathQuest(questId: string, playerX: number, playerZ: number): { ok: boolean; reason?: string } {
    if (this.activeMission) {
      return { ok: false, reason: '当前已有进行中的任务，请先完成或取消' };
    }

    const quest = BATH_QUESTS.find((q) => q.id === questId);
    if (!quest) return { ok: false, reason: '未找到该澡堂委托' };
    if (this.completedBathQuests.includes(quest.id)) {
      return { ok: false, reason: '您已完成该澡堂委托！' };
    }

    const landmark = LANDMARKS.find((l) => l.id === quest.targetLandmarkId);
    if (!landmark) return { ok: false, reason: '未找到委托目标地点' };

    this.targetLandmark = landmark;
    const dist = Math.hypot(landmark.pickupX - playerX, landmark.pickupZ - playerZ);
    this.missionCounter += 1;

    this.activeMission = {
      id: `m-${this.missionCounter}`,
      kind: 'bath_quest',
      title: quest.title,
      targetName: landmark.name,
      targetX: landmark.pickupX,
      targetZ: landmark.pickupZ,
      reward: quest.reward,
      timeLeft: quest.totalTime,
      totalTime: quest.totalTime,
      distance: Math.round(dist),
      questId: quest.id,
      stage: 'pickup',
    };

    this.beaconGroup.position.set(landmark.pickupX, 0, landmark.pickupZ);
    this.beaconGroup.visible = true;
    this.beaconMat.color.setHex(0x4be2d8);
    return { ok: true };
  }

  startRandomMission(playerX: number, playerZ: number, inTaxi: boolean): ActiveMissionSnapshot {
    const candidates = LANDMARKS.filter((lm) => {
      const d = Math.hypot(lm.pickupX - playerX, lm.pickupZ - playerZ);
      return d > 105;
    });
    const pool = candidates.length > 0 ? candidates : LANDMARKS;
    const chosen = pool[Math.floor(Math.random() * pool.length)];

    this.targetLandmark = chosen;
    const dist = Math.hypot(chosen.pickupX - playerX, chosen.pickupZ - playerZ);
    const kind: 'delivery' | 'taxi' = inTaxi ? 'taxi' : 'delivery';
    const baseReward = Math.round((dist * 0.72 + 80) / 10) * 10;
    const totalTime = Math.max(45, Math.round(dist * 0.42 + 28));

    this.missionCounter += 1;
    this.activeMission = {
      id: `m-${this.missionCounter}`,
      kind,
      title: kind === 'taxi' ? `拉客前往：${chosen.name}` : `加急外卖送往：${chosen.name}`,
      targetName: chosen.name,
      targetX: chosen.pickupX,
      targetZ: chosen.pickupZ,
      reward: baseReward,
      timeLeft: totalTime,
      totalTime,
      distance: Math.round(dist),
    };

    this.beaconGroup.position.set(chosen.pickupX, 0, chosen.pickupZ);
    this.beaconGroup.visible = true;
    this.beaconMat.color.setHex(kind === 'taxi' ? 0xffd23f : 0x35ff9b);
    return this.activeMission;
  }

  cancelMission(): void {
    this.activeMission = null;
    this.targetLandmark = null;
    this.beaconGroup.visible = false;
  }

  isNearAgency(x: number, z: number): boolean {
    const agency = LANDMARKS.find((l) => l.type === 'agency');
    if (!agency) return false;
    return Math.hypot(x - agency.pickupX, z - agency.pickupZ) < 9.0;
  }

  buyHouse(houseId: string): { ok: boolean; reason?: string; houseName?: string } {
    const offer = HOUSE_OFFERS.find((h) => h.id === houseId);
    if (!offer) return { ok: false, reason: '未找到该房源' };
    if (this.ownedHouses.includes(offer.id)) {
      return { ok: false, reason: '您已经买下这套房子啦！' };
    }
    if (this.money < offer.price) {
      return { ok: false, reason: `余额不足，还差 ¥${offer.price - this.money}` };
    }
    this.money -= offer.price;
    this.ownedHouses.push(offer.id);
    return { ok: true, houseName: offer.name };
  }

  update(dt: number, playerX: number, playerZ: number, speedKmh: number): MissionUpdateResult {
    const result: MissionUpdateResult = {};

    // Update bathhouse buff countdown
    if (this.bathBuff.active) {
      this.bathBuff.timeLeft = Math.max(0, this.bathBuff.timeLeft - dt);
      if (this.bathBuff.timeLeft <= 0) {
        this.bathBuff = {
          active: false,
          label: '',
          timeLeft: 0,
          rewardMultiplier: 1,
          speedMultiplier: 1,
        };
        result.buffExpired = true;
      }
    }

    // Update ongoing bathhouse soak/scrub/sauna timer
    if (this.bathingState?.active) {
      this.bathingState.elapsed += dt;
      if (this.bathingState.elapsed >= this.bathingState.duration) {
        const done = this.finishBathService(false);
        if (done.finished && done.buffLabel) {
          result.bathFinished = { buffLabel: done.buffLabel };
        }
      }
    }

    if (!this.activeMission || !this.targetLandmark) {
      return result;
    }

    this.animTime += dt;
    this.beaconDiamond.rotation.y = this.animTime * 2.2;
    this.beaconDiamond.position.y = 4.0 + Math.sin(this.animTime * 3.5) * 0.45;
    const pulse = 1 + Math.sin(this.animTime * 4) * 0.08;
    this.beaconRing.scale.set(pulse, pulse, 1);

    const dist = Math.hypot(this.activeMission.targetX - playerX, this.activeMission.targetZ - playerZ);
    this.activeMission.distance = Math.round(dist);
    this.activeMission.timeLeft = Math.max(0, this.activeMission.timeLeft - dt);

    const rewardMult = this.bathBuff.active ? this.bathBuff.rewardMultiplier : 1;

    if (this.activeMission.kind === 'bath_quest') {
      if (this.activeMission.stage === 'pickup' && dist < 7.0) {
        this.activeMission.stage = 'return';
        this.activeMission.targetX = BATH_RETURN_X;
        this.activeMission.targetZ = BATH_RETURN_Z;
        this.activeMission.targetName = '返回 禧龙大众浴池';
        this.activeMission.distance = Math.round(Math.hypot(BATH_RETURN_X - playerX, BATH_RETURN_Z - playerZ));
        this.targetLandmark = LANDMARKS.find((l) => l.id === 'lm-bath') ?? this.targetLandmark;
        this.beaconGroup.position.set(BATH_RETURN_X, 0, BATH_RETURN_Z);
        this.beaconMat.color.setHex(0x4be2d8);
        result.stageAdvanced = '已取货/接到客人！火速返回禧龙大众浴池';
        return result;
      }

      if (this.activeMission.stage === 'return' && dist < 7.0) {
        const reward = Math.round(this.activeMission.reward * rewardMult);
        const target = this.activeMission.targetName;
        const questId = this.activeMission.questId;
        this.money += reward;
        this.completedMissions += 1;
        if (questId && !this.completedBathQuests.includes(questId)) {
          this.completedBathQuests.push(questId);
        }
        const unlockedVip = questId === 'bq-boiler';
        if (unlockedVip) {
          this.bathVip = true;
        }
        this.cancelMission();
        result.completed = { reward, target, questId, unlockedVip };
        return result;
      }
    } else if (dist < 6.5 && speedKmh < 35) {
      const speedBonus = this.activeMission.timeLeft > this.activeMission.totalTime * 0.35 ? 40 : 0;
      const reward = Math.round((this.activeMission.reward + speedBonus) * rewardMult);
      const target = this.activeMission.targetName;
      this.money += reward;
      this.completedMissions += 1;
      this.cancelMission();
      result.completed = { reward, target };
      return result;
    }

    if (this.activeMission.timeLeft <= 0) {
      this.cancelMission();
      result.expired = true;
      return result;
    }

    return result;
  }

  dispose(): void {
    for (const d of this.disposables) {
      d.dispose();
    }
  }
}
