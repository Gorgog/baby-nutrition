<script setup lang="ts">
// Состояние уведомлений на этом телефоне + кнопки «Разрешить» и «Тестовый пуш».
import { computed, ref } from 'vue';
import Icon from './Icon.vue';
import { enablePush, pushState, type PushState } from '../push/push';
import { sendTestPush } from '../data/repo';
import { fid } from '../state/session';

defineProps<{ withTest?: boolean }>();
const state = ref<PushState>(pushState());
const busy = ref(false);
const msg = ref('');

const text = computed(
  () =>
    ({
      granted: 'Уведомления включены',
      default: 'Уведомления ещё не разрешены',
      denied: 'Уведомления запрещены в настройках телефона',
      'need-install': 'Сначала добавьте приложение на экран «Домой»',
      unsupported: 'Этот браузер не умеет уведомления',
      'not-configured': 'Пуш ещё не настроен на сервере'
    })[state.value]
);

async function enable() {
  busy.value = true;
  msg.value = '';
  try {
    state.value = await enablePush(fid());
  } catch (e) {
    msg.value = 'Не получилось включить: ' + (e instanceof Error ? e.message : String(e));
  } finally {
    busy.value = false;
  }
}
async function test() {
  busy.value = true;
  msg.value = '';
  try {
    const r = await sendTestPush(fid());
    msg.value = r.sent
      ? 'Отправлено — уведомление придёт через пару секунд'
      : 'Подписка не найдена — нажмите «Разрешить» ещё раз';
  } catch {
    msg.value = 'Не отправилось — нет сети или сервер недоступен';
  } finally {
    busy.value = false;
  }
}
</script>

<template>
  <div class="push">
    <div class="st">
      <span class="dot" :class="{ on: state === 'granted' }"></span>
      <b>{{ text }}</b>
    </div>
    <button v-if="state === 'default'" type="button" class="act" :disabled="busy" @click="enable">
      <Icon name="bell" :size="20" />Разрешить уведомления
    </button>
    <button v-if="withTest && state === 'granted'" type="button" class="act" :disabled="busy" @click="test">
      Прислать тестовый пуш
    </button>
    <p v-if="msg" class="label" role="status">{{ msg }}</p>
    <p v-if="state === 'need-install'" class="label">
      В Safari: «Поделиться» → «На экран „Домой“», затем откройте приложение с иконки.
    </p>
  </div>
</template>

<style scoped>
.push {
  display: flex;
  flex-direction: column;
  gap: 10px;
}
.st {
  display: flex;
  align-items: center;
  gap: 10px;
  font-size: 16px;
}
.dot {
  width: 10px;
  height: 10px;
  border-radius: 5px;
  background: var(--border);
  flex-shrink: 0;
}
.dot.on {
  background: var(--ok);
}
.act {
  min-height: 52px;
  border-radius: 14px;
  border: 1px solid var(--soft-border);
  background: var(--soft);
  color: var(--link);
  font-size: 16px;
  font-weight: 800;
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 8px;
}
.label {
  margin: 0;
  line-height: 1.5;
}
</style>
