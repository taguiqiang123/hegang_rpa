<template>
  <section v-if="visible" :class="['menu', { cover: !started, detail: panel }]" aria-label="游戏菜单">
    <div class="utilities" v-if="!panel">
      <button class="icon-button" :disabled="!snapshot.ready" :title="snapshot.muted ? '开启声音' : '静音'"
        @click="uiCommands.emit('toggleMute', undefined)">
        <GameIcon :name="snapshot.muted ? 'muted' : 'sound'" />
      </button>
      <button v-if="canFullscreen" class="icon-button" :title="fullscreen ? '退出全屏' : '进入全屏'" @click="toggleFullscreen">
        <GameIcon :name="fullscreen ? 'shrink' : 'expand'" />
      </button>
    </div>
    <div class="main" v-if="!panel">
      <GameTitle v-if="!started" />
      <h1 v-else class="paused-title">游戏暂停</h1>
      <div class="choices" v-if="snapshot.ready" ref="choices">
        <button class="play-btn" @click="play">
          <GameIcon name="play" :size="23" />{{ started || snapshot.hasSave ? '继续游戏' : '开始游戏' }}
          <kbd>Enter <GameIcon name="enter" :size="14" /></kbd>
        </button>
        <button v-for="item in items" :key="item.key" class="choice" @click="panel = item.key">
          <GameIcon :name="item.icon" />{{ item.label }}
        </button>
      </div>
      <div v-else-if="loadingError" class="loading" role="alert">
        无法加载街区，请检查网络和 WebGL 支持。
        <button class="action primary" @click="reload">重新加载</button>
      </div>
      <div v-else class="loading" role="status">
        <span>正在加载鹤岗街区 <b>{{ progress }}%</b></span>
        <progress :value="progress" max="100"></progress>
      </div>
    </div>
    <MenuPanel v-else :section="panel" :snapshot="snapshot" @back="closePanel" />
    <footer v-if="snapshot.ready && !panel">
      <div class="hints"><kbd>↑</kbd><kbd>↓</kbd> 选择 <kbd>Enter</kbd> 确认</div>
      <div class="location">
        <GameIcon name="pin" :size="18" />{{ snapshot.district }}
        <i></i><GameIcon :name="isNight(snapshot) ? 'moon' : 'sun'" :size="18" />
        <time>{{ formatClock(snapshot.timeOfDayHours) }}</time>
      </div>
    </footer>
  </section>
</template>

<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue';
import { uiCommands } from '../../game/core/EventBus';
import type { GameSnapshot } from '../../game/core/types';
import GameIcon from './GameIcon.vue';
import GameTitle from './GameTitle.vue';
import MenuPanel from './MenuPanel.vue';
import { formatClock, isNight } from '../display';

const props = defineProps<{
  snapshot: GameSnapshot;
  agencyOpen: boolean;
  bathhouseOpen: boolean;
  progress: number;
  loadingError: boolean;
}>();

const items = [
  { key: 'guide', label: '操作指南', icon: 'keyboard' },
  { key: 'settings', label: '游戏设置', icon: 'settings' },
  { key: 'save', label: '存档管理', icon: 'save' },
] as const;
const panel = ref<typeof items[number]['key'] | null>(null);
const choices = ref<HTMLElement>();
const started = ref(false);
const visible = computed(() => !props.snapshot.ready || (props.snapshot.paused && !props.agencyOpen && !props.bathhouseOpen));
const canFullscreen = document.fullscreenEnabled;
const fullscreen = ref(Boolean(document.fullscreenElement));

/** 从封面进入一次后，暂停只覆盖实时街景，保留当前镜头。 */
watch(visible, (shown) => {
  if (!shown) {
    started.value = true;
    panel.value = null;
  }
});

/** 由玩家手势同步发起指针锁定，以便浏览器允许相对鼠标输入。 */
function play(): void {
  uiCommands.emit('requestPointerLock', undefined);
}

/** 重建资源管理器，避免重试时沿用已失败的加载队列。 */
function reload(): void {
  window.location.reload();
}

/** 同步浏览器快捷键和全屏按钮触发的状态变化。 */
function syncFullscreen(): void {
  fullscreen.value = Boolean(document.fullscreenElement);
}

/** 在浏览器拒绝全屏时保留窗口模式。 */
async function toggleFullscreen(): Promise<void> {
  try {
    if (document.fullscreenElement) await document.exitFullscreen();
    else await document.documentElement.requestFullscreen();
  } catch {
    syncFullscreen();
  }
}

/** 子菜单返回时将焦点放回原来的选项。 */
async function closePanel(): Promise<void> {
  const index = items.findIndex((item) => item.key === panel.value);
  panel.value = null;
  await nextTick();
  choices.value?.querySelectorAll('button')[index + 1]?.focus();
}

/** 方向键循环选择，回车由原生按钮处理，首次进入时默认开始游戏。 */
function navigate(e: KeyboardEvent): void {
  if (!visible.value || !props.snapshot.ready || panel.value || !choices.value || e.defaultPrevented) return;
  if (e.code === 'Enter' && !(document.activeElement instanceof HTMLButtonElement)) {
    e.preventDefault();
    if (!e.repeat) play();
  }
  if (e.code !== 'ArrowDown' && e.code !== 'ArrowUp') return;
  e.preventDefault();
  const buttons = [...choices.value.querySelectorAll('button')];
  const index = Math.max(0, buttons.indexOf(document.activeElement as HTMLButtonElement));
  buttons[(index + (e.code === 'ArrowDown' ? 1 : -1) + buttons.length) % buttons.length].focus();
}

/** 监听菜单导航和用户主动退出全屏。 */
onMounted(() => {
  window.addEventListener('keydown', navigate);
  document.addEventListener('fullscreenchange', syncFullscreen);
});

/** 移除菜单专用的全局监听。 */
onBeforeUnmount(() => {
  window.removeEventListener('keydown', navigate);
  document.removeEventListener('fullscreenchange', syncFullscreen);
});
</script>

<style scoped>
.menu {
  --margin: clamp(32px, 6.2vw, 144px);
  position: fixed;
  z-index: 30;
  inset: 0;
  display: flex;
  align-items: center;
  padding-left: var(--margin);
  isolation: isolate;
  user-select: none;
  background: linear-gradient(90deg, rgb(6 15 22 / 94%), rgb(6 15 22 / 55%) 44%, rgb(6 15 22 / 15%));
}
.cover { background: var(--ink) url('/hegang.png') 55% 32% / cover no-repeat; }
.menu::before {
  position: absolute;
  inset: 0;
  z-index: -1;
  content: '';
  background: linear-gradient(to top, rgb(6 14 21 / 90%), transparent 18%),
    linear-gradient(90deg, rgb(5 14 22 / 56%), rgb(5 14 22 / 52%) 20%, transparent 49%);
}
.utilities { position: absolute; top: 4.4vh; right: 3.2vw; display: flex; gap: 10px; }
.main { display: grid; gap: clamp(32px, 6.2vh, 88px); margin-top: 1.8vh; }
.paused-title { font-size: clamp(42px, 5.2vw, 90px); margin: 0; transform: skewX(-7deg); }
.choices, .loading { width: clamp(250px, 21.5vw, 400px); display: grid; gap: clamp(2px, .65vh, 12px); }
.loading { align-content: start; min-height: 25vh; gap: 16px; font-size: 14px; }
.loading b { float: right; color: var(--amber); font-family: var(--digits); }
progress { height: 4px; width: 100%; border: none; accent-color: var(--amber); }
progress::-webkit-progress-bar { background: var(--line); }
progress::-webkit-progress-value { background: var(--amber); transition: width var(--ease); }
.choices button {
  position: relative;
  display: flex;
  gap: 18px;
  align-items: center;
  padding: 0 22px;
  min-height: clamp(42px, 6.2vh, 68px);
  font-size: clamp(17px, 1.38vw, 24px);
  font-weight: 700;
  letter-spacing: .12em;
  border-radius: 4px;
  text-shadow: 0 2px 5px rgb(0 0 0 / 66%);
}
button.play-btn {
  font-size: clamp(19px, 1.55vw, 28px);
  font-weight: 900;
  min-height: clamp(50px, 7.4vh, 84px);
  white-space: nowrap;
  gap: 12px;
  padding-inline: 18px;
  color: var(--ink);
  text-shadow: none;
  margin-bottom: 8px;
}
.play-btn::before {
  content: '';
  position: absolute;
  z-index: -1;
  inset: 0;
  transform: skewX(-8deg);
  background: var(--amber);
  border-radius: 3px;
  transition: background-color var(--ease);
}
.play-btn kbd { margin-left: auto; gap: 4px; font-size: 13px; border-color: rgb(12 21 29 / 58%); }
.play-btn:hover::before, .play-btn:focus-visible::before { background: var(--amber-bright); }
.choices button:hover, .choices button:focus-visible { transform: translateX(6px); }
.choice:hover, .choice:focus-visible { color: var(--amber); background: rgb(8 16 25 / 58%); }
footer {
  position: absolute;
  inset: auto 3.2vw 4.4vh var(--margin);
  display: flex;
  align-items: center;
  justify-content: space-between;
  font-size: 14px;
  line-height: 1;
  font-weight: 600;
}
.hints, .location { display: flex; align-items: center; gap: 8px; text-shadow: 0 2px 4px #000; }
.hints { color: #e0ded6; font-size: 13px; }
.hints kbd { background: rgb(0 0 0 / 24%); border-color: rgb(255 247 227 / 50%); }
.hints kbd + kbd { margin-left: -4px; }
.hints kbd:last-child { margin-left: 12px; }
.location svg { color: var(--amber); }
.location time { font: 600 17px var(--digits); }
.location i { height: 16px; width: 1px; background: var(--line); margin: 0 8px; }
@media (max-aspect-ratio: 5/4) {
  .cover { background-position: 68% 30%; }
  .menu::before { background: linear-gradient(90deg, rgb(5 14 22 / 88%), transparent 78%), linear-gradient(transparent 68%, rgb(5 14 22 / 80%)); }
}
@media (max-width: 680px) {
  .hints { display: none; }
  .utilities { top: 20px; right: 20px; }
  .main { margin-top: 8vh; gap: 32px; }
  .choices, .loading { width: min(248px, 78vw); }
  .choices button { gap: 12px; min-height: 44px; padding-inline: 16px; }
  button.play-btn { min-height: 52px; }
  .play-btn kbd { display: none; }
  .location { font-size: 12px; }
  .cover { background-position: 78% 30%; }
}
@media (max-height: 580px) {
  .main { gap: 14px; margin: 0; }
  .main :deep(.wordmark) { font-size: min(15vh, 90px); }
  .choices { gap: 2px; }
  .choices button { min-height: 9vh; font-size: 15px; }
  button.play-btn { min-height: 11vh; margin-bottom: 2px; }
  footer { bottom: 3vh; }
  .hints { display: none; }
  .location { margin-left: auto; }
}
</style>
