<script setup lang="ts">
import Icon from './Icon.vue';
defineProps<{ title: string; to?: string }>();
</script>

<template>
  <header class="head">
    <RouterLink :to="to ?? '/'" class="back" aria-label="Назад"><Icon name="back" /></RouterLink>
    <h1 class="title">{{ title }}</h1>
  </header>
</template>

<style scoped>
.head {
  display: flex;
  align-items: center;
  gap: 10px;
  min-height: 44px;
}
.back {
  width: 44px;
  height: 44px;
  border-radius: 14px;
  background: var(--card);
  border: 1px solid var(--border);
  display: flex;
  align-items: center;
  justify-content: center;
  color: var(--text);
}
</style>
