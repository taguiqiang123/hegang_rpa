import type { BathServiceKind, GameSnapshot, ToastMessage } from './types';

export interface EngineEvents {
  snapshot: GameSnapshot;
  toast: ToastMessage;
  agencyModal: { open: boolean };
  bathhouseModal: { open: boolean };
}

export interface UiCommands {
  requestPointerLock: void;
  setPaused: boolean;
  toggleMute: void;
  cycleTime: void;
  setRenderScale: number;
  buyHouse: string;
  startBathService: BathServiceKind;
  stopBathing: void;
  startBathQuest: string;
  startMission: void;
  cancelMission: void;
  saveGame: void;
  resetSave: void;
}

type Listener<T> = (payload: T) => void;

export class TypedEventBus<Events extends object> {
  private listeners = new Map<keyof Events, Set<Listener<unknown>>>();

  on<K extends keyof Events>(event: K, fn: Listener<Events[K]>): () => void {
    let set = this.listeners.get(event);
    if (!set) {
      set = new Set();
      this.listeners.set(event, set);
    }
    set.add(fn as Listener<unknown>);
    return () => {
      set?.delete(fn as Listener<unknown>);
    };
  }

  emit<K extends keyof Events>(event: K, payload: Events[K]): void {
    const set = this.listeners.get(event);
    if (!set) return;
    for (const fn of set) {
      (fn as Listener<Events[K]>)(payload);
    }
  }

  clear(): void {
    this.listeners.clear();
  }
}

export const engineEvents = new TypedEventBus<EngineEvents>();
export const uiCommands = new TypedEventBus<UiCommands>();
