<template>
  <dialog ref="dialog" aria-labelledby="agency-heading" @cancel.prevent="emit('close')">
    <header>
      <div>
        <div class="address"><GameIcon name="pin" :size="16" />西解放路</div>
        <h2 id="agency-heading">鹤岗圆梦房产中介</h2>
      </div>
      <button class="icon-button" aria-label="关闭房产中介" autofocus @click="emit('close')">
        <GameIcon name="close" />
      </button>
    </header>
    <div class="summary">
      <span>当前存款 <b>¥ {{ money.toLocaleString() }}</b></span>
      <span>名下房产 {{ ownedHouses.length }} 套</span>
    </div>
    <article v-for="offer in HOUSE_OFFERS" :key="offer.id">
      <div>
        <h3>{{ offer.name }}</h3>
        <p>{{ offer.desc }}</p>
      </div>
      <div class="transaction">
        <strong>¥ {{ offer.price.toLocaleString() }}</strong>
        <span v-if="ownedHouses.includes(offer.id)" class="owned"><GameIcon name="check" :size="18" />已购入</span>
        <span v-else-if="money < offer.price">还差 ¥{{ (offer.price - money).toLocaleString() }}</span>
        <button v-else class="action primary" @click="emit('buy', offer.id)">全款买入</button>
      </div>
    </article>
    <footer><button class="action" @click="emit('close')"><GameIcon name="back" :size="18" />返回街头 <kbd>Esc</kbd></button></footer>
  </dialog>
</template>

<script setup lang="ts">
import { ref, watchEffect } from 'vue';
import { HOUSE_OFFERS } from '../../game/world/CityBlueprint';
import GameIcon from './GameIcon.vue';

const props = defineProps<{ open: boolean; money: number; ownedHouses: string[] }>();
const emit = defineEmits<{ buy: [houseId: string]; close: [] }>();
const dialog = ref<HTMLDialogElement>();

/** 由引擎决定弹窗状态，原生模态框负责焦点限制和 Esc 取消。 */
watchEffect(() => {
  const el = dialog.value;
  if (!el) return;
  if (props.open && !el.open) el.showModal();
  else if (!props.open && el.open) el.close();
});
</script>

<style scoped>
dialog {
  width: min(660px, 92vw);
  padding: clamp(20px, 3.4vw, 36px);
  max-height: 90dvh;
  background: var(--ink);
  color: var(--paper);
  border-radius: 8px;
  border: 1px solid var(--line);
  box-shadow: var(--shadow);
}
dialog::backdrop { background: rgb(6 14 22 / 60%); backdrop-filter: blur(5px); }
header, article, .summary, footer, .address, .owned { display: flex; align-items: center; gap: 8px; }
header, article, .summary { justify-content: space-between; }
.address { font-size: 14px; color: var(--amber); font-weight: 700; }
h2 { font-size: clamp(21px, 3.3vw, 30px); margin: 6px 0 0; }
.summary { margin: 24px 0 8px; padding: 14px 16px; background: var(--panel); border-radius: 4px; font-size: 14px; flex-wrap: wrap; }
b, strong { color: var(--amber-bright); font: 700 21px var(--digits); }
b { margin-left: 8px; }
article { padding: 20px 0; border-bottom: 1px solid var(--line); gap: 16px; }
h3 { margin: 0; font-size: 16px; }
p { font-size: 13px; color: var(--muted); margin: 6px 0 0; line-height: 1.65; }
.transaction { display: grid; justify-items: end; flex: none; gap: 5px; color: var(--muted); font-size: 13px; }
.owned { color: var(--amber-bright); }
footer { justify-content: flex-end; margin-top: 24px; }
@media (max-width: 560px) {
  article { align-items: stretch; flex-direction: column; gap: 8px; }
  .transaction { display: flex; justify-content: space-between; align-items: center; }
}
</style>
