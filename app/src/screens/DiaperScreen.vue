<script setup lang="ts">
// Подгузник: новая запись — одно нажатие; открытая с главной (/diaper/:id, BN-edits) — поменять вид и время или удалить.
import { computed, ref } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import BackHeader from '../components/BackHeader.vue';
import TimeField from '../components/TimeField.vue';
import * as repo from '../data/repo';
import { hhmm } from '../domain/format';
import type { DiaperEvent, DiaperKind } from '../domain/types';
import { uid, now, today, session } from '../state/session';

const route = useRoute();
const router = useRouter();
const id = route.params.id ? String(route.params.id) : '';
const rec = computed(() =>
  id ? (session.events.find((e): e is DiaperEvent => e.type === 'diaper' && e.id === id) ?? null) : null
);
// null — «сейчас»: время берётся в момент нажатия, а не открытия экрана (ревью M7).
const picked = ref<Date | null>(null);
const at = computed({
  get: () => (id ? (rec.value?.startAt ?? now.value) : (picked.value ?? now.value)),
  set: (d: Date) => (id ? repo.updateDiaper(uid(), id, { startAt: d }) : (picked.value = d))
});
const KINDS: { kind: DiaperKind; label: string; badge: string; cls: string }[] = [
  { kind: 'poop', label: 'Покакал', badge: 'К', cls: 'poop' },
  { kind: 'pee', label: 'Пописал', badge: 'П', cls: 'pee' },
  { kind: 'both', label: 'И то и другое', badge: 'К+П', cls: 'both' }
];

function add(kind: DiaperKind) {
  if (id) {
    if (rec.value && rec.value.kind !== kind) repo.updateDiaper(uid(), id, { kind });
    return;
  }
  repo.addDiaper(uid(), kind, picked.value ?? new Date());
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
    <BackHeader title="Подгузник" />
    <template v-if="id && !rec">
      <p class="label intro">Этой записи больше нет — возможно, её удалили на другом телефоне.</p>
      <div class="spacer"></div>
      <button type="button" class="btn-primary" @click="router.replace('/')">На главную</button>
    </template>
    <template v-else>
      <p class="label intro">
        {{
          id && rec
            ? `Запись в ${hhmm(rec.startAt)} — поменяйте, что было, или время.`
            : 'Одно нажатие — и запись готова, время ставится само.'
        }}
      </p>
      <button
        v-for="k in KINDS"
        :key="k.kind"
        type="button"
        class="kind"
        :class="{ on: rec?.kind === k.kind }"
        :aria-pressed="id ? rec?.kind === k.kind : undefined"
        @click="add(k.kind)"
      >
        <span class="badge" :class="k.cls">{{ k.badge }}</span>{{ k.label }}
      </button>
      <TimeField v-model="at" label="Время" :show-now="!id" />
      <div class="spacer"></div>
      <div v-if="id" class="actions">
        <button type="button" class="btn-primary" @click="router.replace('/')">Готово</button>
        <button type="button" class="link-btn del" @click="remove">Удалить запись</button>
      </div>
      <div v-else class="today">
        <span class="label">Сегодня</span>
        <b>покакал {{ today.poop }} · пописал {{ today.pee }}</b>
      </div>
    </template>
  </main>
</template>

<style scoped>
.intro {
  font-size: 15px;
  margin: 0;
}
.kind {
  min-height: 88px;
  border-radius: 20px;
  background: var(--card);
  border: 1px solid var(--border);
  display: flex;
  align-items: center;
  gap: 16px;
  padding: 0 20px;
  font-size: 20px;
  font-weight: 700;
}
.kind.on {
  border: 2px solid var(--accent);
  background: var(--soft);
}
.del {
  color: var(--danger);
  align-self: center;
}
.badge {
  width: 48px;
  height: 48px;
  border-radius: 24px;
  display: flex;
  align-items: center;
  justify-content: center;
  font-size: 18px;
  font-weight: 800;
}
.badge.poop {
  background: var(--poop-soft);
  color: var(--poop);
}
.badge.pee {
  background: var(--pee-soft);
  color: var(--pee);
}
.badge.both {
  background: var(--soft);
  color: var(--text);
  font-size: 15px;
}
.today {
  border: 1px solid var(--border);
  border-radius: 16px;
  padding: 14px 16px;
  display: flex;
  justify-content: space-between;
  font-size: 15px;
}
</style>
