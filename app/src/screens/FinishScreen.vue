<script setup lang="ts">
// Итог кормления: правка «выпил», начала и конца; напоминание на телефоны аккаунта через 2/3 ч или своё время.
import { computed, ref, watch } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import Icon from '../components/Icon.vue';
import TimeField from '../components/TimeField.vue';
import * as repo from '../data/repo';
import { clock, hhmm } from '../domain/format';
import { reminderTooFar } from '../domain/reminder';
import type { FeedingEvent } from '../domain/types';
import { uid, lastFeeding, now, session } from '../state/session';

type Choice = '2h' | '3h' | 'custom' | 'none';
const route = useRoute();
const router = useRouter();
const id = String(route.params.id);
/** Пришли сюда из «Закончить кормление» — напоминание ставится; открыли старую запись — не трогается без выбора. */
const isNew = route.query.new === '1';

const f = computed(() => session.events.find((e): e is FeedingEvent => e.type === 'feeding' && e.id === id) ?? null);
const isLatest = computed(() => lastFeeding.value?.id === id);

const editing = ref(false);
const typed = ref('');
function openEdit() {
  typed.value = String(f.value?.ml ?? '');
  editing.value = true;
}
function closeEdit() {
  const v = parseInt(typed.value, 10);
  if (!Number.isNaN(v) && f.value) repo.updateFeeding(uid(), id, { ml: Math.max(0, Math.min(2000, v)) });
  editing.value = false;
}
const start = computed({
  get: () => f.value?.startAt ?? new Date(),
  set: (d: Date) => repo.updateFeeding(uid(), id, { startAt: d })
});
const end = computed({
  get: () => f.value?.endAt ?? new Date(),
  set: (d: Date) => repo.updateFeeding(uid(), id, { endAt: d })
});
const duration = computed(() => (f.value?.endAt ? clock(f.value.endAt.getTime() - f.value.startAt.getTime()) : '—'));

const KEY = 'bn-reminder-choice';
const saved = (() => {
  try {
    return (localStorage.getItem(KEY) as Choice | null) ?? '3h';
  } catch {
    return '3h' as Choice;
  }
})();
const choice = ref<Choice>(saved === 'custom' ? '3h' : saved);
const customAt = ref(new Date(Date.now() + 3 * 3600_000));
/** Выбор напоминания меняли на этом экране — только тогда «Сохранить» переставляет его (ревью M2). */
const touched = ref(false);
function pickChoice(c: Choice) {
  choice.value = c;
  touched.value = true;
}
const custom = computed({
  get: () => customAt.value,
  set: (d: Date) => {
    customAt.value = d;
    touched.value = true;
  }
});
const dueAt = (c: Choice): Date | null => {
  const base = f.value?.endAt ?? new Date();
  if (c === '2h') return new Date(base.getTime() + 2 * 3600_000);
  if (c === '3h') return new Date(base.getTime() + 3 * 3600_000);
  if (c === 'custom') return customAt.value;
  return null;
};
// Правка старой записи: показать то напоминание, что стоит сейчас, а не любимый выбор.
watch(
  () => [session.reminder, f.value?.endAt] as const,
  ([r, endAt]) => {
    if (isNew || touched.value) return;
    const live = r && !r.sentAt && r.dueAt.getTime() > Date.now() ? r.dueAt : null;
    if (!live) return void (choice.value = 'none');
    const after = endAt ? live.getTime() - endAt.getTime() : NaN;
    if (after === 2 * 3600_000) choice.value = '2h';
    else if (after === 3 * 3600_000) choice.value = '3h';
    else {
      choice.value = 'custom';
      customAt.value = live;
    }
  },
  { immediate: true }
);
const writesReminder = computed(() => isLatest.value && (isNew || touched.value));
const options = computed(() =>
  (['2h', '3h', 'custom', 'none'] as Choice[]).map((c) => ({
    c,
    label: { '2h': 'Через 2 ч', '3h': 'Через 3 ч', custom: 'Своё время', none: 'Не напоминать' }[c],
    hint: c === 'custom' ? hhmm(customAt.value) : c === 'none' ? '' : `в ${hhmm(dueAt(c)!)}`
  }))
);
const cta = computed(() => {
  if (!writesReminder.value || choice.value === 'none') return 'Сохранить';
  return `Сохранить · напомню в ${hhmm(dueAt(choice.value)!)}`;
});

// Своё время дальше границы правил — сервер молча отклонил бы запись (2-й круг ревью BN-signup, MEDIUM-2).
const tooFar = computed(
  () => writesReminder.value && choice.value === 'custom' && reminderTooFar(customAt.value, now.value)
);

function save() {
  if (tooFar.value) return;
  if (writesReminder.value) {
    const at = dueAt(choice.value);
    if (at && at.getTime() > Date.now()) repo.setReminder(uid(), at);
    else repo.clearReminder(uid());
    try {
      localStorage.setItem(KEY, choice.value);
    } catch {
      /* не запомним выбор — не страшно */
    }
  }
  router.replace('/');
}
function remove() {
  if (confirm('Удалить это кормление?')) {
    // Удалили последнее кормление — напоминание было от него (ревью M3).
    if (isLatest.value) repo.clearReminder(uid());
    repo.deleteEvent(uid(), id);
    router.replace('/');
  }
}
</script>

<template>
  <main class="screen">
    <header class="head">
      <span class="ok-dot"><Icon name="check" /></span>
      <h1 class="title">Кормление записано</h1>
    </header>

    <p v-if="!f" class="label">Запись не найдена — возможно, её удалили на другом телефоне.</p>

    <template v-else>
      <section class="card">
        <div class="drank">
          <span class="label">Выпил</span>
          <form v-if="editing" class="edit" @submit.prevent="closeEdit">
            <label for="ml-fix" class="sr-only">Сколько выпил, мл</label>
            <input id="ml-fix" v-model="typed" type="number" inputmode="numeric" min="0" max="2000" />
            <button type="submit" class="okb">OK</button>
          </form>
          <button v-else type="button" class="num tabular" aria-label="Изменить, сколько выпил" @click="openEdit">
            {{ f.ml }} мл
          </button>
        </div>
        <hr />
        <TimeField v-model="start" label="Начало" />
        <TimeField v-model="end" label="Конец" />
        <div class="dur">
          <span class="label">Длилось</span><b>{{ duration }}</b>
        </div>
      </section>

      <section v-if="isLatest" class="rem">
        <h2 class="sub">Когда напомнить покормить?</h2>
        <button
          v-for="o in options"
          :key="o.c"
          type="button"
          class="opt"
          :class="{ on: choice === o.c }"
          :aria-pressed="choice === o.c"
          @click="pickChoice(o.c)"
        >
          <span class="ol">{{ o.label }}</span><span class="oh">{{ o.hint }}</span>
        </button>
        <TimeField v-if="choice === 'custom'" v-model="custom" label="Напомнить в" />
        <p v-if="tooFar" class="err" role="alert">Напомнить можно не позже чем через 2 суток.</p>
        <p class="note"><Icon name="bell" :size="18" /> Уведомление придёт на все телефоны с этим аккаунтом, даже если приложение закрыто.</p>
      </section>
    </template>

    <div class="spacer"></div>
    <button type="button" class="btn-primary" :disabled="tooFar" @click="save">{{ cta }}</button>
    <button v-if="f" type="button" class="link-btn del" @click="remove">Удалить запись</button>
  </main>
</template>

<style scoped>
.err {
  color: var(--danger);
  font-size: 14px;
  margin: 0;
}
.head {
  display: flex;
  align-items: center;
  gap: 10px;
  min-height: 44px;
}
.ok-dot {
  width: 44px;
  height: 44px;
  border-radius: 22px;
  background: var(--soft);
  color: var(--link);
  display: flex;
  align-items: center;
  justify-content: center;
}
.drank {
  display: flex;
  justify-content: space-between;
  align-items: center;
}
.num {
  border: 0;
  background: transparent;
  font-size: 34px;
  font-weight: 800;
  padding: 0;
}
.edit {
  display: flex;
  gap: 8px;
  align-items: center;
}
.edit input {
  width: 110px;
  height: 48px;
  border: 2px solid var(--accent);
  font-size: 24px;
  font-weight: 800;
  text-align: center;
}
.okb {
  height: 44px;
  padding: 0 14px;
  border: 0;
  border-radius: 12px;
  background: var(--accent);
  color: var(--on-accent);
  font-weight: 800;
}
hr {
  border: 0;
  border-top: 1px solid var(--border);
  width: 100%;
  margin: 4px 0;
}
.dur {
  display: flex;
  justify-content: space-between;
  font-size: 16px;
}
.rem {
  display: flex;
  flex-direction: column;
  gap: 10px;
}
.sub {
  font-size: 17px;
  font-weight: 700;
  margin: 0;
}
.opt {
  min-height: 60px;
  border-radius: 16px;
  border: 2px solid var(--border);
  background: var(--card);
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 0 18px;
}
.opt.on {
  border-color: var(--accent);
  background: var(--soft);
}
.ol {
  font-size: 18px;
  font-weight: 700;
}
.oh {
  font-size: 15px;
  color: var(--text-2);
}
.note {
  display: flex;
  gap: 8px;
  font-size: 14px;
  color: var(--muted);
  margin: 0;
  line-height: 1.45;
}
.note svg {
  flex-shrink: 0;
  color: var(--link);
}
.del {
  align-self: center;
  color: var(--danger);
}
</style>
