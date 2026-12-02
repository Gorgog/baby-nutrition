<script setup lang="ts">
// Вход, регистрация и сброс пароля по почте (регистрация открыта — BN-signup). После регистрации router.ts
// уводит на «Подтвердите почту», после входа подтверждённого — на главную.
import { computed, ref } from 'vue';
import { resetPassword, signIn, signUp } from '../data/repo';
import { session } from '../state/session';

type Mode = 'in' | 'up' | 'reset';
const mode = ref<Mode>('in');
const email = ref('');
const password = ref('');
const error = ref('');
const notice = ref('');
const busy = ref(false);

const title = computed(() => ({ in: 'Вход', up: 'Новый аккаунт', reset: 'Сброс пароля' })[mode.value]);
const cta = computed(() =>
  busy.value
    ? { in: 'Входим…', up: 'Создаём…', reset: 'Отправляем…' }[mode.value]
    : { in: 'Войти', up: 'Создать аккаунт', reset: 'Прислать письмо' }[mode.value]
);

function go(m: Mode) {
  mode.value = m;
  error.value = '';
  notice.value = '';
}

const SHORT_PASSWORD = 'Пароль слишком короткий — нужно не меньше 6 символов.';
const RESET_SENT = 'Если с этой почтой есть аккаунт, мы отправили письмо со ссылкой для нового пароля. Письма нет — загляните в «Спам».';

/** Коды ошибок Firebase Auth → по-человечески. Неизвестный код — общий текст, без технических слов. */
function explain(e: unknown): string {
  const code = (e as { code?: string })?.code ?? '';
  if (code === 'auth/email-already-in-use') return 'С этой почтой уже есть аккаунт. Войдите или восстановите пароль.';
  if (code === 'auth/weak-password') return SHORT_PASSWORD;
  if (code === 'auth/invalid-email') return 'В адресе почты ошибка. Проверьте, как он написан.';
  if (code === 'auth/too-many-requests') return 'Слишком много попыток. Подождите несколько минут и попробуйте снова.';
  if (code === 'auth/network-request-failed') return 'Нет интернета. Подключитесь к сети и попробуйте снова.';
  // Firebase не говорит, чего нет — почты или верного пароля: так чужой не узнает, чья почта зарегистрирована.
  if (mode.value === 'in') return 'Неверная почта или пароль.';
  if (mode.value === 'up') return 'Не получилось создать аккаунт. Попробуйте ещё раз.';
  return 'Не получилось отправить письмо. Попробуйте ещё раз.';
}

async function submit() {
  error.value = '';
  notice.value = '';
  const mail = email.value.trim();
  if (!mail || (mode.value !== 'reset' && !password.value)) {
    error.value = mode.value === 'reset' ? 'Введите почту' : 'Введите почту и пароль';
    return;
  }
  if (mode.value === 'up' && password.value.length < 6) {
    error.value = SHORT_PASSWORD;
    return;
  }
  busy.value = true;
  try {
    if (mode.value === 'reset') {
      await resetPassword(mail);
      // Одинаковый ответ, есть такой аккаунт или нет: не подсказываем, какие почты зарегистрированы.
      notice.value = RESET_SENT;
    } else if (mode.value === 'up') {
      // Экран входа уже ушёл на «Подтвердите почту» (смена пользователя) — исход письма передаём через сессию.
      session.mailSent = (await signUp(mail, password.value)).mailSent;
    } else {
      // Ошибку загрузки после входа показывает App.vue («Повторить»): вошедшего сюда роутер не пускает.
      await signIn(mail, password.value);
    }
  } catch (e) {
    // Сброс пароля для несуществующей почты — тот же ответ, что и для существующей.
    if (mode.value === 'reset' && (e as { code?: string })?.code === 'auth/user-not-found') {
      notice.value = RESET_SENT;
    } else {
      error.value = explain(e);
    }
  } finally {
    busy.value = false;
  }
}
</script>

<template>
  <main class="screen login">
    <div class="spacer"></div>
    <h1 class="h">Кормления малыша</h1>
    <p class="sub">Дневник кормлений, лекарств и подгузников. Записи сохраняются и без сети.</p>
    <form class="card" novalidate @submit.prevent="submit">
      <h2 class="form-title">{{ title }}</h2>
      <div class="field">
        <label for="email" class="label">Почта</label>
        <input
          id="email"
          v-model="email"
          type="email"
          autocomplete="username"
          inputmode="email"
          @input="error = ''"
        />
      </div>
      <div v-if="mode !== 'reset'" class="field">
        <label for="pw" class="label">Пароль{{ mode === 'up' ? ' (не меньше 6 символов)' : '' }}</label>
        <input
          id="pw"
          v-model="password"
          type="password"
          :autocomplete="mode === 'up' ? 'new-password' : 'current-password'"
          @input="error = ''"
        />
      </div>
      <p v-if="error" class="err" role="alert">{{ error }}</p>
      <p v-if="notice" class="ok" role="status">{{ notice }}</p>
      <button type="submit" class="btn-primary" :disabled="busy">{{ cta }}</button>
      <div class="links">
        <template v-if="mode === 'in'">
          <button type="button" class="link-btn" @click="go('up')">Создать аккаунт</button>
          <button type="button" class="link-btn" @click="go('reset')">Забыли пароль?</button>
        </template>
        <button v-else type="button" class="link-btn" @click="go('in')">У меня уже есть аккаунт — войти</button>
      </div>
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
  gap: 14px;
}
.field {
  display: flex;
  flex-direction: column;
  gap: 6px;
}
.form-title {
  margin: 0;
  font-size: 20px;
  font-weight: 800;
}
.err {
  color: var(--danger);
  font-size: 14px;
  margin: 0;
}
.ok {
  color: var(--text-2);
  font-size: 14px;
  margin: 0;
  line-height: 1.5;
}
.links {
  display: flex;
  justify-content: space-between;
  flex-wrap: wrap;
  gap: 8px;
  margin-top: -6px;
}
</style>
