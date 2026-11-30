<script setup lang="ts">
// Время записи: по умолчанию «сейчас», «изменить» открывает поле даты и времени.
import { computed, ref } from 'vue';
import { hhmm } from '../domain/format';

const props = defineProps<{ modelValue: Date; label: string; showNow?: boolean }>();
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
  <div class="tf">
    <div class="col">
      <span class="label">{{ label }}</span>
      <template v-if="!editing">
        <span class="val tabular">{{ showNow ? 'сейчас, ' : '' }}{{ hhmm(modelValue) }}</span>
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
