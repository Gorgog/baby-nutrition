<script setup lang="ts">
// Итог кормления: правка груди (минуты), бутылочки (мл, молоко/смесь), начала и конца; напоминание на телефоны
// аккаунта через 2/3 ч или своё время.
import { computed, ref, watch } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import Icon from '../components/Icon.vue';
import TimeField from '../components/TimeField.vue';
import * as repo from '../data/repo';
import { clock, hhmm } from '../domain/format';
import { reminderTooFar } from '../domain/reminder';
import { bottleKindOf, breastSecs } from '../domain/feeding';
import type { BottleKind, FeedingEvent } from '../domain/types';
import { uid, lastFeeding, now, session } from '../state/session';

type Choice = '2h' | '3h' | 'custom' | 'none';
const route = useRoute();
const router = useRouter();
const id = String(route.params.id);
/** Пришли сюда из «Закончить кормление» — напоминание ставится; открыли старую запись — не трогается без выбора. */
const isNew = route.query.new === '1';

const f = computed(() => session.events.find((e): e is FeedingEvent => e.type === 'feeding' && e.id === id) ?? null);
const isLatest = computed(() => lastFeeding.value?.id === id);

const editing = ref<'' | 'ml' | 'breast'>('');
const typed = ref('');
const bsec = computed(() => (f.value ? breastSecs(f.value, now.value) : 0));
const breastMin = computed(() => (bsec.value && bsec.value < 60 ? '<1' : String(Math.floor(bsec.value / 60))));
// Обе строки всегда, как на холсте: забытую грудь или мл можно внести, ноль строку не прячет (ревью H1).
const kind = computed<BottleKind>(() => (f.value ? bottleKindOf(f.value) : 'milk'));
/** Что стояло в поле при открытии: не меняли — не пишем (секунды не теряются, ревью L1). */
let typedFrom = '';
function openEdit(what: 'ml' | 'breast') {
  // «<1 мин» — поле пустое: закрыли без ввода — ничего не пишем, ввели 0 — обнуляем (3-й круг ревью L1).
  typed.value = what === 'ml' ? String(f.value?.ml ?? '') : bsec.value < 60 ? '' : String(Math.floor(bsec.value / 60));
  typedFrom = typed.value;
  editing.value = what;
}
function closeEdit() {
  const v = parseInt(typed.value, 10);
  if (!Number.isNaN(v) && f.value) {
    if (editing.value === 'ml') repo.updateFeeding(uid(), id, { ml: Math.max(0, Math.min(2000, v)) });
    // Минуты не меняли — секунды не теряем (12,5 мин не станут 12, ревью L1). Правка останавливает таймер, если он
    // вдруг ещё шёл (запись со второго телефона).
    else if (typed.value !== typedFrom)
      repo.updateFeeding(uid(), id, { breastSec: Math.max(0, Math.min(1440, v)) * 60, breastSince: null });
  }
  editing.value = '';
}
function pickKind(k: BottleKind) {
  repo.updateFeeding(uid(), id, { bottleKind: k });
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
  // Набранное, но не подтверждённое в поле не пропадает (проверка правок, вне диффа).
  if (editing.value) closeEdit();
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

    <p v-if="!f" class="label">Этой записи больше нет — возможно, её удалили на другом телефоне.</p>

    <template v-else>
      <section class="card">
        <div class="drank">
          <span class="label">У груди</span>
          <form v-if="editing === 'breast'" class="edit" @submit.prevent="closeEdit">
            <label for="breast-fix" class="sr-only">Сколько минут у груди</label>
            <input id="breast-fix" v-model="typed" type="number" inputmode="numeric" min="0" max="1440" />
            <span class="unit">мин</span>
            <button type="submit" class="okb">OK</button>
          </form>
          <button v-else type="button" class="num tabular" aria-label="Изменить, сколько минут у груди" @click="openEdit('breast')">
            {{ breastMin }} мин
          </button>
        </div>
        <hr />
        <div class="drank">
          <div class="col">
            <span class="label">Выпил из бутылочки</span>
            <div role="radiogroup" aria-label="Что в бутылочке" class="mini-seg">
              <button
                v-for="k in (['milk', 'formula'] as const)"
                :key="k"
                type="button"
                role="radio"
                :aria-checked="kind === k"
                :class="{ on: kind === k }"
                @click="pickKind(k)"
              >
                {{ k === 'milk' ? 'Молоко' : 'Смесь' }}
              </button>
            </div>
          </div>
          <form v-if="editing === 'ml'" class="edit" @submit.prevent="closeEdit">
            <label for="ml-fix" class="sr-only">Сколько выпил, мл</label>
            <input id="ml-fix" v-model="typed" type="number" inputmode="numeric" min="0" max="2000" />
            <button type="submit" class="okb">OK</button>
          </form>
          <button v-else type="button" class="num tabular" aria-label="Изменить, сколько выпил" @click="openEdit('ml')">
            {{ f.ml }} мл
          </button>
        </div>
        <hr />
        <div class="times">
          <TimeField v-model="start" label="Начало" stacked />
          <TimeField v-model="end" label="Конец" stacked />
          <div class="dur">
            <span class="label">Длилось</span><b>{{ duration }}</b>
          </div>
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
        <p v-if="tooFar" class="err" role="alert">Напоминание можно поставить не дальше чем на 2 суток вперёд.</p>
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
.col {
  display: flex;
  flex-direction: column;
  gap: 6px;
}
.unit {
  font-size: 18px;
  font-weight: 800;
}
.mini-seg {
  display: inline-grid;
  grid-template-columns: 1fr 1fr;
  gap: 2px;
  background: var(--track);
  border-radius: 10px;
  padding: 3px;
}
.mini-seg button {
  height: 36px;
  padding: 0 12px;
  border: 0;
  border-radius: 8px;
  background: transparent;
  color: var(--muted);
  font-size: 14px;
  font-weight: 800;
}
.mini-seg button.on {
  background: var(--card);
  color: var(--link);
}
.num {
  border: 0;
  color: var(--text);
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
.times {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 8px;
}
.dur {
  display: flex;
  flex-direction: column;
  gap: 4px;
}
.dur b {
  font-size: 18px;
  font-weight: 700;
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
