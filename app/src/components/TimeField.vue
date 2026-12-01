<script setup lang="ts">
// Время записи: по умолчанию «сейчас», «изменить» открывает поле даты и времени.
import { computed, ref } from 'vue';
import { sameDay } from '../domain/day';
import { hhmm } from '../domain/format';
import { now as tick } from '../state/session';

// showNow — писать «сейчас», пока время не меняли; withDate — всегда показывать дату с годом (дата рождения);
// stacked — «изменить» под временем (колонки итога кормления, блок начала кормления — как на холсте).
const props = defineProps<{ modelValue: Date; label: string; showNow?: boolean; withDate?: boolean; stacked?: boolean }>();
const shown = computed(() => {
  const d = props.modelValue;
  const now = tick.value;
  if (props.withDate) return `${d.toLocaleDateString('ru-RU', { day: 'numeric', month: 'long', year: 'numeric' })}, ${hhmm(d)}`;
  if (props.showNow && Math.abs(now.getTime() - d.getTime()) < 60_000) return `сейчас, ${hhmm(d)}`;
  if (!sameDay(d, now)) return `${d.toLocaleDateString('ru-RU', { day: 'numeric', month: 'long' })}, ${hhmm(d)}`;
  return hhmm(d);
});
const emit = defineEmits<{ 'update:modelValue': [Date] }>();
const editing = ref(false);
const pad = (n: number) => String(n).padStart(2, '0');
const local = computed(() => {
  const d = props.modelValue;
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${hhmm(d)}`;
});
function onInput(e: Event) {
  const v = (e.target as HTMLInputElement).value;
  const d = new Date(v);
  if (!Number.isNaN(d.getTime())) emit('update:modelValue', d);
}
</script>

<template>
  <div class="tf" :class="{ stacked, editing }">
    <div class="col">
      <span class="label">{{ label }}</span>
      <template v-if="!editing">
        <span class="val tabular">{{ shown }}</span>
      </template>
      <input v-else type="datetime-local" :value="local" :aria-label="label" @change="onInput" />
    </div>
    <button type="button" class="link-btn" @click="editing = !editing">{{ editing ? 'готово' : 'изменить' }}</button>
  </div>
</template>

<style scoped>
.tf {
  display: flex;
  justify-content: space-between;
  align-items: flex-end;
  gap: 12px;
}
.tf.stacked {
  flex-direction: column;
  align-items: flex-start;
  gap: 2px;
}
/* В колонках поле даты и времени не помещается — на время правки занимает всю строку сетки. */
.tf.stacked.editing {
  grid-column: 1 / -1;
}
/* Зона нажатия не меньше 24 px (WCAG 2.5.8, ревью L4). */
.tf.stacked .link-btn {
  padding: 4px 0;
  min-height: 24px;
}
.col {
  display: flex;
  flex-direction: column;
  gap: 4px;
  flex: 1;
}
.val {
  font-size: 18px;
  font-weight: 700;
}
</style>
