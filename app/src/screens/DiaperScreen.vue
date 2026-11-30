<script setup lang="ts">
import { computed, ref } from 'vue';
import { useRouter } from 'vue-router';
import BackHeader from '../components/BackHeader.vue';
import TimeField from '../components/TimeField.vue';
import * as repo from '../data/repo';
import type { DiaperKind } from '../domain/types';
import { fid, now, today } from '../state/session';

const router = useRouter();
// null — «сейчас»: время берётся в момент нажатия, а не открытия экрана (ревью M7).
const picked = ref<Date | null>(null);
const at = computed({ get: () => picked.value ?? now.value, set: (d: Date) => (picked.value = d) });
const KINDS: { kind: DiaperKind; label: string; badge: string; cls: string }[] = [
  { kind: 'poop', label: 'Покакал', badge: 'К', cls: 'poop' },
  { kind: 'pee', label: 'Пописал', badge: 'П', cls: 'pee' },
  { kind: 'both', label: 'И то и другое', badge: 'К+П', cls: 'both' }
];

function add(kind: DiaperKind) {
  repo.addDiaper(fid(), kind, picked.value ?? new Date());
  router.replace('/');
}
</script>

<template>
  <main class="screen">
    <BackHeader title="Подгузник" />
    <p class="label intro">Одно нажатие — и запись готова, время ставится само.</p>
    <button v-for="k in KINDS" :key="k.kind" type="button" class="kind" @click="add(k.kind)">
      <span class="badge" :class="k.cls">{{ k.badge }}</span>{{ k.label }}
    </button>
    <TimeField v-model="at" label="Время" show-now />
    <div class="spacer"></div>
    <div class="today">
      <span class="label">Сегодня</span>
      <b>покакал {{ today.poop }} · пописал {{ today.pee }}</b>
    </div>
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
