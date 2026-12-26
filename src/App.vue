<template>
  <main class="game-shell">
    <div ref="canvasHost" class="canvas-host"></div>

    <HudOverlay v-if="store.snapshot.ready && !store.snapshot.paused"
      :snapshot="store.snapshot" :toasts="store.toasts" />

    <PauseMenu :snapshot="store.snapshot" :agency-open="store.agencyOpen"
      :bathhouse-open="store.bathhouseOpen" :loading-error="loadingError" :progress="progress" />

    <AgencyModal
      :open="store.agencyOpen"
      :money="store.snapshot.money"
      :owned-houses="store.snapshot.ownedHouses"
      @buy="handleBuyHouse"
      @close="store.closeAgency"
    />

    <BathhouseModal
      :open="store.bathhouseOpen"
      :money="store.snapshot.money"
      :bath-vip="store.snapshot.bathVip"
      :bath-buff="store.snapshot.bathBuff"
      :bath-quests="store.snapshot.bathQuests"
      :has-active-mission="Boolean(store.snapshot.mission)"
      @service="handleBathService"
      @quest="handleBathQuest"
      @close="store.closeBathhouse"
    />
    <div v-if="store.snapshot.paused && store.toasts.length" class="notice" role="status">
      {{ store.toasts.at(-1)?.text }}
    </div>
  </main>
</template>

<script setup lang="ts">
import { onBeforeUnmount, onMounted, ref } from 'vue';
import type { GameEngine } from './game/core/Engine';
import { uiCommands } from './game/core/EventBus';
import type { BathServiceKind } from './game/core/types';
import AgencyModal from './ui/components/AgencyModal.vue';
import BathhouseModal from './ui/components/BathhouseModal.vue';
import HudOverlay from './ui/components/HudOverlay.vue';
import PauseMenu from './ui/components/PauseMenu.vue';
import { useGameStore } from './ui/store/gameStore';

const canvasHost = ref<HTMLElement | null>(null);
const store = useGameStore();
const progress = ref(0);
const loadingError = ref(false);
let engine: GameEngine | null = null;

/** 购房只传房源编号，成交价格和余额由引擎校验。 */
function handleBuyHouse(houseId: string): void {
  uiCommands.emit('buyHouse', houseId);
}

/** 启动泡澡/搓澡/汗蒸服务。 */
function handleBathService(kind: BathServiceKind): void {
  uiCommands.emit('startBathService', kind);
}

/** 接取大众浴池专属任务。 */
function handleBathQuest(questId: string): void {
  uiCommands.emit('startBathQuest', questId);
}

/** 保留最后一段进度给场景装配、物理初始化和读档。 */
function reportProgress(loaded: number, total: number): void {
  progress.value = Math.max(progress.value, Math.round(loaded / total * 95));
}

/** 首屏先挂载封面，独立加载三维引擎；失败时保留重试入口。 */
onMounted(async () => {
  store.initBridge();
  try {
    const { GameEngine } = await import('./game/core/Engine');
    if (!canvasHost.value) return;
    engine = new GameEngine(canvasHost.value);
    await engine.init(reportProgress);
  } catch (error) {
    console.error('鹤岗街区初始化失败', error);
    loadingError.value = true;
  }
});

/** 释放游戏场景及全局输入监听。 */
onBeforeUnmount(() => {
  engine?.dispose();
  engine = null;
});
</script>

<style scoped>
.game-shell, .canvas-host { position: relative; width: 100%; height: 100%; overflow: hidden; }
/* 像素比仅控制缓冲区分辨率，布局始终占满视口。 */
.canvas-host :deep(canvas) { width: 100%; height: 100%; }
.notice {
  position: fixed;
  z-index: 50;
  top: 5%;
  left: 50%;
  transform: translateX(-50%);
  max-width: 80vw;
  background: rgb(12 21 29 / 94%);
  color: var(--paper);
  padding: 12px 20px;
  border-radius: 5px;
  box-shadow: var(--shadow);
  font-size: 14px;
  pointer-events: none;
}
</style>
