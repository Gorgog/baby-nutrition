<script setup lang="ts">
// Кормление идёт (дизайн Б2, BN-feeding; BN-edits): одна запись — грудь (левая и правая, у каждой свой таймер в базе)
// и бутылочка (молоко и смесь, у каждого свои мл). Смена вкладки или стороны ставит идущий таймер на паузу (или
// переводит его на другую сторону) и ничего не обнуляет; мл молока и смеси остаются в записи.
import { computed, onMounted, ref, watch } from 'vue';
import { useRouter } from 'vue-router';
import BackHeader from '../components/BackHeader.vue';
import Icon from '../components/Icon.vue';
import TimeField from '../components/TimeField.vue';
import * as repo from '../data/repo';
import {
  applyPatch,
  defaultTab,
  lastSide,
  liveSummary,
  openTab,
  runningSide,
  sideName,
  sideSecs,
  type FeedTab
} from '../domain/feeding';
import { hhmm, stopwatch } from '../domain/format';
import { duplicateRunning } from '../domain/totals';
import type { BottleKind, BreastSide, FeedingEvent } from '../domain/types';
import { uid, now, lastFeeding, runningFeeding, session } from '../state/session';

const router = useRouter();
const STEPS = [1, 5, 10, 20, 40, 50];
const editing = ref(false);
const typed = ref('');
const tab = ref<FeedTab>('breast');
const kind = ref<BottleKind>('milk');
const side = ref<BreastSide>('left');

// Экран открывается только после первого снимка записей (session.ready, ревью H1): идущее кормление уже видно,
// второе не заводится. Новое кормление снимает старое напоминание — иначе «пора кормить» придёт посреди него (M3).
// Вкладка и вид бутылочки по умолчанию — то, чем кормили в прошлый раз.
onMounted(() => {
  if (!session.uid) return;
  const run = runningFeeding.value;
  if (run) {
    tab.value = openTab(run, lastFeeding.value);
    kind.value = run.formulaMl > run.milkMl ? 'formula' : run.milkMl ? 'milk' : defaultTab(lastFeeding.value).bottleKind;
    if (run.breastSide) side.value = run.breastSide;
    return;
  }
  const d = defaultTab(lastFeeding.value);
  tab.value = d.tab;
  kind.value = d.bottleKind;
  repo.startFeeding(uid(), new Date());
  repo.clearReminder(uid());
});

const feeding = computed(() => runningFeeding.value);
const ml = computed(() => (feeding.value ? (kind.value === 'milk' ? feeding.value.milkMl : feeding.value.formulaMl) : 0));
const elapsed = computed(() =>
  feeding.value ? stopwatch((now.value.getTime() - feeding.value.startAt.getTime()) / 1000) : '00:00'
);
const secsOf = (s: BreastSide) => (feeding.value ? sideSecs(feeding.value, s, now.value) : 0);
const bsec = computed(() => secsOf(side.value));
const runSide = computed(() => (feeding.value ? runningSide(feeding.value) : null));
const running = computed(() => runSide.value === side.value);
const summary = computed(() => (feeding.value ? liveSummary(feeding.value, now.value) : ''));
const prevSide = computed(() => lastSide(lastFeeding.value));
const breastHint = computed(() =>
  running.value
    ? 'время идёт — менять грудь можно, не останавливая'
    : bsec.value
      ? 'на паузе — нажмите «Продолжить», и время пойдёт дальше'
      : 'нажмите, когда малыш возьмёт грудь'
);
const breastCta = computed(() => (running.value ? 'Стоп' : bsec.value ? 'Продолжить' : 'Засечь время'));

function breast(cmd: BreastSide | 'stop') {
  if (feeding.value) repo.setBreast(uid(), feeding.value, cmd);
}
function pickTab(t: FeedTab) {
  // Набранное, но не подтверждённое число мл не пропадает (ревью M2); уход с груди — пауза, время остаётся в записи.
  // Пауза идёт по снимку после записи мл — две записи одного нажатия не затирают друг друга (ревью BN-edits M2).
  const f = editing.value ? closeEdit() : feeding.value;
  if (t !== 'breast' && f && runningSide(f)) repo.setBreast(uid(), f, 'stop');
  tab.value = t;
}
/** Другая грудь: идёт таймер — он переходит на неё одной записью; на паузе — только выбор. */
function pickSide(s: BreastSide) {
  side.value = s;
  if (runSide.value && runSide.value !== s) breast(s);
}
function pickKind(k: BottleKind) {
  if (editing.value) closeEdit();
  kind.value = k;
}
const toggleBreast = () => breast(running.value ? 'stop' : side.value);
function setMl(v: number) {
  if (feeding.value) repo.setBottleMl(uid(), feeding.value, kind.value, v);
}
function openEdit() {
  typed.value = String(ml.value || '');
  editing.value = true;
}
/** Пустое поле при подтверждении — 0 мл (стёр число — значит не пил). Возвращает снимок записи после записи мл. */
function closeEdit(): FeedingEvent | null {
  editing.value = false;
  const f = feeding.value;
  if (!f) return null;
  const v = parseInt(typed.value, 10);
  return applyPatch(f, repo.setBottleMl(uid(), f, kind.value, Number.isNaN(v) ? 0 : v));
}
const start = computed({
  get: () => feeding.value?.startAt ?? new Date(),
  set: (d: Date) => feeding.value && repo.setFeedingTimes(uid(), feeding.value.id, { startAt: d })
});

function finish() {
  const f = editing.value ? closeEdit() : feeding.value;
  if (!f) return;
  // Идущий таймер груди останавливается вместе с кормлением.
  repo.finishFeeding(uid(), f, new Date());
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
// Таймер запустили или перевели на другую грудь со второго телефона — выбранная грудь следует за ним, иначе
// «Засечь» здесь молча перевёл бы таймер обратно (ревью BN-edits L2).
watch(runSide, (s) => {
  if (s === 'left' || s === 'right') side.value = s;
});

const TABS: { id: FeedTab; label: string }[] = [
  { id: 'breast', label: 'Грудь' },
  { id: 'bottle', label: 'Бутылочка' }
];
const KINDS: { id: BottleKind; label: string }[] = [
  { id: 'milk', label: 'Молоко' },
  { id: 'formula', label: 'Смесь' }
];
const SIDES: { id: BreastSide; label: string }[] = [
  { id: 'left', label: 'Левая' },
  { id: 'right', label: 'Правая' }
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
      <div v-if="tab === 'breast'" role="radiogroup" aria-label="Какая грудь" class="pills">
        <button
          v-for="b in SIDES"
          :key="b.id"
          type="button"
          role="radio"
          :aria-checked="side === b.id"
          :class="{ on: side === b.id }"
          @click="pickSide(b.id)"
        >
          <span class="dot" aria-hidden="true"><span></span></span>{{ b.label }}
          <span class="pill-val tabular">{{ stopwatch(secsOf(b.id)) }}</span>
        </button>
      </div>
      <div v-else role="radiogroup" aria-label="Что в бутылочке" class="pills">
        <button
          v-for="k in KINDS"
          :key="k.id"
          type="button"
          role="radio"
          :aria-checked="kind === k.id"
          :class="{ on: kind === k.id }"
          @click="pickKind(k.id)"
        >
          <span class="dot" aria-hidden="true"><span></span></span>{{ k.label }}
          <span class="pill-val tabular">{{ k.id === 'milk' ? (feeding?.milkMl ?? 0) : (feeding?.formulaMl ?? 0) }} мл</span>
        </button>
      </div>
      <p v-if="tab === 'breast' && prevSide" class="prev">В прошлый раз последней была {{ sideName(prevSide) }}</p>
      <p v-if="summary" class="summary">В этом кормлении: {{ summary }}</p>
    </div>

    <template v-if="tab === 'breast'">
      <section class="big-num">
        <span class="label">{{ side === 'left' ? 'Левая грудь' : 'Правая грудь' }}</span>
        <span class="num tabular">{{ stopwatch(bsec) }}</span>
        <span class="label">{{ breastHint }}</span>
      </section>
      <button type="button" class="breast-btn" :class="{ running }" :disabled="!feeding" @click="toggleBreast">
        {{ breastCta }}
      </button>
    </template>

    <template v-else>
      <section class="big-num">
        <span class="label">Выпил {{ kind === 'formula' ? 'смеси' : 'сцеженного молока' }}</span>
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
    <p class="hint">Сразу выбрано то, чем кормили в прошлый раз</p>
    <p class="hint">Поел снова через 15 минут — начните новое кормление</p>
    <div class="actions">
      <button type="button" class="btn-primary" :disabled="!feeding" @click="finish">
        <Icon name="check" :size="24" />Закончить кормление
      </button>
      <button type="button" class="link-btn cancel" @click="cancel">Отменить — запись не нужна</button>
    </div>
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
  flex: 1;
  max-width: 180px;
  height: 44px;
  padding: 0 12px 0 10px;
  border-radius: 22px;
  border: 1px solid var(--border);
  background: var(--card);
  color: var(--muted);
  font-size: 15px;
  font-weight: 800;
  display: flex;
  align-items: center;
  gap: 8px;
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
.pill-val {
  margin-left: auto;
  font-weight: 700;
  white-space: nowrap;
}
.prev {
  margin: 0;
  text-align: center;
  font-size: 14px;
  color: var(--muted);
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
/* Низкий экран: цифры и кнопки ± меньше — экран кормления помещается целиком (BN-edits, правка 3). */
@media (max-height: 760px) {
  .num {
    font-size: 52px;
  }
  .clock {
    font-size: 24px;
  }
  .seg button,
  .pills button {
    height: 40px;
  }
  .plus {
    height: 48px;
  }
  .minus {
    height: 42px;
  }
  .big-num {
    gap: 2px;
  }
  .hint {
    font-size: 12px;
  }
}
/* Совсем низкий экран (360×640 с панелью браузера): подсказки внизу — второстепенные, прячем их. */
@media (max-height: 700px) {
  .hint {
    display: none;
  }
}
</style>
