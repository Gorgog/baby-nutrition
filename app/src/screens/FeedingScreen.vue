<script setup lang="ts">
// Кормление идёт (дизайн Б2, BN-feeding): одна запись — грудь (таймер в базе) и бутылочка (мл, молоко или смесь).
// Смена вкладки ставит таймер груди на паузу и ничего не обнуляет; мл бутылочки остаются в записи.
import { computed, onMounted, ref, watch } from 'vue';
import { useRouter } from 'vue-router';
import BackHeader from '../components/BackHeader.vue';
import Icon from '../components/Icon.vue';
import TimeField from '../components/TimeField.vue';
import * as repo from '../data/repo';
import { bottleKindOf, breastSecs, defaultTab, liveSummary, openTab, type FeedTab } from '../domain/feeding';
import { hhmm, stopwatch } from '../domain/format';
import { duplicateRunning } from '../domain/totals';
import type { BottleKind } from '../domain/types';
import { uid, now, lastFeeding, runningFeeding, session } from '../state/session';

const router = useRouter();
const STEPS = [1, 5, 10, 20, 40, 50];
const editing = ref(false);
const typed = ref('');
const tab = ref<FeedTab>('breast');

// Экран открывается только после первого снимка записей (session.ready, ревью H1): идущее кормление уже видно,
// второе не заводится. Новое кормление снимает старое напоминание — иначе «пора кормить» придёт посреди него (M3).
// Вкладка и вид бутылочки по умолчанию — то, чем кормили в прошлый раз.
onMounted(() => {
  if (!session.uid) return;
  if (runningFeeding.value) {
    tab.value = openTab(runningFeeding.value, lastFeeding.value);
    return;
  }
  const d = defaultTab(lastFeeding.value);
  tab.value = d.tab;
  repo.startFeeding(uid(), new Date(), d.bottleKind);
  repo.clearReminder(uid());
});

const feeding = computed(() => runningFeeding.value);
const ml = computed(() => feeding.value?.ml ?? 0);
const kind = computed<BottleKind>(() => (feeding.value ? bottleKindOf(feeding.value) : 'milk'));
const elapsed = computed(() =>
  feeding.value ? stopwatch((now.value.getTime() - feeding.value.startAt.getTime()) / 1000) : '00:00'
);
const bsec = computed(() => (feeding.value ? breastSecs(feeding.value, now.value) : 0));
const running = computed(() => !!feeding.value?.breastSince);
const summary = computed(() => (feeding.value ? liveSummary(feeding.value, now.value) : ''));
const breastHint = computed(() =>
  running.value
    ? 'засекаем — грудь можно менять, не трогая кнопку'
    : bsec.value
      ? 'на паузе — нажмите «Продолжить», счёт пойдёт дальше'
      : 'нажмите, когда малыш взял грудь'
);
const breastCta = computed(() => (running.value ? 'Стоп' : bsec.value ? 'Продолжить' : 'Засечь время'));

function patch(p: repo.FeedingPatch) {
  if (feeding.value) repo.updateFeeding(uid(), feeding.value.id, p);
}
/** Нажатие ждёт ответа сервера (транзакция) — второе нажатие в это время не уходит. */
const busy = ref(false);
async function breast(run: boolean) {
  if (!feeding.value || busy.value) return;
  busy.value = true;
  try {
    await repo.setBreastRunning(uid(), feeding.value, run);
  } finally {
    busy.value = false;
  }
}
function pickTab(t: FeedTab) {
  // Набранное, но не подтверждённое число мл не пропадает (ревью M2); уход с груди — пауза, время остаётся в записи.
  if (editing.value) closeEdit();
  if (t !== 'breast' && running.value) void breast(false);
  tab.value = t;
}
const toggleBreast = () => breast(!running.value);
function setMl(v: number) {
  patch({ ml: Math.max(0, Math.min(2000, v)) });
}
function openEdit() {
  typed.value = String(ml.value || '');
  editing.value = true;
}
function closeEdit() {
  const v = parseInt(typed.value, 10);
  if (!Number.isNaN(v)) setMl(v);
  editing.value = false;
}
const start = computed({
  get: () => feeding.value?.startAt ?? new Date(),
  set: (d: Date) => patch({ startAt: d })
});

const finishing = ref(false);
async function finish() {
  const f = feeding.value;
  if (!f || finishing.value) return;
  if (editing.value) closeEdit();
  finishing.value = true;
  // Идущий таймер груди останавливается вместе с кормлением — по свежей записи с сервера (ревью M1).
  await repo.finishFeeding(uid(), f, new Date());
  // Два телефона нажали «Начать» почти одновременно — пустой двойник второго телефона убрать (ревью M1).
  for (const d of duplicateRunning(session.events, f)) repo.deleteEvent(uid(), d.id);
  router.replace(`/feeding/${f.id}/done?new=1`);
}
function cancel() {
  const f = feeding.value;
  if (f) {
    // Пустой двойник второго телефона тоже не нужен — иначе он висит «идущим» (2-й круг ревью, M1).
    for (const d of duplicateRunning(session.events, f)) repo.deleteEvent(uid(), d.id);
    repo.deleteEvent(uid(), f.id);
  }
  router.replace('/');
}
watch(editing, (on) => on && setTimeout(() => document.getElementById('ml-input')?.focus(), 0));

const TABS: { id: FeedTab; label: string }[] = [
  { id: 'breast', label: 'Грудь' },
  { id: 'bottle', label: 'Бутылочка' }
];
const KINDS: { id: BottleKind; label: string }[] = [
  { id: 'milk', label: 'Молоко' },
  { id: 'formula', label: 'Смесь' }
];
</script>

<template>
  <main class="screen">
    <BackHeader title="Кормление идёт" />

    <section class="card times">
      <TimeField v-model="start" label="Начало — поставилось само" stacked />
      <div class="run">
        <span class="label">Идёт</span>
        <span class="clock tabular">{{ elapsed }}</span>
      </div>
    </section>

    <div class="choose">
      <div role="radiogroup" aria-label="Чем кормим" class="seg">
        <button
          v-for="t in TABS"
          :key="t.id"
          type="button"
          role="radio"
          :aria-checked="tab === t.id"
          :class="{ on: tab === t.id }"
          @click="pickTab(t.id)"
        >
          {{ t.label }}
        </button>
      </div>
      <div v-if="tab === 'bottle'" role="radiogroup" aria-label="Что в бутылочке" class="pills">
        <button
          v-for="k in KINDS"
          :key="k.id"
          type="button"
          role="radio"
          :aria-checked="kind === k.id"
          :class="{ on: kind === k.id }"
          @click="patch({ bottleKind: k.id })"
        >
          <span class="dot" aria-hidden="true"><span></span></span>{{ k.label }}
        </button>
      </div>
      <p v-if="summary" class="summary">В этом кормлении: {{ summary }}</p>
    </div>

    <template v-if="tab === 'breast'">
      <section class="big-num">
        <span class="label">У груди</span>
        <span class="num tabular">{{ stopwatch(bsec) }}</span>
        <span class="label">{{ breastHint }}</span>
      </section>
      <button type="button" class="breast-btn" :class="{ running }" :disabled="!feeding" @click="toggleBreast">
        {{ breastCta }}
      </button>
    </template>

    <template v-else>
      <section class="big-num">
        <span class="label">Выпил ({{ kind === 'formula' ? 'смесь' : 'сцеженное молоко' }})</span>
        <form v-if="editing" class="edit" @submit.prevent="closeEdit">
          <label for="ml-input" class="sr-only">Сколько выпил, мл</label>
          <input id="ml-input" v-model="typed" type="number" inputmode="numeric" min="0" max="2000" />
          <span class="unit">мл</span>
          <button type="submit" class="ok">OK</button>
        </form>
        <button v-else type="button" class="num tabular" aria-label="Ввести, сколько выпил" @click="openEdit">{{ ml }} мл</button>
        <span class="label">нажмите на число, чтобы ввести своё</span>
      </section>

      <div class="grid">
        <button v-for="s in STEPS" :key="'p' + s" type="button" class="plus" @click="setMl(ml + s)">+{{ s }}</button>
      </div>
      <div class="grid">
        <button v-for="s in STEPS" :key="'m' + s" type="button" class="minus" @click="setMl(ml - s)">−{{ s }}</button>
      </div>
    </template>

    <div class="spacer"></div>
    <p class="hint">По умолчанию — то, чем кормили в прошлый раз</p>
    <p class="hint">Покушал снова через 15 минут — это уже новое кормление</p>
    <button type="button" class="btn-primary" :disabled="!feeding || finishing" @click="finish">
      <Icon name="check" :size="24" />Закончить кормление
    </button>
    <button type="button" class="link-btn cancel" @click="cancel">Отменить — запись не нужна</button>
    <p v-if="feeding" class="sr-only">Начато в {{ hhmm(feeding.startAt) }}</p>
  </main>
</template>

<style scoped>
.times {
  flex-direction: row;
  justify-content: space-between;
  align-items: flex-end;
}
.run {
  display: flex;
  flex-direction: column;
  align-items: flex-end;
  gap: 4px;
}
.clock {
  font-size: 28px;
  font-weight: 800;
}
.choose {
  display: flex;
  flex-direction: column;
  gap: 10px;
}
.seg {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 4px;
  background: var(--track);
  border-radius: 14px;
  padding: 4px;
}
.seg button {
  height: 44px;
  border: 0;
  border-radius: 11px;
  background: transparent;
  color: var(--muted);
  font-size: 16px;
  font-weight: 800;
}
.seg button.on {
  background: var(--card);
  color: var(--link);
}
.pills {
  display: flex;
  justify-content: center;
  gap: 10px;
}
.pills button {
  height: 44px;
  min-width: 132px;
  padding: 0 18px 0 12px;
  border-radius: 22px;
  border: 1px solid var(--border);
  background: var(--card);
  color: var(--muted);
  font-size: 15px;
  font-weight: 800;
  display: flex;
  align-items: center;
  gap: 10px;
}
.pills button.on {
  border: 2px solid var(--accent);
  background: var(--soft);
  color: var(--link);
}
.dot {
  width: 20px;
  height: 20px;
  box-sizing: border-box;
  border-radius: 10px;
  border: 2px solid var(--soft-border);
  display: flex;
  align-items: center;
  justify-content: center;
}
.dot span {
  width: 10px;
  height: 10px;
  border-radius: 5px;
}
.on .dot {
  border-color: var(--accent);
}
.on .dot span {
  background: var(--accent);
}
.summary {
  margin: 0;
  text-align: center;
  font-size: 14px;
  font-weight: 700;
  color: var(--link);
}
.breast-btn {
  height: 52px;
  border-radius: 14px;
  border: 1px solid var(--soft-border);
  background: var(--soft);
  color: var(--link);
  font-size: 17px;
  font-weight: 800;
}
.breast-btn.running {
  border-color: var(--border);
  background: var(--card);
}
.big-num {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 6px;
}
.big-num .label {
  text-align: center;
}
.num {
  border: 0;
  color: var(--text);
  background: transparent;
  font-size: 64px;
  font-weight: 800;
  letter-spacing: -1px;
  line-height: 1;
  padding: 4px 12px;
  border-radius: 16px;
}
.edit {
  display: flex;
  align-items: center;
  gap: 10px;
}
.edit input {
  width: 150px;
  height: 72px;
  border: 2px solid var(--accent);
  font-size: 44px;
  font-weight: 800;
  text-align: center;
}
.unit {
  font-size: 28px;
  font-weight: 800;
}
.ok {
  height: 52px;
  padding: 0 16px;
  border: 0;
  border-radius: 14px;
  background: var(--accent);
  color: var(--on-accent);
  font-weight: 800;
}
.grid {
  display: grid;
  grid-template-columns: repeat(6, minmax(0, 1fr));
  gap: 8px;
}
.plus {
  height: 60px;
  border-radius: 14px;
  border: 1px solid var(--soft-border);
  background: var(--soft);
  color: var(--link);
  font-size: 17px;
  font-weight: 800;
}
.minus {
  height: 52px;
  border-radius: 14px;
  border: 1px solid var(--border);
  background: var(--card);
  color: var(--muted);
  font-size: 16px;
  font-weight: 700;
}
.hint {
  margin: 0;
  text-align: center;
  font-size: 13px;
  color: var(--muted);
}
.cancel {
  align-self: center;
  color: var(--muted);
}
</style>
