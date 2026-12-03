<script setup lang="ts">
// Лекарство: выбор из добавленных раньше (с обычной дозой), количество и единица, время. Открытая с главной запись
// (/medicine/:id, BN-edits) — поправить или удалить; названия из списка удаляются через «изменить список».
import { computed, ref, watch } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import BackHeader from '../components/BackHeader.vue';
import TimeField from '../components/TimeField.vue';
import * as repo from '../data/repo';
import type { MedicineEvent, MedicineUnit } from '../domain/types';
import { dose } from '../domain/format';
import { uid, now, session } from '../state/session';

const route = useRoute();
const router = useRouter();
const id = route.params.id ? String(route.params.id) : '';
const rec = computed(() =>
  id ? (session.events.find((e): e is MedicineEvent => e.type === 'medicine' && e.id === id) ?? null) : null
);
const UNITS: MedicineUnit[] = ['капли', 'мл', 'шт.'];
const pickedId = ref<string | null>(null);
const newName = ref('');
const adding = ref(false);
// Поле «Сколько» — своя строка, а не число из памяти экрана: часы «сейчас» перерисовывают экран раз в секунду и
// раньше возвращали стёртую цифру (BN-edits, баг 6). Пустое поле — «Записать» недоступна.
const amountText = ref('1');
const unit = ref<MedicineUnit>('капли');
const editList = ref(false);
// null — «сейчас»: время берётся в момент «Записать», а не открытия экрана (ревью M7).
const picked = ref<Date | null>(null);
const at = computed({ get: () => picked.value ?? now.value, set: (d: Date) => (picked.value = d) });

const round = (v: number) => Math.round(v * 10) / 10;
const amount = computed(() => {
  const v = parseFloat(amountText.value.replace(',', '.'));
  return Number.isNaN(v) ? 0 : Math.max(0, Math.min(1000, round(v)));
});
const setAmount = (v: number) => (amountText.value = String(Math.max(0, Math.min(1000, round(v)))).replace('.', ','));

let inited = false;
watch(
  () => [session.medicines, rec.value] as const,
  ([list, r]) => {
    if (id) {
      // Запись открыта с главной: её название, доза, единица и время.
      if (inited || !r) return;
      inited = true;
      const m = list.find((x) => x.name === r.name);
      if (m) pickedId.value = m.id;
      else {
        adding.value = true;
        newName.value = r.name;
      }
      setAmount(r.amount);
      unit.value = r.unit;
      picked.value = r.startAt;
      return;
    }
    if (pickedId.value && !list.some((m) => m.id === pickedId.value)) pickedId.value = null;
    if (!pickedId.value && !adding.value && list[0]) pick(list[0].id);
    if (!list.length) adding.value = true;
  },
  { immediate: true }
);

function pick(mid: string) {
  const m = session.medicines.find((x) => x.id === mid);
  if (!m) return;
  adding.value = false;
  pickedId.value = mid;
  if (!id) {
    setAmount(m.usualAmount);
    unit.value = m.unit;
  }
}
function startAdd() {
  adding.value = true;
  pickedId.value = null;
  newName.value = '';
}
/** Название уходит из списка «добавляли раньше»; записанные приёмы хранят его у себя и не меняются. */
function removeName(mid: string) {
  if (pickedId.value === mid) pickedId.value = null;
  repo.deleteMedicine(uid(), mid);
}

const step = computed(() => (unit.value === 'мл' ? 0.5 : 1));
const name = computed(() =>
  adding.value ? newName.value.trim() : (session.medicines.find((m) => m.id === pickedId.value)?.name ?? '')
);
const canSave = computed(() => name.value.length > 0 && name.value.length <= 80 && amount.value > 0);

function save() {
  if (!canSave.value) return;
  const e = { name: name.value, amount: amount.value, unit: unit.value, at: picked.value ?? new Date() };
  if (id) {
    repo.updateMedicineEvent(uid(), id, e);
    router.replace('/');
    return;
  }
  repo.addMedicineEvent(uid(), e);
  // Список «добавляли раньше» помнит последнюю дозу и единицу.
  repo.saveMedicine(uid(), { id: pickedId.value ?? undefined, name: name.value, usualAmount: amount.value, unit: unit.value });
  router.replace('/');
}
function remove() {
  if (!confirm('Удалить эту запись?')) return;
  repo.deleteEvent(uid(), id);
  router.replace('/');
}
</script>

<template>
  <main class="screen">
    <BackHeader title="Лекарство" />

    <template v-if="id && !rec">
      <p class="label">Этой записи больше нет — возможно, её удалили на другом телефоне.</p>
      <div class="spacer"></div>
      <button type="button" class="btn-primary" @click="router.replace('/')">На главную</button>
    </template>

    <template v-else>
      <section class="list-wrap">
        <div class="list-head">
          <span class="label">Что дали — из того, что добавляли раньше</span>
          <button v-if="session.medicines.length" type="button" class="link-btn" @click="editList = !editList">
            {{ editList ? 'готово' : 'изменить список' }}
          </button>
        </div>
        <div class="list">
          <div v-for="m in session.medicines" :key="m.id" class="med-row">
            <button
              type="button"
              class="med"
              :class="{ on: pickedId === m.id }"
              :aria-pressed="pickedId === m.id"
              :disabled="editList"
              @click="pick(m.id)"
            >
              <span class="dot"></span>
              <span class="n">{{ m.name }}</span>
              <span class="u">обычно {{ dose(m.usualAmount, m.unit) }}</span>
            </button>
            <button v-if="editList" type="button" class="x" :aria-label="`Удалить «${m.name}»`" @click="removeName(m.id)">
              ×
            </button>
          </div>
          <div v-if="adding" class="new">
            <label for="med-name" class="label">Новое лекарство</label>
            <input id="med-name" v-model="newName" type="text" maxlength="80" placeholder="Название" autocomplete="off" />
          </div>
          <button v-else-if="!editList" type="button" class="add" @click="startAdd">+ Добавить новое лекарство</button>
        </div>
      </section>

      <section class="card">
        <span class="label">Сколько</span>
        <div class="amt">
          <button type="button" class="round" aria-label="Меньше" @click="setAmount(amount - step)">−</button>
          <label for="dose" class="sr-only">Количество</label>
          <input id="dose" v-model="amountText" type="text" inputmode="decimal" autocomplete="off" />
          <button type="button" class="round" aria-label="Больше" @click="setAmount(amount + step)">+</button>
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

      <TimeField v-model="at" label="Время" :show-now="!id" />

      <div class="spacer"></div>
      <div class="actions">
        <button type="button" class="btn-primary" :disabled="!canSave" @click="save">
          {{ id ? 'Сохранить' : 'Записать' }}<template v-if="name && amount"> · {{ dose(amount, unit) }}</template>
        </button>
        <button v-if="id" type="button" class="link-btn del" @click="remove">Удалить запись</button>
      </div>
    </template>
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
.list-head {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  gap: 8px;
}
.med-row {
  display: flex;
  align-items: center;
  border-bottom: 1px solid var(--border);
}
.x {
  width: 52px;
  height: 52px;
  flex-shrink: 0;
  border: 0;
  background: transparent;
  color: var(--danger);
  font-size: 26px;
  font-weight: 700;
}
.med {
  flex: 1;
  min-width: 0;
  min-height: 56px;
  padding: 0 16px;
  border: 0;
  background: transparent;
  display: flex;
  align-items: center;
  gap: 12px;
  text-align: left;
  color: inherit;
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
.del {
  align-self: center;
  color: var(--danger);
}
.btn-primary:disabled {
  opacity: 0.5;
}
</style>
