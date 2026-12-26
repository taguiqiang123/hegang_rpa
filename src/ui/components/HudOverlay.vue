<template>
  <div class="hud">
    <aside class="orders">
      <div v-if="snapshot.mission" class="order active">
        <div class="line">
          <GameIcon :name="snapshot.mission.kind === 'taxi' ? 'car' : snapshot.mission.kind === 'bath_quest' ? 'bath' : 'box'" :size="20" />
          {{ snapshot.mission.kind === 'taxi' ? '出租车载客' : snapshot.mission.kind === 'bath_quest' ? '澡堂委托' : '加急外卖' }}
          <span class="cancel"><kbd>F</kbd> 取消</span>
        </div>
        <strong>{{ snapshot.mission.targetName }}</strong>
        <div class="line details">
          <GameIcon name="pin" :size="16" />{{ snapshot.mission.distance }} m
          <span>+ ¥{{ snapshot.mission.reward }}</span>
          <span :class="['timer', { urgent: snapshot.mission.timeLeft < 15 }]">
            <GameIcon name="clock" :size="16" />{{ Math.ceil(snapshot.mission.timeLeft) }} 秒
          </span>
        </div>
        <progress :value="snapshot.mission.timeLeft" :max="snapshot.mission.totalTime"></progress>
      </div>
      <div v-else class="line order idle">
        <GameIcon :name="isTaxi ? 'car' : 'box'" />
        {{ isTaxi ? '出租车载客' : '外卖配送' }}
        <span class="take"><kbd>F</kbd> 接单</span>
      </div>
      <div v-if="snapshot.isBathing" class="order active bath-progress">
        <div class="line">
          <GameIcon name="bath" :size="20" />
          {{ snapshot.bathLabel || '正在泡澡舒缓' }}
          <span class="cancel"><kbd>E</kbd> 起身</span>
        </div>
        <progress :value="snapshot.bathProgress" :max="1"></progress>
      </div>
      <div class="toasts" role="status">
        <div v-for="t in toasts" :key="t.id" class="toast">
          <GameIcon :name="t.tone === 'success' ? 'check' : t.tone === 'warning' ? 'warning' : 'info'" :size="17" />
          {{ t.text }}
        </div>
      </div>
    </aside>

    <aside class="status">
      <div class="line">
        <div class="line clock" :title="snapshot.timeLabel">
          <GameIcon :name="isNight(snapshot) ? 'moon' : 'sun'" :size="19" />{{ formatClock(snapshot.timeOfDayHours) }}
        </div>
        <div class="cash">¥ {{ snapshot.money.toLocaleString() }}</div>
        <button title="暂停游戏 (Tab)" aria-label="暂停游戏" @click="uiCommands.emit('setPaused', true)">
          <GameIcon name="pause" :size="20" /><kbd>Tab</kbd>
        </button>
      </div>
      <div class="line funds">
        <GameIcon name="home" :size="16" />
        <template v-if="!snapshot.ownedHouses.length">
          <span>首套房</span>
          <progress :value="snapshot.money" :max="firstPrice"></progress>
          <b>¥{{ firstPrice }}</b>
        </template>
        <span v-else>房产 {{ snapshot.ownedHouses.length }} 套</span>
        <span class="done">完成 {{ snapshot.completedMissions }} 单</span>
      </div>
      <div v-if="snapshot.bathBuff?.active" class="line buff-pill">
        <GameIcon name="flame" :size="15" />
        {{ snapshot.bathBuff.label }} · 收益×{{ snapshot.bathBuff.rewardMultiplier.toFixed(2) }}
        <b>{{ Math.ceil(snapshot.bathBuff.timeLeft) }}s</b>
      </div>
    </aside>

    <div class="position">
      <Minimap :snapshot="snapshot" />
      <div class="place">
        <span>{{ district[1] }}</span>
        <strong>{{ district[0] }}</strong>
      </div>
    </div>
    <div v-if="snapshot.interactionPrompt" class="prompt">
      <template v-for="(part, index) in prompt" :key="index">
        <kbd v-if="index % 2">{{ part }}</kbd><span v-else>{{ part }}</span>
      </template>
    </div>
    <div class="movement">
      <template v-if="snapshot.mode === 'vehicle'">
        <div class="speed">{{ snapshot.speedKmh }} <small>km/h</small></div>
        {{ snapshot.vehicleName }}
      </template>
      <div v-else class="line foot"><kbd>Shift</kbd> 奔跑 <kbd>Space</kbd> 跳跃</div>
    </div>
  </div>
</template>

<script setup lang="ts">
import { computed } from 'vue';
import { uiCommands } from '../../game/core/EventBus';
import type { GameSnapshot, ToastMessage } from '../../game/core/types';
import { HOUSE_OFFERS } from '../../game/world/CityBlueprint';
import { formatClock, isNight } from '../display';
import GameIcon from './GameIcon.vue';
import Minimap from './Minimap.vue';

const props = defineProps<{ snapshot: GameSnapshot; toasts: ToastMessage[] }>();
const firstPrice = Math.min(...HOUSE_OFFERS.map((offer) => offer.price));
const district = computed(() => props.snapshot.district.split(' · '));
const isTaxi = computed(() => props.snapshot.vehicles.some((v) => v.isCurrent && v.id === 'veh-taxi'));

/** 保留引擎给出的键位和交互顺序，方括号内的快捷键显示为按键。 */
const prompt = computed(() => props.snapshot.interactionPrompt?.replace(/^按 /, '').split(/\[(\w+)\]/));
</script>

<style scoped>
.hud {
  --gap: clamp(16px, 3.2vh, 38px);
  position: fixed;
  inset: 0;
  pointer-events: none;
  user-select: none;
  font-size: clamp(13px, 1.05vw, 17px);
  font-weight: 600;
  font-variant-numeric: tabular-nums;
  background: radial-gradient(ellipse 50% 27% at 100% 0, #020d1ac9 0%, transparent 90%),
    linear-gradient(to top, #03101cc2, transparent 19%);
}
.line, .prompt, button, .timer, .toast { display: flex; align-items: center; gap: 8px; }
.orders, .status, .position, .prompt, .movement { position: absolute; }
.orders { top: var(--gap); left: var(--gap); max-width: 40vw; }
.order, .prompt, .toast {
  background: rgb(10 22 32 / 89%);
  border-radius: 5px;
  padding: 12px 16px;
  box-shadow: 0 3px 14px #0002;
}
.order { width: max-content; max-width: 100%; }
.idle { font-size: 1.06em; }
.idle > svg, .active .line, .toast svg, .funds svg, .clock svg { color: var(--amber); flex: none; }
.take, .cancel { display: flex; align-items: center; gap: 7px; font-size: 13px; }
.take { margin-left: 8px; border-left: 1px solid var(--line); padding-left: 15px; }
.take kbd, .prompt kbd { background: var(--amber); border-color: var(--amber); color: var(--ink); }
.active { min-width: min(275px, 40vw); }
.active strong { display: block; margin: 10px 0; font-size: 1.23em; }
.cancel { margin-left: auto; color: var(--muted); }
.active .details { color: var(--paper); }
.details span:first-of-type { margin-left: 8px; color: var(--amber); }
.timer { margin-left: auto; gap: 5px; }
.urgent { color: var(--alert); }
progress { height: 4px; appearance: none; display: block; border: 0; background: #ecf1ff47; accent-color: var(--amber); }
progress::-webkit-progress-bar { background: transparent; }
progress::-webkit-progress-value { background: var(--amber); }
.active progress { width: 100%; margin-top: 12px; }
.active:has(.urgent) progress::-webkit-progress-value { background: var(--alert); }
.toast { padding: 10px 14px; font-size: 13px; width: fit-content; margin-top: 8px; animation: arrive var(--ease); }
@keyframes arrive { from { opacity: 0; transform: translateY(-5px); } }
.status, .movement, .place { text-shadow: 0 2px 4px #030811b5, 0 0 12px #03081155; }
.status { top: var(--gap); right: var(--gap); }
.status .line { justify-content: flex-end; }
.cash { font: 700 clamp(24px, 2.3vw, 40px)/1 var(--digits); color: var(--amber); margin: 0 9px; }
.clock { font: 600 1.28em var(--digits); border-right: 1px solid #fff7e36b; padding-right: 15px; }
.status button { pointer-events: auto; background: #09121cc2; border: 1px solid var(--line); padding: 7px 10px; border-radius: 4px; }
.status button:hover { background: var(--ink); color: var(--amber); }
.status button svg { stroke-width: 4; }
.status button kbd { border: 0; padding: 0; font-size: 13px; }
.funds { margin-top: 10px; font-size: 13px; }
.funds progress { width: 64px; }
.done { border-left: 1px solid #fff7e36b; padding-left: 12px; margin-left: 4px; }
.bath-progress { margin-top: 8px; border: 1px solid #4be2d866; }
.bath-progress progress::-webkit-progress-value { background: #4be2d8; }
.buff-pill {
  margin-top: 8px;
  justify-content: flex-end;
  font-size: 12.5px;
  color: #7ef7b4;
}
.buff-pill svg { color: #ffcf6c; }
.position { left: var(--gap); bottom: var(--gap); display: flex; gap: 16px; align-items: flex-end; }
.place { display: grid; gap: 3px; margin-bottom: 8px; letter-spacing: .06em; }
.place span { font-size: .9em; color: var(--amber-bright); }
.place strong { font-size: clamp(19px, 1.59vw, 28px); font-weight: 900; transform: skewX(-5deg); }
.prompt { left: 50%; bottom: 7vh; transform: translateX(-50%); justify-content: center; }
.prompt span:empty { display: none; }
.movement { bottom: calc(var(--gap) + 8px); right: var(--gap); text-align: right; }
.foot kbd { background: #101e2866; }
.foot kbd:nth-of-type(2) { margin-left: 10px; }
.speed { font: 800 clamp(38px, 4.5vw, 78px)/1 var(--digits); }
.speed small { font-size: 18px; color: var(--amber); }
@media (max-width: 1060px) {
  .place { display: none; }
  .prompt { max-width: 44vw; flex-wrap: wrap; }
}
@media (max-width: 680px), (max-height: 500px) {
  .hud { --gap: 12px; font-size: 12px; }
  .status button kbd, .done, .funds progress, .foot, .idle > svg { display: none; }
  .clock { gap: 4px; padding-right: 5px; font-size: 14px; }
  .clock svg { width: 14px; }
  .cash { font-size: 20px; margin: 0; }
  .status button { padding: 4px; }
  .funds { font-size: 11px; margin-top: 5px; }
  .order { padding: 8px; }
  .take { margin: 0; padding-left: 6px; gap: 4px; }
  .active .line { flex-wrap: wrap; gap: 5px; }
  .timer { margin: 0; }
  .prompt { left: auto; right: var(--gap); bottom: 108px; max-width: 58vw; transform: none; gap: 4px; padding: 8px; }
  .movement { max-width: 55vw; }
}
</style>
