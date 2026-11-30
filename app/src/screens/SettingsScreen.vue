<script setup lang="ts">
import { computed, ref } from 'vue';
import { useRouter } from 'vue-router';
import BottomNav from '../components/BottomNav.vue';
import PushCard from '../components/PushCard.vue';
import TimeField from '../components/TimeField.vue';
import * as repo from '../data/repo';
import { downloadCsv } from '../data/exportCsv';
import { dropPush } from '../push/push';
import { applyTheme, theme, THEMES, type ThemeId } from '../theme/theme';
import { fid, session } from '../state/session';

const router = useRouter();
const birth = computed({
  get: () => session.family?.birthAt ?? new Date(),
  set: (d: Date) => repo.setBirth(fid(), d)
});
const themes = (Object.keys(THEMES) as ThemeId[]).map((id) => ({
  id,
  label: THEMES[id].label,
  swatch: THEMES[id].vars['--accent']
}));
const busy = ref(false);
const csvError = ref('');
async function exportCsv() {
  busy.value = true;
  csvError.value = '';
  try {
    await downloadCsv(fid());
  } catch (e) {
    // Отмена «Поделиться» — не ошибка; без сети выгрузка не собирается (неполный файл хуже, чем никакого).
    if (!(e instanceof Error && e.name === 'AbortError'))
      csvError.value = 'Для выгрузки нужна сеть — попробуйте, когда она появится.';
  } finally {
    busy.value = false;
  }
}
async function out() {
  await dropPush(fid());
  await repo.logOut();
  router.replace('/login');
}
</script>

<template>
  <main class="screen with-nav">
    <h1 class="title head">Настройки</h1>

    <section class="card">
      <span class="label">Оформление — на этом телефоне</span>
      <div class="themes" role="group" aria-label="Тема">
        <button
          v-for="t in themes"
          :key="t.id"
          type="button"
          class="th"
          :class="{ on: theme === t.id }"
          :aria-pressed="theme === t.id"
          @click="applyTheme(t.id)"
        >
          <span class="sw" :style="{ background: t.swatch }"></span>{{ t.label }}
        </button>
      </div>
    </section>

    <section class="card">
      <TimeField v-model="birth" label="Малыш — дата и время рождения" with-date />
      <RouterLink to="/age" class="more">Возраст подробно →</RouterLink>
    </section>

    <section class="card">
      <span class="label">Уведомления на этом телефоне</span>
      <PushCard with-test />
      <span class="label"
        >В беззвучном режиме iPhone — только вибрация. Чтобы ночью не заглушало, добавьте приложение в разрешённые для режима
        «Сон».</span
      >
    </section>

    <div class="links">
      <button type="button" class="link-btn" :disabled="busy" @click="exportCsv">
        {{ busy ? 'Готовлю…' : 'Выгрузить записи (CSV)' }}
      </button>
      <button type="button" class="link-btn quiet" @click="out">Выйти</button>
    </div>
    <p v-if="csvError" class="csv-err" role="alert">{{ csvError }}</p>
    <BottomNav />
  </main>
</template>

<style scoped>
.csv-err {
  margin: 0;
  color: var(--danger);
  font-size: 14px;
  text-align: center;
}
.head {
  min-height: 44px;
  display: flex;
  align-items: center;
}
.themes {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 8px;
}
.th {
  height: 68px;
  border-radius: 14px;
  border: 2px solid var(--border);
  background: var(--card);
  font-size: 14px;
  font-weight: 700;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 6px;
}
.th.on {
  border-color: var(--link);
  background: var(--soft);
}
.sw {
  width: 18px;
  height: 18px;
  border-radius: 9px;
}
.more {
  font-size: 14px;
  font-weight: 600;
}
.links {
  display: flex;
  justify-content: space-between;
}
.quiet {
  color: var(--muted);
}
</style>
