import { createRouter, createWebHistory } from 'vue-router';
import { watch } from 'vue';
import { session } from './state/session';
import { welcomed } from './state/welcome';

const whenReady = () =>
  new Promise<void>((resolve) => {
    if (session.ready) return resolve();
    const stop = watch(
      () => session.ready,
      (r) => {
        if (r) {
          stop();
          resolve();
        }
      }
    );
  });

export const router = createRouter({
  history: createWebHistory(),
  routes: [
    { path: '/login', component: () => import('./screens/LoginScreen.vue'), meta: { open: true } },
    { path: '/verify', component: () => import('./screens/VerifyScreen.vue'), meta: { verify: true } },
    { path: '/welcome', component: () => import('./screens/WelcomeScreen.vue') },
    { path: '/', component: () => import('./screens/MainScreen.vue') },
    { path: '/feeding', component: () => import('./screens/FeedingScreen.vue') },
    { path: '/feeding/:id/done', component: () => import('./screens/FinishScreen.vue') },
    { path: '/medicine', component: () => import('./screens/MedicineScreen.vue') },
    { path: '/diaper', component: () => import('./screens/DiaperScreen.vue') },
    { path: '/week', component: () => import('./screens/WeekScreen.vue') },
    { path: '/settings', component: () => import('./screens/SettingsScreen.vue') },
    { path: '/age', component: () => import('./screens/AgeScreen.vue') },
    { path: '/:rest(.*)*', redirect: '/' }
  ]
});

router.beforeEach(async (to) => {
  await whenReady();
  // Вошёл, но почту ещё не подтвердил — только экран подтверждения (BN-signup, строго).
  const waiting = !!session.uid && !session.verified;
  const inside = !!session.uid && session.verified && !!session.family;
  if (to.meta.verify) return waiting ? true : inside ? '/' : '/login';
  if (waiting) return '/verify';
  if (to.meta.open) return inside ? '/' : true;
  if (!inside) return '/login';
  if (to.path !== '/welcome' && (!welcomed() || !session.family?.birthAt)) return '/welcome';
  return true;
});

// Вход или выход сменили сессию, а маршрут остался прежним — перепроверить его теми же правилами.
// Ключ — строкой: новый снимок той же семьи (дата рождения, оптимистичная правка) не должен перебивать
// идущий переход повторной проверкой (ревью H2: «Начать» на первом запуске уводило обратно на /welcome).
watch(
  () => `${session.ready}|${session.uid}|${session.verified}|${session.family?.id ?? ''}`,
  () => {
    const ready = session.ready;
    // Пока идёт первый переход (адрес ещё стартовый, без совпадений), проверку сделает он сам — не перебивать его.
    if (!ready || router.currentRoute.value.matched.length === 0) return;
    // force: переход на тот же адрес иначе пропускается, и проверка выше не запускается.
    void router.replace({ path: router.currentRoute.value.fullPath, force: true });
  }
);
