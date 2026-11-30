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
  const inside = !!session.uid && !!session.family;
  if (to.meta.open) return inside ? '/' : true;
  if (!inside) return '/login';
  if (to.path !== '/welcome' && (!welcomed() || !session.family?.birthAt)) return '/welcome';
  return true;
});
