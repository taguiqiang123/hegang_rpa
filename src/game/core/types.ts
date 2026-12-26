export type ControlMode = 'foot' | 'vehicle';

export type TimePreset = 'dawn' | 'noon' | 'dusk' | 'night';

export interface Vec2 {
  x: number;
  z: number;
}

export interface LandmarkDef {
  id: string;
  name: string;
  type: 'bbq' | 'bathhouse' | 'store' | 'agency' | 'heating' | 'apartment' | 'plaza' | 'station';
  x: number;
  z: number;
  pickupX: number;
  pickupZ: number;
  signText: string;
  signColor: string;
  district: string;
}

export type BuildingModelKey =
  | 'bld_hg_bank'
  | 'bld_hg_hospital'
  | 'bld_hg_blue_hotel'
  | 'bld_hg_curtain'
  | 'bld_hg_cupola'
  | 'bld_hg_shop_row'
  | 'bld_hg_old_brick'
  | 'bld_hg_heating';

export interface BuildingCatalogEntry {
  width: number;
  depth: number;
  height: number;
}

export interface VehicleSpecEntry {
  width: number;
  length: number;
  height: number;
  wheelX: number;
  wheelZFront: number;
  wheelZRear: number;
  wheelRadius: number;
  axleY: number;
}

export interface BuildingDef {
  id: string;
  model: BuildingModelKey;
  x: number;
  z: number;
  rotY: number;
  scale?: number;
  signText?: string;
  signColor?: string;
}

export interface RoadLineDef {
  axis: 'x' | 'z';
  coord: number;
  min: number;
  max: number;
  width: number;
}

export interface HouseOffer {
  id: string;
  name: string;
  price: number;
  desc: string;
}

export type BathServiceKind = 'soak' | 'scrub' | 'sauna';

export type BathZoneKind = 'reception' | 'pool' | 'scrub' | 'sauna';

export interface BathBuffSnapshot {
  active: boolean;
  label: string;
  timeLeft: number;
  rewardMultiplier: number;
  speedMultiplier: number;
}

export interface BathQuestSummary {
  id: string;
  title: string;
  giver: string;
  desc: string;
  reward: number;
  bonusText: string;
  completed: boolean;
  active: boolean;
}

export interface ActiveMissionSnapshot {
  id: string;
  kind: 'delivery' | 'taxi' | 'bath_quest';
  title: string;
  targetName: string;
  targetX: number;
  targetZ: number;
  reward: number;
  timeLeft: number;
  totalTime: number;
  distance: number;
  questId?: string;
  stage?: 'pickup' | 'return';
}

export interface VehicleMarker {
  id: string;
  name: string;
  x: number;
  z: number;
  isCurrent: boolean;
}

export interface ToastMessage {
  id: number;
  text: string;
  tone: 'info' | 'success' | 'warning';
}

export interface GameSnapshot {
  ready: boolean;
  /** 是否有可恢复的本地进度，用于区分开始与继续。 */
  hasSave: boolean;
  pointerLocked: boolean;
  paused: boolean;
  mode: ControlMode;
  money: number;
  completedMissions: number;
  ownedHouses: string[];
  playerX: number;
  playerZ: number;
  cameraYaw: number;
  headingYaw: number;
  speedKmh: number;
  vehicleName: string;
  district: string;
  timeOfDayHours: number;
  timeLabel: string;
  muted: boolean;
  renderScale: number;
  interactionPrompt: string | null;
  nearAgency: boolean;
  nearBathhouseZone: BathZoneKind | null;
  isBathing: boolean;
  bathLabel: string;
  bathProgress: number;
  bathBuff: BathBuffSnapshot | null;
  bathVip: boolean;
  completedBathQuests: number;
  bathQuests: BathQuestSummary[];
  mission: ActiveMissionSnapshot | null;
  vehicles: VehicleMarker[];
  landmarks: LandmarkDef[];
  fps: number;
}

export interface SaveData {
  money: number;
  completedMissions: number;
  ownedHouses: string[];
  completedBathQuests?: string[];
  bathVip?: boolean;
  timeOfDayHours: number;
  playerPos: { x: number; y: number; z: number };
  vehiclePos: Array<{ id: string; x: number; y: number; z: number; qx: number; qy: number; qz: number; qw: number }>;
  updatedAt: number;
}
