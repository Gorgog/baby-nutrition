<script setup lang="ts">
import { useRoute } from 'vue-router';
import { session } from './state/session';

// Экран входа не прячем на время загрузки данных: иначе он пересоздаётся и стирает почту и пароль (ревью M4).
const route = useRoute();
</script>

<template>
  <div v-if="!session.ready && !route.meta.open" class="boot" role="status">Загружаем…</div>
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
