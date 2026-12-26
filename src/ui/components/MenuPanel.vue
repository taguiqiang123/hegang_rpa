<template>
  <section class="sheet" ref="sheet" tabindex="-1" :aria-label="title">
    <header>
      <h2>{{ title }}</h2>
      <button class="action back" @click="back"><GameIcon name="back" :size="16" />返回 <kbd>Esc</kbd></button>
    </header>

    <template v-if="section === 'guide'">
      <p>接单赚钱，在西解放路的房产中介买下第一套房。</p>
      <dl>
        <div v-for="[keys, desc] in guide" :key="keys">
          <dt><kbd v-for="key in keys.split(' ')" :key="key">{{ key }}</kbd></dt>
          <dd>{{ desc }}</dd>
        </div>
      </dl>
      <p>鼠标无法锁定时，按住左键拖动视角。</p>
    </template>
    <template v-else-if="section === 'settings'">
      <div class="row">
        <h3>渲染精度</h3>
        <div class="actions">
          <button v-for="scale in [0.75, 1]" :key="scale" class="action" :aria-pressed="snapshot.renderScale === scale"
            @click="uiCommands.emit('setRenderScale', scale)">{{ scale === 1 ? '高清 1×' : '复古 0.75×' }}</button>
        </div>
      </div>
      <div class="row">
        <h3>游戏时段</h3>
        <button class="action" @click="uiCommands.emit('cycleTime', undefined)">
          {{ snapshot.timeLabel }} {{ formatClock(snapshot.timeOfDayHours) }} <GameIcon name="right" :size="16" />
        </button>
      </div>
      <div class="row">
        <h3>游戏音效</h3>
        <button class="action" @click="uiCommands.emit('toggleMute', undefined)">
          <GameIcon :name="snapshot.muted ? 'muted' : 'sound'" :size="18" />
          {{ snapshot.muted ? '已静音' : '已开启' }}
        </button>
      </div>
      <p>复古模式会降低渲染分辨率，适合帧率较低时使用。</p>
      <p v-if="snapshot.fps > 0">最近帧率 {{ snapshot.fps }} FPS</p>
    </template>
    <template v-else>
      <p class="district"><GameIcon name="pin" :size="18" />{{ snapshot.district }} · {{ formatClock(snapshot.timeOfDayHours) }}</p>
      <div class="stats">
        <div>当前存款<strong>¥ {{ snapshot.money.toLocaleString() }}</strong></div>
        <div>完成订单<strong>{{ snapshot.completedMissions }} 单</strong></div>
        <div>名下房产<strong>{{ snapshot.ownedHouses.length }} 套</strong></div>
      </div>
      <template v-if="confirmReset">
        <p role="alert">将清除本地存档，并重置存款、房产和订单进度。重置后无法恢复。</p>
        <div class="actions">
          <button class="action" @click="back">取消</button>
          <button class="action danger" @click="reset">确认重置</button>
        </div>
      </template>
      <template v-else>
        <p>游玩时每 20 秒自动保存到本机浏览器。进行中的订单不会保存。</p>
        <div class="actions">
          <button class="action primary" @click="uiCommands.emit('saveGame', undefined)">
            <GameIcon name="save" :size="18" />立即存档
          </button>
          <button class="action danger" @click="confirmReset = true">重置进度</button>
        </div>
      </template>
    </template>
  </section>
</template>

<script setup lang="ts">
import { onBeforeUnmount, onMounted, ref } from 'vue';
import { uiCommands } from '../../game/core/EventBus';
import type { GameSnapshot } from '../../game/core/types';
import { formatClock } from '../display';
import GameIcon from './GameIcon.vue';

const props = defineProps<{ section: 'guide' | 'settings' | 'save'; snapshot: GameSnapshot }>();
const emit = defineEmits<{ back: [] }>();
const title = { guide: '操作指南', settings: '游戏设置', save: '存档管理' }[props.section];
const confirmReset = ref(false);
const sheet = ref<HTMLElement>();
const guide = [
  ['WASD ↑↓←→', '行走或驾驶'],
  ['鼠标 滚轮', '转动视角、调整远近'],
  ['Shift', '奔跑'],
  ['Space', '跳跃或拉手刹'],
  ['E', '上下车、进入房产中介'],
  ['F', '接单或取消订单，开出租可载客'],
  ['H R', '鸣笛、扶正车辆'],
  ['T M', '切换时段、静音'],
  ['Esc Tab', '暂停游戏'],
];

/** 确认界面优先返回存档详情，避免误触删除。 */
function back(): void {
  if (confirmReset.value) confirmReset.value = false;
  else emit('back');
}

/** 仅在二次确认后发出重置命令。 */
function reset(): void {
  confirmReset.value = false;
  uiCommands.emit('resetSave', undefined);
}

/** 与浏览器原生 Tab 导航并行，Esc 每次只退回一层。 */
function onEscape(event: KeyboardEvent): void {
  if (event.code === 'Escape' && !event.repeat) {
    event.preventDefault();
    back();
  }
}

/** 打开子菜单后将焦点从封面移至详情。 */
onMounted(() => {
  sheet.value?.focus();
  window.addEventListener('keydown', onEscape);
});

/** 菜单关闭后不再响应返回键。 */
onBeforeUnmount(() => window.removeEventListener('keydown', onEscape));
</script>

<style scoped>
.sheet {
  width: min(500px, calc(100% - var(--margin)));
  max-height: 89dvh;
  overflow: auto;
  padding: clamp(20px, 3vw, 36px);
  border: 1px solid var(--line);
  border-radius: 8px;
  outline: 0;
  background: rgb(12 21 29 / 94%);
  box-shadow: var(--shadow);
  scrollbar-color: var(--muted) var(--ink);
  animation: enter var(--ease);
}
@keyframes enter { from { opacity: 0; transform: translateX(-10px); } }
header, dl div, .row, .stats, .actions, .district { display: flex; align-items: center; gap: 10px; }
header, .row, .stats { justify-content: space-between; flex-wrap: wrap; }
header { margin-bottom: 24px; }
h2 { color: var(--amber); margin: 0; font-size: clamp(22px, 2.6vw, 32px); letter-spacing: .06em; }
.back { padding: 0; border: 0; }
.back:hover:not(:disabled) { color: var(--amber); background: none; }
p { color: var(--muted); font-size: 14px; line-height: 1.8; margin: 20px 0; }
p:last-child { margin-bottom: 0; }
dl div, .row { border-top: 1px solid var(--line); padding: 11px 0; font-size: 14px; }
dt { display: flex; gap: 6px; min-width: 128px; color: var(--amber-bright); }
dd, h3 { margin: 0; }
h3 { font-size: 15px; }
.actions { flex-wrap: wrap; }
[aria-pressed='true'] { color: var(--amber); border-color: var(--amber); background: #ffc04414; }
.stats { padding: 24px 0; border-block: 1px solid var(--line); color: var(--muted); font-size: 13px; }
strong { display: block; color: var(--paper); font: 700 clamp(18px, 2.1vw, 24px) var(--digits); margin-top: 8px; }
@media (max-width: 500px) {
  .sheet { width: calc(100% - 16px); margin-left: -8px; }
  .back kbd { display: none; }
  dt { min-width: 94px; flex-wrap: wrap; }
  .action { padding: 6px 10px; }
}
</style>
