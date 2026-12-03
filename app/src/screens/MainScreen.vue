<script setup lang="ts">
import { computed } from 'vue';
import Icon from '../components/Icon.vue';
import BottomNav from '../components/BottomNav.vue';
import { lastFeeding, now, runningFeeding, session, today, todayFeed, uid } from '../state/session';
import { babyAge, plural } from '../domain/age';
import { clock, dose, hhmm, sinceText } from '../domain/format';
import { feedingText, liveSummary } from '../domain/feeding';
import { shiftReminder } from '../domain/reminder';
import * as repo from '../data/repo';
import type { DiaryEvent } from '../domain/types';

const weekday = computed(() =>
  now.value.toLocaleDateString('ru-RU', { weekday: 'long', day: 'numeric', month: 'long' }).replace(/^./, (c) => c.toUpperCase())
);

const ageChip = computed(() => {
  const b = session.birthAt;
  if (!b) return '';
  const a = babyAge(b, now.value);
  if (a.days < 60) return `Малышу ${a.days} ${plural(a.days, ['день', 'дня', 'дней'])}`;
  return `Малышу ${a.months} мес.`;
});

const since = computed(() =>
  lastFeeding.value?.endAt ? sinceText(now.value.getTime() - lastFeeding.value.endAt.getTime()) : ''
);

const reminder = computed(() => {
  const r = session.reminder;
  if (!r || r.sentAt) return null;
  const left = r.dueAt.getTime() - now.value.getTime();
  const end = lastFeeding.value?.endAt;
  const total = end ? r.dueAt.getTime() - end.getTime() : 0;
  const progress = total > 0 ? Math.min(100, Math.max(0, ((total - left) / total) * 100)) : 0;
  return { at: hhmm(r.dueAt), left: left > 0 ? `через ${clock(left)}` : 'пора кормить', progress, dueAt: r.dueAt };
});

// «+30 мин» / «+1 ч» (BN-edits): сдвиг напоминания от его срока; дальше двух суток — кнопки нет.
const shifts = computed(() =>
  reminder.value
    ? [
        { label: '+30 мин', min: 30 },
        { label: '+1 ч', min: 60 }
      ].filter((s) => shiftReminder(reminder.value!.dueAt, s.min, now.value))
    : []
);
function shift(min: number) {
  const at = reminder.value && shiftReminder(reminder.value.dueAt, min, new Date());
  if (at) repo.setReminder(uid(), at);
}

const stats = computed(() => [
  { value: today.value.feedings, label: plural(today.value.feedings, ['кормление', 'кормления', 'кормлений']), cls: '' },
  { value: today.value.ml, label: 'мл за день', cls: '' },
  { value: Math.floor(today.value.breastSec / 60), label: 'мин у груди', cls: '' },
  { value: today.value.poop, label: 'покакал', cls: 'poop' },
  { value: today.value.pee, label: 'пописал', cls: 'pee' }
]);

const DIAPER = { poop: 'покакал', pee: 'пописал', both: 'покакал и пописал' } as const;
function row(e: DiaryEvent) {
  if (e.type === 'feeding')
    return {
      time: e.endAt ? `${hhmm(e.startAt)}–${hhmm(e.endAt)}` : `${hhmm(e.startAt)}–…`,
      what: e.endAt ? 'Кормление' : 'Кормление идёт',
      amount: feedingText(e, now.value),
      to: e.endAt ? `/feeding/${e.id}/done` : '/feeding'
    };
  // Подгузник и лекарство открываются, как кормление: поправить или удалить (BN-edits).
  if (e.type === 'medicine')
    return { time: hhmm(e.startAt), what: e.name, amount: dose(e.amount, e.unit), to: `/medicine/${e.id}` };
  return { time: hhmm(e.startAt), what: `Подгузник · ${DIAPER[e.kind]}`, amount: '', to: `/diaper/${e.id}` };
}
const feed = computed(() => todayFeed.value.map((e) => ({ id: e.id, ...row(e) })));
</script>

<template>
  <main class="screen with-nav">
    <header class="top">
      <div class="col">
        <span class="label">{{ weekday }}</span>
        <h1 class="title">Сегодня</h1>
      </div>
      <RouterLink v-if="ageChip" to="/age" class="chip">{{ ageChip }}</RouterLink>
    </header>

    <section class="card">
      <template v-if="runningFeeding">
        <span class="label">Сейчас идёт кормление</span>
        <span class="big">с {{ hhmm(runningFeeding.startAt) }}</span>
        <span v-if="liveSummary(runningFeeding, now)" class="label">{{ liveSummary(runningFeeding, now) }}</span>
      </template>
      <template v-else-if="lastFeeding">
        <span class="label">Последнее кормление</span>
        <span class="big">{{ since === 'только что' ? 'Только что' : `${since} назад` }}</span>
      </template>
      <template v-else>
        <span class="label">Последнее кормление</span>
        <span class="big">ещё не было</span>
      </template>
      <div v-if="reminder && !runningFeeding" class="rem">
        <span class="rem-line"
          ><Icon name="bell" :size="18" /> Напомню в <b>{{ reminder.at }}</b> · {{ reminder.left }}</span
        >
        <div class="track"><div class="fill" :style="{ width: reminder.progress + '%' }"></div></div>
        <div v-if="shifts.length" class="shift">
          <button v-for="s in shifts" :key="s.min" type="button" class="shift-btn" @click="shift(s.min)">{{ s.label }}</button>
        </div>
      </div>
    </section>

    <RouterLink to="/feeding" class="btn-primary btn-hero">
      <Icon name="bottle" :size="26" />{{ runningFeeding ? 'Вернуться к кормлению' : 'Начать кормление' }}
    </RouterLink>

    <div class="two">
      <RouterLink to="/medicine" class="btn-secondary"><Icon name="drop" :size="20" class="i-med" />Лекарство</RouterLink>
      <RouterLink to="/diaper" class="btn-secondary"><Icon name="diaper" :size="20" class="i-diaper" />Подгузник</RouterLink>
    </div>

    <div class="stats">
      <div v-for="s in stats" :key="s.label" class="stat">
        <span class="v tabular" :class="s.cls">{{ s.value }}</span>
        <span class="l">{{ s.label }}</span>
      </div>
    </div>

    <section class="feed" aria-label="Лента дня">
      <span class="label">Лента дня</span>
      <p v-if="!feed.length" class="empty">Сегодня записей пока нет</p>
      <component :is="r.to ? 'RouterLink' : 'div'" v-for="r in feed" :key="r.id" :to="r.to || undefined" class="row">
        <span class="t tabular">{{ r.time }}</span>
        <span class="w">{{ r.what }}</span>
        <span class="a">{{ r.amount }}</span>
      </component>
    </section>
    <BottomNav />
  </main>
</template>

<style scoped>
.top {
  display: flex;
  align-items: center;
  gap: 8px;
  min-height: 44px;
}
.col {
  display: flex;
  flex-direction: column;
  flex: 1;
}
.chip {
  height: 36px;
  padding: 0 14px;
  border-radius: 18px;
  background: var(--soft);
  color: var(--link);
  display: flex;
  align-items: center;
  font-size: 14px;
  font-weight: 700;
  text-decoration: none;
  white-space: nowrap;
}
.rem {
  margin-top: 8px;
  display: flex;
  flex-direction: column;
  gap: 8px;
}
.rem-line {
  display: flex;
  align-items: center;
  gap: 8px;
  font-size: 14px;
  color: var(--text-2);
}
.rem-line svg {
  color: var(--link);
}
.shift {
  display: flex;
  gap: 8px;
  margin-top: 4px;
}
.shift-btn {
  min-height: 40px;
  padding: 0 16px;
  border-radius: 12px;
  border: 1px solid var(--soft-border);
  background: var(--soft);
  color: var(--link);
  font-size: 15px;
  font-weight: 700;
}
.track {
  height: 6px;
  border-radius: 3px;
  background: var(--track);
  overflow: hidden;
}
.fill {
  height: 6px;
  border-radius: 3px;
  background: var(--accent);
}
.two {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 12px;
}
.i-med {
  color: var(--ok);
}
.i-diaper {
  color: var(--poop);
}
.stats {
  display: grid;
  /* Два ряда (Georgy 01.12): кормлений · мл · мин у груди, ниже покакал · пописал. */
  grid-template-columns: repeat(6, minmax(0, 1fr));
  gap: 8px;
}
.stat:nth-child(-n + 3) {
  grid-column: span 2;
}
.stat:nth-child(n + 4) {
  grid-column: span 3;
}
.stat {
  border: 1px solid var(--border);
  border-radius: 16px;
  padding: 10px 6px;
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 2px;
}
.v {
  font-size: 22px;
  font-weight: 800;
}
.v.poop {
  color: var(--poop);
}
.v.pee {
  color: var(--pee);
}
.l {
  font-size: 12px;
  color: var(--muted);
}
.feed {
  display: flex;
  flex-direction: column;
}
.empty {
  color: var(--muted);
  font-size: 15px;
}
.row {
  display: flex;
  align-items: center;
  gap: 12px;
  padding: 12px 4px;
  border-bottom: 1px solid var(--border);
  color: var(--text);
  text-decoration: none;
}
.t {
  flex-shrink: 0;
  min-width: 92px;
  font-size: 14px;
  color: var(--text-2);
  white-space: nowrap;
}
.w {
  flex: 1;
  font-size: 15px;
  font-weight: 600;
}
.a {
  max-width: 45%;
  text-align: right;
  font-size: 15px;
  color: var(--muted);
}
</style>
