<script setup lang="ts">
// Вход по почте и паролю: два аккаунта семьи заводятся в консоли Firebase, регистрации в приложении нет.
import { ref } from 'vue';
import { signIn } from '../data/repo';
import { reloadSession, session } from '../state/session';

const email = ref('');
const password = ref('');
const error = ref('');
const busy = ref(false);

async function submit() {
  error.value = '';
  if (!email.value || !password.value) {
    error.value = 'Введите почту и пароль';
    return;
  }
  busy.value = true;
  try {
    // Переход на главную делает router.ts, когда семья вошедшего загрузится.
    // Кто вошёл до нажатия — запомнить ДО signIn: onAuthStateChanged срабатывает раньше, чем signIn вернётся,
    // и session.uid уже новый даже при первом входе (2-й круг ревью: семья грузилась дважды).
    const before = session.uid;
    const cred = await signIn(email.value.trim(), password.value);
    // Тот же аккаунт уже вошёл (семьи не было или не загрузилась) — смены пользователя не будет, перечитать вручную.
    if (before && cred.user.uid === before) await reloadSession();
  } catch {
    error.value = 'Не подошли почта или пароль. Нужна сеть для первого входа.';
  } finally {
    busy.value = false;
  }
}
</script>

<template>
  <main class="screen login">
    <div class="spacer"></div>
    <h1 class="h">Кормления малыша</h1>
    <p class="sub">Общий дневник для двух телефонов. Войдите аккаунтом семьи.</p>
    <p v-if="session.noFamily" class="err" role="alert">Этот аккаунт не добавлен в семью. Попросите добавить его.</p>
    <p v-else-if="session.loadError" class="err" role="alert">
      Не удалось загрузить данные семьи. Проверьте сеть и войдите ещё раз.
    </p>
    <form class="card" novalidate @submit.prevent="submit">
      <label for="email" class="label">Почта</label>
      <input id="email" v-model="email" type="email" autocomplete="username" inputmode="email" @input="error = ''" />
      <label for="pw" class="label">Пароль</label>
      <input id="pw" v-model="password" type="password" autocomplete="current-password" @input="error = ''" />
      <p v-if="error" class="err" role="alert">{{ error }}</p>
      <button type="submit" class="btn-primary" :disabled="busy">{{ busy ? 'Входим…' : 'Войти' }}</button>
    </form>
    <div class="spacer"></div>
  </main>
</template>

<style scoped>
.h {
  font-size: 28px;
  font-weight: 800;
  margin: 0;
}
.sub {
  color: var(--text-2);
  margin: 0;
  line-height: 1.5;
}
.card {
  gap: 10px;
}
.err {
  color: var(--danger);
  font-size: 14px;
  margin: 0;
}
</style>
