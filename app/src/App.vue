<script setup lang="ts">
import { ref } from 'vue';
import { useRoute } from 'vue-router';
import { logOut } from './data/repo';
import { reloadSession, session } from './state/session';

// Экран входа не прячем на время загрузки данных: иначе он пересоздаётся и стирает почту и пароль (ревью M4).
const route = useRoute();
const retrying = ref(false);

/** Подписки отклонены (токен, правила, сбой) — SDK их отключил; заново открыть их может только новая загрузка. */
async function retry() {
  retrying.value = true;
  try {
    await reloadSession();
  } finally {
    retrying.value = false;
  }
}
</script>

<template>
  <div v-if="!session.ready && !route.meta.open" class="boot" role="status">Загружаем…</div>
  <!-- Ошибка загрузки — поверх любого экрана: иначе вошедший без даты рождения попал бы на «Первый запуск»
       с отключёнными подписками (ревью BN-account MEDIUM-1). -->
  <main v-else-if="session.loadError && session.uid && session.verified" class="screen load-error">
    <div class="spacer"></div>
    <p class="err" role="alert">Не удалось загрузить данные. Проверьте сеть и попробуйте ещё раз.</p>
    <button type="button" class="btn-primary" :disabled="retrying" @click="retry">Повторить</button>
    <button type="button" class="btn-secondary" @click="logOut()">Выйти</button>
    <div class="spacer"></div>
  </main>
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
.load-error {
  gap: 12px;
}
.load-error .spacer {
  flex: 1;
}
.load-error .err {
  color: var(--danger);
  text-align: center;
  margin: 0 0 8px;
}
</style>
