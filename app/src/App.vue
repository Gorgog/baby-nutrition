<script setup lang="ts">
import { session } from './state/session';
</script>

<template>
  <div v-if="!session.ready" class="boot" role="status">Загружаем…</div>
  <RouterView v-else />
</template>

<style scoped>
.boot {
  flex: 1;
  display: flex;
  align-items: center;
  justify-content: center;
  color: var(--muted);
}
</style>
