<script setup lang="ts">
// Лекарство: выбор из добавленных раньше (с обычной дозой), количество и единица, время.
import { computed, ref, watch } from 'vue';
import { useRouter } from 'vue-router';
import BackHeader from '../components/BackHeader.vue';
import TimeField from '../components/TimeField.vue';
import * as repo from '../data/repo';
import type { MedicineUnit } from '../domain/types';
import { dose } from '../domain/format';
import { uid, now, session } from '../state/session';

const router = useRouter();
const UNITS: MedicineUnit[] = ['капли', 'мл', 'шт.'];
const pickedId = ref<string | null>(null);
const newName = ref('');
const adding = ref(false);
const amount = ref(1);
const unit = ref<MedicineUnit>('капли');
// null — «сейчас»: время берётся в момент «Записать», а не открытия экрана (ревью M7).
const picked = ref<Date | null>(null);
const at = computed({ get: () => picked.value ?? now.value, set: (d: Date) => (picked.value = d) });

watch(
  () => session.medicines,
  (list) => {
    if (!pickedId.value && !adding.value && list[0]) pick(list[0].id);
    if (!list.length) adding.value = true;
  },
  { immediate: true }
);

function pick(id: string) {
  const m = session.medicines.find((x) => x.id === id);
  if (!m) return;
  adding.value = false;
  pickedId.value = id;
  amount.value = m.usualAmount;
  unit.value = m.unit;
}
function startAdd() {
  adding.value = true;
  pickedId.value = null;
  newName.value = '';
}

const step = computed(() => (unit.value === 'мл' ? 0.5 : 1));
const round = (v: number) => Math.round(v * 10) / 10;
const name = computed(() =>
  adding.value ? newName.value.trim() : (session.medicines.find((m) => m.id === pickedId.value)?.name ?? '')
);
const canSave = computed(() => name.value.length > 0 && name.value.length <= 80 && amount.value > 0);

function onAmount(e: Event) {
  const v = parseFloat((e.target as HTMLInputElement).value.replace(',', '.'));
  if (!Number.isNaN(v)) amount.value = Math.max(0, Math.min(1000, round(v)));
}

function save() {
  if (!canSave.value) return;
  repo.addMedicineEvent(uid(), { name: name.value, amount: amount.value, unit: unit.value, at: picked.value ?? new Date() });
  // Список «добавляли раньше» помнит последнюю дозу и единицу.
  repo.saveMedicine(uid(), { id: pickedId.value ?? undefined, name: name.value, usualAmount: amount.value, unit: unit.value });
  router.replace('/');
}
</script>

<template>
  <main class="screen">
    <BackHeader title="Лекарство" />

    <section class="list-wrap">
      <span class="label">Что дали — из того, что добавляли раньше</span>
      <div class="list">
        <button
          v-for="m in session.medicines"
          :key="m.id"
          type="button"
          class="med"
          :class="{ on: pickedId === m.id }"
          :aria-pressed="pickedId === m.id"
          @click="pick(m.id)"
        >
          <span class="dot"></span>
          <span class="n">{{ m.name }}</span>
          <span class="u">обычно {{ dose(m.usualAmount, m.unit) }}</span>
        </button>
        <div v-if="adding" class="new">
          <label for="med-name" class="label">Новое лекарство</label>
          <input id="med-name" v-model="newName" type="text" maxlength="80" placeholder="Название" autocomplete="off" />
        </div>
        <button v-else type="button" class="add" @click="startAdd">+ Добавить новое лекарство</button>
      </div>
    </section>

    <section class="card">
      <span class="label">Сколько</span>
      <div class="amt">
        <button type="button" class="round" aria-label="Меньше" @click="amount = Math.max(0, round(amount - step))">−</button>
        <label for="dose" class="sr-only">Количество</label>
        <input id="dose" type="number" inputmode="decimal" :value="amount" min="0" :step="step" @change="onAmount" />
        <button type="button" class="round" aria-label="Больше" @click="amount = Math.min(1000, round(amount + step))">+</button>
      </div>
      <div class="units" role="group" aria-label="Единица">
        <button
          v-for="u in UNITS"
          :key="u"
          type="button"
          class="unit"
          :class="{ on: unit === u }"
          :aria-pressed="unit === u"
          @click="unit = u"
        >
          {{ u }}
        </button>
      </div>
    </section>

    <TimeField v-model="at" label="Время" show-now />

    <div class="spacer"></div>
    <button type="button" class="btn-primary" :disabled="!canSave" @click="save">
      Записать<template v-if="name"> · {{ dose(amount, unit) }}</template>
    </button>
  </main>
</template>

<style scoped>
.list-wrap {
  display: flex;
  flex-direction: column;
  gap: 8px;
}
.list {
  background: var(--card);
  border: 1px solid var(--border);
  border-radius: 18px;
  overflow: hidden;
}
.med {
  width: 100%;
  min-height: 56px;
  padding: 0 16px;
  border: 0;
  border-bottom: 1px solid var(--border);
  background: transparent;
  display: flex;
  align-items: center;
  gap: 12px;
  text-align: left;
}
.med.on {
  background: var(--soft);
}
.dot {
  width: 20px;
  height: 20px;
  border-radius: 10px;
  border: 2px solid var(--border);
  flex-shrink: 0;
}
.med.on .dot {
  border-color: var(--accent);
  background: var(--accent);
}
.n {
  flex: 1;
  font-size: 16px;
  font-weight: 600;
}
.u {
  font-size: 13px;
  color: var(--muted);
}
.add {
  width: 100%;
  min-height: 52px;
  padding: 0 16px;
  border: 0;
  background: transparent;
  color: var(--link);
  font-size: 15px;
  font-weight: 700;
  text-align: left;
}
.new {
  padding: 12px 16px;
  display: flex;
  flex-direction: column;
  gap: 6px;
}
.amt {
  display: flex;
  align-items: center;
  gap: 12px;
}
.amt input {
  flex: 1;
  min-width: 0;
  height: 60px;
  font-size: 32px;
  font-weight: 800;
  text-align: center;
}
.round {
  width: 52px;
  height: 52px;
  border-radius: 26px;
  border: 1px solid var(--border);
  background: var(--soft);
  font-size: 24px;
  font-weight: 700;
}
.units {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 8px;
}
.unit {
  height: 44px;
  border-radius: 12px;
  border: 2px solid var(--border);
  background: var(--card);
  font-size: 15px;
  font-weight: 700;
}
.unit.on {
  border-color: var(--accent);
  background: var(--soft);
}
.btn-primary:disabled {
  opacity: 0.5;
}
</style>
