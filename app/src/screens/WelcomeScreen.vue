<script setup lang="ts">
// Первый запуск на телефоне: дата и время рождения (общие для аккаунта) и разрешение уведомлений (на этот телефон).
import { computed, ref } from 'vue';
import { useRouter } from 'vue-router';
import PushCard from '../components/PushCard.vue';
import Icon from '../components/Icon.vue';
import * as repo from '../data/repo';
import { babyAge, plural } from '../domain/age';
import { uid, now, session } from '../state/session';
import { markWelcomed } from '../state/welcome';

const router = useRouter();
const pad = (n: number) => String(n).padStart(2, '0');
const b = session.birthAt;
const date = ref(b ? `${b.getFullYear()}-${pad(b.getMonth() + 1)}-${pad(b.getDate())}` : '');
const time = ref(b ? `${pad(b.getHours())}:${pad(b.getMinutes())}` : '');
const birth = computed(() => {
  if (!date.value) return null;
  const d = new Date(`${date.value}T${time.value || '00:00'}`);
  return Number.isNaN(d.getTime()) || d.getTime() > Date.now() ? null : d;
});
const ageText = computed(() => {
  if (!birth.value) return '';
  const a = babyAge(birth.value, now.value);
  return `Малышу сейчас ${a.days} ${plural(a.days, ['день', 'дня', 'дней'])} ${a.hours} ч`;
});

function start() {
  if (!birth.value) return;
  const old = session.birthAt?.getTime();
  if (old !== birth.value.getTime()) repo.setBirth(uid(), birth.value);
  // Снимок профиля с новой датой приходит позже перехода — без этого роутер вернул бы на /welcome (ревью H2).
  session.birthAt = birth.value;
  markWelcomed();
  router.replace('/');
}
</script>

<template>
  <main class="screen">
    <header class="col">
      <span class="label">Один раз на этом телефоне</span>
      <h1 class="h">Настроим за минуту</h1>
      <span class="sub">Потом это можно поменять в настройках.</span>
    </header>

    <section class="card">
      <h2 class="q">Когда родился малыш?</h2>
      <div class="two">
        <div class="f"><label for="bdate" class="label">Дата</label><input id="bdate" v-model="date" type="date" /></div>
        <div class="f"><label for="btime" class="label">Время</label><input id="btime" v-model="time" type="time" /></div>
      </div>
      <span v-if="ageText" class="age">{{ ageText }}</span>
    </section>

    <section class="card">
      <h2 class="q"><Icon name="bell" :size="20" /> Напоминания о кормлении</h2>
      <span class="sub">Через 2–3 часа после кормления пришлём уведомление на этот телефон — даже если приложение закрыто.</span>
      <PushCard />
    </section>

    <div class="spacer"></div>
    <button type="button" class="btn-primary" :disabled="!birth" @click="start">Начать</button>
  </main>
</template>

<style scoped>
.col {
  display: flex;
  flex-direction: column;
  gap: 6px;
}
.h {
  font-size: 28px;
  font-weight: 800;
  margin: 0;
}
.sub {
  font-size: 15px;
  color: var(--text-2);
  line-height: 1.5;
}
.q {
  font-size: 17px;
  font-weight: 700;
  margin: 0;
  display: flex;
  align-items: center;
  gap: 8px;
}
.two {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 10px;
}
.f {
  display: flex;
  flex-direction: column;
  gap: 6px;
}
.age {
  color: var(--link);
  font-weight: 600;
  font-size: 14px;
}
.btn-primary:disabled {
  opacity: 0.5;
}
</style>
