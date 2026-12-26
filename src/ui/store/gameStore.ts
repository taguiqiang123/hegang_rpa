import { defineStore } from 'pinia';
import { ref } from 'vue';
import { engineEvents, uiCommands } from '../../game/core/EventBus';
import type { GameSnapshot, ToastMessage } from '../../game/core/types';
import { LANDMARKS } from '../../game/world/CityBlueprint';

export const useGameStore = defineStore('game', () => {
  const snapshot = ref<GameSnapshot>({
    ready: false,
    hasSave: false,
    pointerLocked: false,
    paused: false,
    mode: 'foot',
    money: 120,
    completedMissions: 0,
    ownedHouses: [],
    playerX: -11,
    playerZ: -18,
    cameraYaw: 0,
    headingYaw: 0,
    speedKmh: 0,
    vehicleName: '',
    district: '向阳中心广场',
    timeOfDayHours: 15.5,
    timeLabel: '夏日白昼',
    muted: false,
    renderScale: 1.0,
    interactionPrompt: null,
    nearAgency: false,
    nearBathhouseZone: null,
    isBathing: false,
    bathLabel: '',
    bathProgress: 0,
    bathBuff: null,
    bathVip: false,
    completedBathQuests: 0,
    bathQuests: [],
    mission: null,
    vehicles: [],
    landmarks: LANDMARKS,
    fps: 60,
  });

  const toasts = ref<ToastMessage[]>([]);
  const agencyOpen = ref(false);
  const bathhouseOpen = ref(false);
  let initialized = false;

  /** 只订阅一次引擎事件，避免重复渲染提示。 */
  function initBridge(): void {
    if (initialized) return;
    initialized = true;

    engineEvents.on('snapshot', (s) => {
      snapshot.value = s;
    });

    engineEvents.on('toast', (msg) => {
      // 同类时段切换等提示替换旧条，避免连按时刷屏堆积。
      if (msg.text.startsWith('时段切换：')) {
        toasts.value = toasts.value.filter((t) => !t.text.startsWith('时段切换：'));
      }
      toasts.value.push(msg);
      if (toasts.value.length > 4) {
        toasts.value.shift();
      }
      window.setTimeout(() => {
        toasts.value = toasts.value.filter((t) => t.id !== msg.id);
      }, 4200);
    });

    engineEvents.on('agencyModal', ({ open }) => {
      agencyOpen.value = open;
    });

    engineEvents.on('bathhouseModal', ({ open }) => {
      bathhouseOpen.value = open;
    });
  }

  /** 从中介返回后恢复游戏和鼠标控制。 */
  function closeAgency(): void {
    agencyOpen.value = false;
    uiCommands.emit('requestPointerLock', undefined);
  }

  /** 从浴池面板返回后恢复游戏和鼠标控制。 */
  function closeBathhouse(): void {
    bathhouseOpen.value = false;
    uiCommands.emit('requestPointerLock', undefined);
  }

  return {
    snapshot,
    toasts,
    agencyOpen,
    bathhouseOpen,
    initBridge,
    closeAgency,
    closeBathhouse,
  };
});
