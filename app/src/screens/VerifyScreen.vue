<script setup lang="ts">
// Почта не подтверждена — дальше не пускаем (BN-signup, строго: правила Firestore тоже требуют подтверждения).
import { onUnmounted, ref } from 'vue';
import { logOut, resendVerification } from '../data/repo';
import { confirmVerified, session } from '../state/session';

const PAUSE_S = 60;
const busy = ref(false);
const error = ref('');
const notice = ref('');
const wait = ref(0);
let timer: ReturnType<typeof setInterval> | undefined;

function startPause() {
  wait.value = PAUSE_S;
  clearInterval(timer);
  timer = setInterval(() => {
    if (--wait.value <= 0) clearInterval(timer);
  }, 1000);
}
onUnmounted(() => clearInterval(timer));

async function check() {
  error.value = '';
  notice.value = '';
  busy.value = true;
  try {
    // Подтверждён — router.ts сам уведёт дальше, когда загрузятся данные.
    if (!(await confirmVerified())) error.value = 'Почта пока не подтверждена. Откройте ссылку из письма, потом нажмите «Я подтвердил(а)».';
  } catch {
    error.value = 'Нет интернета. Подключитесь к сети и попробуйте снова.';
  } finally {
    busy.value = false;
  }
}

async function resend() {
  error.value = '';
  notice.value = '';
  try {
    await resendVerification();
    session.mailSent = true;
    notice.value = 'Отправили новое письмо. Письма нет — загляните в «Спам».';
    startPause();
  } catch (e) {
    error.value =
      (e as { code?: string })?.code === 'auth/too-many-requests'
        ? 'Писем было слишком много подряд. Подождите несколько минут и попробуйте снова.'
        : 'Письмо не отправилось. Проверьте интернет и попробуйте снова.';
  }
}
</script>

<template>
  <main class="screen verify">
    <div class="spacer"></div>
    <h1 class="h">Подтвердите почту</h1>
    <p v-if="session.mailSent === false" class="err" role="alert">
      Письмо на <b>{{ session.email }}</b> не ушло. Нажмите «Отправить письмо ещё раз».
    </p>
    <p v-else-if="session.mailSent" class="sub">
      Мы отправили письмо на <b>{{ session.email }}</b>. Откройте ссылку из письма, затем вернитесь сюда. Письма нет —
      проверьте папку «Спам».
    </p>
    <p v-else class="sub">
      Почта <b>{{ session.email }}</b> ещё не подтверждена. Откройте ссылку из письма, которое пришло при регистрации,
      или отправьте письмо ещё раз.
    </p>
    <p v-if="error" class="err" role="alert">{{ error }}</p>
    <p v-if="notice" class="ok" role="status">{{ notice }}</p>
    <button type="button" class="btn-primary" :disabled="busy" @click="check">
      {{ busy ? 'Проверяем…' : 'Я подтвердил(а)' }}
    </button>
    <button type="button" class="btn-secondary" :disabled="wait > 0" @click="resend">
      {{ wait > 0 ? `Отправить ещё раз — через ${wait} с` : 'Отправить письмо ещё раз' }}
    </button>
    <button type="button" class="link-btn out" @click="logOut()">Выйти — другая почта</button>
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
  overflow-wrap: anywhere;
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
}
.out {
  align-self: center;
  color: var(--muted);
}
</style>
