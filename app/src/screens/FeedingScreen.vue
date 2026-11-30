<script setup lang="ts">
// Кормление идёт: начало ставится само, выпито — одно общее число (порции не храним, решение design-v1).
import { computed, onMounted, ref, watch } from 'vue';
import { useRouter } from 'vue-router';
import BackHeader from '../components/BackHeader.vue';
import Icon from '../components/Icon.vue';
import TimeField from '../components/TimeField.vue';
import * as repo from '../data/repo';
import { hhmm, stopwatch } from '../domain/format';
import { duplicateRunning } from '../domain/totals';
import { fid, now, runningFeeding, session } from '../state/session';

const router = useRouter();
const STEPS = [1, 5, 10, 20, 40, 50];
const editing = ref(false);
const typed = ref('');

// Экран открывается только после первого снимка записей (session.ready, ревью H1): идущее кормление уже видно,
// второе не заводится. Новое кормление снимает старое напоминание — иначе «пора кормить» придёт посреди него (M3).
onMounted(() => {
  if (runningFeeding.value || !session.family) return;
  repo.startFeeding(fid(), new Date());
  repo.clearReminder(fid());
});

const feeding = computed(() => runningFeeding.value);
const ml = computed(() => feeding.value?.ml ?? 0);
const elapsed = computed(() =>
  feeding.value ? stopwatch((now.value.getTime() - feeding.value.startAt.getTime()) / 1000) : '00:00'
);

function setMl(v: number) {
  if (!feeding.value) return;
  repo.updateFeeding(fid(), feeding.value.id, { ml: Math.max(0, Math.min(2000, v)) });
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
  set: (d: Date) => feeding.value && repo.updateFeeding(fid(), feeding.value.id, { startAt: d })
});

function finish() {
  const f = feeding.value;
  if (!f) return;
  repo.updateFeeding(fid(), f.id, { endAt: new Date() });
  // Два телефона нажали «Начать» почти одновременно — пустой двойник второго телефона убрать (ревью M1).
  for (const d of duplicateRunning(session.events, f)) repo.deleteEvent(fid(), d.id);
  router.replace(`/feeding/${f.id}/done?new=1`);
}
function cancel() {
  const f = feeding.value;
  if (f) {
    // Пустой двойник второго телефона тоже не нужен — иначе он висит «идущим» (2-й круг ревью, M1).
    for (const d of duplicateRunning(session.events, f)) repo.deleteEvent(fid(), d.id);
    repo.deleteEvent(fid(), f.id);
  }
  router.replace('/');
}
watch(editing, (on) => on && setTimeout(() => document.getElementById('ml-input')?.focus(), 0));
</script>

<template>
  <main class="screen">
    <BackHeader title="Кормление идёт" />

    <section class="card times">
      <TimeField v-model="start" label="Начало" />
      <div class="run">
        <span class="label">Идёт</span>
        <span class="clock tabular">{{ elapsed }}</span>
      </div>
    </section>

    <section class="drank">
      <span class="label">Выпил</span>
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

    <div class="spacer"></div>
    <p class="hint">Покушал снова через 15 минут — это уже новое кормление</p>
    <button type="button" class="btn-primary" :disabled="!feeding" @click="finish">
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
.drank {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 6px;
}
.num {
  border: 0;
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
