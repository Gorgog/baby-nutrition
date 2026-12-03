<script setup lang="ts">
// Итог кормления: правка левой и правой груди (минуты), молока и смеси (мл), начала и конца. Сразу после «Закончить
// кормление» — ещё напоминание на телефоны аккаунта через 2/3 ч или своё время; при просмотре записанного кормления
// блока напоминания нет — сдвигают его на главной (BN-edits).
import { computed, ref, watch } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import Icon from '../components/Icon.vue';
import TimeField from '../components/TimeField.vue';
import * as repo from '../data/repo';
import { clock, hhmm } from '../domain/format';
import { reminderTooFar } from '../domain/reminder';
import { sideSecs, type Bank } from '../domain/feeding';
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

type Row = Bank | BottleKind;
const editing = ref<'' | Row>('');
const typed = ref('');
const isMl = (r: Row): r is BottleKind => r === 'milk' || r === 'formula';
const secs = (r: Bank) => (f.value ? sideSecs(f.value, r, now.value) : 0);
const mlOf = (r: BottleKind) => (f.value ? (r === 'milk' ? f.value.milkMl : f.value.formulaMl) : 0);
const minText = (sec: number) => (sec && sec < 60 ? '<1' : String(Math.floor(sec / 60)));
// Все строки всегда, как на холсте: забытую грудь или мл можно внести, ноль строку не прячет (ревью H1). У старой
// записи грудь — без стороны (ответ Georgy 03.12), у переписанной старой — и без стороны, и стороны.
const rows = computed(() => {
  const e = f.value;
  if (!e) return [];
  const list: { id: Row; label: string; value: string; unit: string }[] = [];
  if (e.legacy || e.otherSec) list.push({ id: 'other', label: 'Грудь', value: minText(secs('other')), unit: 'мин' });
  if (!e.legacy)
    for (const [id, label] of [['left', 'Левая грудь'], ['right', 'Правая грудь']] as const)
      list.push({ id, label, value: minText(secs(id)), unit: 'мин' });
  list.push({ id: 'milk', label: 'Молоко', value: String(mlOf('milk')), unit: 'мл' });
  list.push({ id: 'formula', label: 'Смесь', value: String(mlOf('formula')), unit: 'мл' });
  return list;
});
/** Что стояло в поле при открытии: не меняли — не пишем (секунды не теряются, ревью L1). */
let typedFrom = '';
function openEdit(r: Row) {
  // «<1 мин» — поле пустое: закрыли без ввода — ничего не пишем; стёрли или ввели 0 — обнуляем.
  typed.value = isMl(r) ? String(mlOf(r)) : secs(r) < 60 ? '' : String(Math.floor(secs(r) / 60));
  typedFrom = typed.value;
  editing.value = r;
}
function closeEdit() {
  const r = editing.value;
  editing.value = '';
  if (!r || !f.value || typed.value === typedFrom) return;
  const v = parseInt(typed.value, 10);
  const n = Number.isNaN(v) ? 0 : v;
  if (isMl(r)) repo.setBottleMl(uid(), f.value, r, n);
  else repo.setBreastSecs(uid(), f.value, r, Math.min(1440, n) * 60);
}
watch(editing, (r) => r && setTimeout(() => document.getElementById('fix-input')?.focus(), 0));
const start = computed({
  get: () => f.value?.startAt ?? new Date(),
  set: (d: Date) => repo.setFeedingTimes(uid(), id, { startAt: d })
});
const end = computed({
  get: () => f.value?.endAt ?? new Date(),
  set: (d: Date) => repo.setFeedingTimes(uid(), id, { endAt: d })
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
function pickChoice(c: Choice) {
  choice.value = c;
}
const custom = computed({
  get: () => customAt.value,
  set: (d: Date) => {
    customAt.value = d;
  }
});
const dueAt = (c: Choice): Date | null => {
  const base = f.value?.endAt ?? new Date();
  if (c === '2h') return new Date(base.getTime() + 2 * 3600_000);
  if (c === '3h') return new Date(base.getTime() + 3 * 3600_000);
  if (c === 'custom') return customAt.value;
  return null;
};
/** Напоминание ставится только сразу после «Закончить кормление» и только от последнего кормления. */
const writesReminder = computed(() => isNew && isLatest.value);
const options = computed(() =>
  (['2h', '3h', 'custom', 'none'] as Choice[]).map((c) => ({
    c,
    label: { '2h': 'Через 2 ч', '3h': 'Через 3 ч', custom: 'Своё время', none: 'Не напоминать' }[c],
    hint: c === 'custom' ? hhmm(customAt.value) : c === 'none' ? '' : `в ${hhmm(dueAt(c)!)}`
  }))
);
const cta = computed(() => {
  if (!isNew) return 'Готово';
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
        <!-- Две колонки (BN-edits): левая | правая, молоко | смесь — экран помещается без прокрутки. -->
        <div class="amounts">
          <div v-for="r in rows" :key="r.id" class="drank" :class="{ wide: r.id === 'other' }">
            <span class="label">{{ r.label }}</span>
            <form v-if="editing === r.id" class="edit" @submit.prevent="closeEdit">
              <label for="fix-input" class="sr-only">{{ r.label }}, {{ r.unit }}</label>
              <input
                id="fix-input"
                v-model="typed"
                type="number"
                inputmode="numeric"
                min="0"
                :max="r.unit === 'мл' ? 2000 : 1440"
                @blur="closeEdit"
              />
              <button type="submit" class="okb">OK</button>
            </form>
            <button v-else type="button" class="num tabular" :aria-label="`Изменить: ${r.label}`" @click="openEdit(r.id)">
              {{ r.value }} {{ r.unit }}
            </button>
          </div>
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

      <section v-if="writesReminder" class="rem">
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
    <div class="actions">
      <button type="button" class="btn-primary" :disabled="tooFar" @click="save">{{ cta }}</button>
      <button v-if="f" type="button" class="link-btn del" @click="remove">Удалить запись</button>
    </div>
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
.amounts {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 10px 12px;
}
.drank {
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  gap: 2px;
  min-width: 0;
}
.drank.wide {
  grid-column: 1 / -1;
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
  font-size: 28px;
  font-weight: 800;
  padding: 0;
  text-align: left;
}
.edit {
  display: flex;
  gap: 8px;
  align-items: center;
}
.edit input {
  width: 84px;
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
/* Низкий экран: варианты напоминания — две колонки, чтобы «Сохранить» и выбор были видны вместе (BN-edits). */
@media (max-height: 760px) {
  .rem {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 8px;
  }
  .rem > .sub,
  .rem > .note,
  .rem > .err,
  .rem > .tf {
    grid-column: 1 / -1;
  }
  .opt {
    min-height: 48px;
    padding: 0 12px;
    flex-direction: column;
    align-items: flex-start;
    justify-content: center;
  }
  .ol {
    font-size: 16px;
  }
  .note {
    font-size: 13px;
  }
}
</style>
