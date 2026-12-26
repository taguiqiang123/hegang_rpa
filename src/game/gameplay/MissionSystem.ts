import * as THREE from 'three';
import type { ActiveMissionSnapshot, LandmarkDef } from '../core/types';
import { HOUSE_OFFERS, LANDMARKS } from '../world/CityBlueprint';

export class MissionSystem {
  public money = 120;
  public completedMissions = 0;
  public ownedHouses: string[] = [];
  public activeMission: ActiveMissionSnapshot | null = null;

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

  update(
    dt: number,
    playerX: number,
    playerZ: number,
    speedKmh: number
  ): { completed?: { reward: number; target: string }; expired?: boolean } {
    if (!this.activeMission || !this.targetLandmark) return {};

    this.animTime += dt;
    this.beaconDiamond.rotation.y = this.animTime * 2.2;
    this.beaconDiamond.position.y = 4.0 + Math.sin(this.animTime * 3.5) * 0.45;
    const pulse = 1 + Math.sin(this.animTime * 4) * 0.08;
    this.beaconRing.scale.set(pulse, pulse, 1);

    const dist = Math.hypot(this.targetLandmark.pickupX - playerX, this.targetLandmark.pickupZ - playerZ);
    this.activeMission.distance = Math.round(dist);
    this.activeMission.timeLeft = Math.max(0, this.activeMission.timeLeft - dt);

    if (dist < 6.5 && speedKmh < 35) {
      const speedBonus = this.activeMission.timeLeft > this.activeMission.totalTime * 0.35 ? 40 : 0;
      const reward = this.activeMission.reward + speedBonus;
      const target = this.activeMission.targetName;
      this.money += reward;
      this.completedMissions += 1;
      this.cancelMission();
      return { completed: { reward, target } };
    }

    if (this.activeMission.timeLeft <= 0) {
      this.cancelMission();
      return { expired: true };
    }

    return {};
  }

  dispose(): void {
    for (const d of this.disposables) {
      d.dispose();
    }
  }
}
