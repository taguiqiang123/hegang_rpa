<template>
  <dialog ref="dialog" aria-labelledby="bath-heading" @cancel.prevent="emit('close')">
    <header>
      <div>
        <div class="address"><GameIcon name="bath" :size="16" />工交路 · 禧龙大众浴池</div>
        <h2 id="bath-heading">禧龙大众浴池 · 洗浴汗蒸中心</h2>
      </div>
      <button class="icon-button" aria-label="关闭浴池服务面板" autofocus @click="emit('close')">
        <GameIcon name="close" />
      </button>
    </header>

    <div class="summary">
      <span>当前存款 <b>¥ {{ money.toLocaleString() }}</b></span>
      <span v-if="bathVip" class="vip-badge">荣誉股东 · 永久免浴资</span>
      <span v-else-if="bathBuff?.active" class="buff-badge">
        <GameIcon name="flame" :size="15" />{{ bathBuff.label }} ({{ Math.ceil(bathBuff.timeLeft) }}s)
      </span>
      <span v-else>状态：待泡澡舒缓</span>
    </div>

    <section class="group">
      <h3>池浴与搓澡服务</h3>
      <article v-for="svc in services" :key="svc.kind">
        <div>
          <h4>{{ svc.name }} <small>收益×{{ svc.rewardMultiplier.toFixed(2) }} · 移速+{{ Math.round((svc.speedMultiplier - 1) * 100) }}%</small></h4>
          <p>{{ svc.desc }}</p>
        </div>
        <div class="transaction">
          <strong>{{ bathVip ? '¥ 0 (股东)' : `¥ ${svc.price}` }}</strong>
          <span v-if="!bathVip && money < svc.price">还差 ¥{{ svc.price - money }}</span>
          <button v-else class="action primary" @click="chooseService(svc.kind)">
            {{ svc.kind === 'soak' ? '下池泡澡' : svc.kind === 'scrub' ? '安排搓澡' : '进房汗蒸' }}
          </button>
        </div>
      </article>
    </section>

    <section class="group">
      <h3>澡堂委托任务（赚取额外赏金与荣誉股东）</h3>
      <article v-for="q in bathQuests" :key="q.id">
        <div>
          <h4>{{ q.title }} <small>委托人：{{ q.giver }}</small></h4>
          <p>{{ q.desc }} · 奖励：{{ q.bonusText }}</p>
        </div>
        <div class="transaction">
          <strong>¥ {{ q.reward }}</strong>
          <span v-if="q.completed" class="owned"><GameIcon name="check" :size="16" />已完成</span>
          <span v-else-if="q.active" class="active-tag">进行中</span>
          <button v-else class="action" :disabled="Boolean(hasActiveMission)" @click="chooseQuest(q.id)">
            {{ hasActiveMission ? '已有进行中任务' : '接取任务' }}
          </button>
        </div>
      </article>
    </section>

    <footer>
      <span class="hint">也可直接走入大池子边缘按 [E] 快速泡澡</span>
      <button class="action" @click="emit('close')"><GameIcon name="back" :size="18" />返回浴池 <kbd>Esc</kbd></button>
    </footer>
  </dialog>
</template>

<script setup lang="ts">
import { ref, watchEffect } from 'vue';
import type { BathBuffSnapshot, BathQuestSummary, BathServiceKind } from '../../game/core/types';
import GameIcon from './GameIcon.vue';

const props = defineProps<{
  open: boolean;
  money: number;
  bathVip: boolean;
  bathBuff: BathBuffSnapshot | null;
  bathQuests: BathQuestSummary[];
  hasActiveMission: boolean;
}>();

const emit = defineEmits<{
  service: [kind: BathServiceKind];
  quest: [questId: string];
  close: [];
}>();

const dialog = ref<HTMLDialogElement>();

const services: Array<{
  kind: BathServiceKind;
  name: string;
  price: number;
  speedMultiplier: number;
  rewardMultiplier: number;
  desc: string;
}> = [
  {
    kind: 'soak',
    name: '大池泡澡放松',
    price: 18,
    speedMultiplier: 1.14,
    rewardMultiplier: 1.25,
    desc: '在42°C热汤池里彻底泡透，恢复精力并提升25%跑单收益。',
  },
  {
    kind: 'scrub',
    name: '东北搓澡 + 敲背',
    price: 48,
    speedMultiplier: 1.18,
    rewardMultiplier: 1.35,
    desc: '张大爷亲自上手去尘搓背，奔跑更快，订单收益+35%！',
  },
  {
    kind: 'sauna',
    name: '全套汗蒸 + 药浴',
    price: 88,
    speedMultiplier: 1.22,
    rewardMultiplier: 1.50,
    desc: '松木汗蒸配中药汤池，满血复活，全城跑单收益+50%！',
  },
];

function chooseService(kind: BathServiceKind): void {
  emit('service', kind);
  emit('close');
}

function chooseQuest(questId: string): void {
  emit('quest', questId);
  emit('close');
}

watchEffect(() => {
  const el = dialog.value;
  if (!el) return;
  if (props.open && !el.open) el.showModal();
  else if (!props.open && el.open) el.close();
});
</script>

<style scoped>
dialog {
  width: min(720px, 94vw);
  padding: clamp(18px, 3vw, 32px);
  max-height: 90dvh;
  overflow-y: auto;
  background: var(--ink);
  color: var(--paper);
  border-radius: 8px;
  border: 1px solid var(--line);
  box-shadow: var(--shadow);
}
dialog::backdrop { background: rgb(6 14 22 / 64%); backdrop-filter: blur(5px); }
header, article, .summary, footer, .address, .owned, .buff-badge { display: flex; align-items: center; gap: 8px; }
header, article, .summary, footer { justify-content: space-between; }
.address { font-size: 14px; color: var(--amber); font-weight: 700; }
h2 { font-size: clamp(20px, 3vw, 28px); margin: 6px 0 0; }
.summary {
  margin: 18px 0 12px;
  padding: 12px 16px;
  background: var(--panel);
  border-radius: 4px;
  font-size: 14px;
  flex-wrap: wrap;
}
.vip-badge {
  background: linear-gradient(90deg, #ffcf6c, #f09436);
  color: #101920;
  padding: 3px 10px;
  border-radius: 99px;
  font-size: 12px;
  font-weight: 800;
}
.buff-badge { color: #7ef7b4; font-weight: 700; font-size: 13px; }
.group { margin-top: 16px; }
h3 {
  margin: 0 0 6px;
  font-size: 14px;
  color: var(--amber);
  letter-spacing: 0.05em;
  border-bottom: 1px solid var(--line);
  padding-bottom: 6px;
}
b, strong { color: var(--amber-bright); font: 700 19px var(--digits); }
b { margin-left: 8px; }
article { padding: 13px 0; border-bottom: 1px solid rgb(255 247 227 / 10%); gap: 16px; }
h4 { margin: 0; font-size: 15px; }
h4 small { font-weight: 500; font-size: 12px; color: #7fe2ba; margin-left: 8px; }
p { font-size: 13px; color: var(--muted); margin: 5px 0 0; line-height: 1.55; }
.transaction { display: grid; justify-items: end; flex: none; gap: 5px; color: var(--muted); font-size: 13px; }
.owned { color: var(--amber-bright); font-weight: 700; }
.active-tag { color: #7ef7b4; font-weight: 700; }
footer { margin-top: 20px; gap: 12px; flex-wrap: wrap; }
.hint { font-size: 12px; color: var(--muted); }
</style>
