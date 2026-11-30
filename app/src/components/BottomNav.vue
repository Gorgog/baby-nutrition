<script setup lang="ts">
import Icon from './Icon.vue';
</script>

<template>
  <nav class="nav" aria-label="Разделы">
    <RouterLink to="/" class="item" active-class="" exact-active-class="on"><Icon name="clock" />Сегодня</RouterLink>
    <RouterLink to="/week" class="item" active-class="" exact-active-class="on"><Icon name="chart" />Неделя</RouterLink>
    <RouterLink to="/settings" class="item" active-class="" exact-active-class="on"><Icon name="sliders" />Настройки</RouterLink>
  </nav>
</template>

<style scoped>
.nav {
  position: fixed;
  left: 0;
  right: 0;
  bottom: 0;
  max-width: 480px;
  margin: 0 auto;
  height: calc(64px + env(safe-area-inset-bottom));
  padding-bottom: env(safe-area-inset-bottom);
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  background: var(--card);
  border-top: 1px solid var(--border);
  z-index: 10;
}
.item {
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 2px;
  font-size: 12px;
  font-weight: 600;
  color: var(--muted);
  text-decoration: none;
}
.item.on {
  color: var(--link);
  font-weight: 700;
}
</style>
