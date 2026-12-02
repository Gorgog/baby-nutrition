<script setup lang="ts">
// Состояние уведомлений на этом телефоне + кнопки «Разрешить уведомления» и «Прислать пробное уведомление».
import { computed, ref } from 'vue';
import Icon from './Icon.vue';
import { enablePush, pushState, type PushState } from '../push/push';
import { sendTestPush } from '../data/repo';
import { uid } from '../state/session';

defineProps<{ withTest?: boolean }>();
const state = ref<PushState>(pushState());
const busy = ref(false);
const msg = ref('');

const text = computed(
  () =>
    ({
      granted: 'Уведомления включены',
      default: 'Уведомления пока не включены',
      denied: 'Уведомления выключены в настройках телефона — включите их там для этого приложения',
      'need-install': 'Сначала добавьте приложение на экран «Домой»',
      unsupported: 'В этом браузере уведомления не работают — откройте приложение в Safari или Chrome',
      'not-configured': 'Уведомления пока не подключены'
    })[state.value]
);

async function enable() {
  busy.value = true;
  msg.value = '';
  try {
    state.value = await enablePush(uid());
  } catch (e) {
    console.warn('Уведомления не включились', e);
    msg.value = 'Не получилось включить уведомления. Попробуйте ещё раз.';
  } finally {
    busy.value = false;
  }
}
async function test() {
  busy.value = true;
  msg.value = '';
  try {
    const r = await sendTestPush();
    msg.value = r.sent
      ? 'Готово — уведомление придёт через пару секунд.'
      : 'Этот телефон пока не получает уведомления. Закройте приложение, откройте снова и попробуйте ещё раз.';
  } catch {
    msg.value = 'Не отправилось. Проверьте интернет и попробуйте ещё раз.';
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
      Прислать пробное уведомление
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
