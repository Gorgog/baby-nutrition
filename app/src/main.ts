import { createApp, watch } from 'vue';
import { registerSW } from 'virtual:pwa-register';
import App from './App.vue';
import { router } from './router';
import { refreshPush } from './push/push';
import { session, startSession } from './state/session';
import { applyTheme, theme } from './theme/theme';
import './theme/base.css';

applyTheme(theme.value);
startSession();

// При каждом входе подтверждённым аккаунтом — обновить пуш-подписку этого телефона (могла смениться или протухнуть).
watch(
  () => (session.ready && session.verified ? session.uid : ''),
  (uid) => uid && void refreshPush(uid)
);

// Новая версия сайта приходит сама (autoUpdate: новый service worker перезагружает страницу). Проверка обновления
// идёт при загрузке и — BN-edits — при каждом возврате в приложение: телефон держит открытую страницу часами и
// иначе показывал бы старую версию после выкладки. Записи в базе, перезагрузка ничего не теряет.
if ('serviceWorker' in navigator && import.meta.env.PROD)
  registerSW({
    immediate: true,
    onRegisteredSW(_url, reg) {
      if (!reg) return;
      document.addEventListener('visibilitychange', () => {
        if (document.visibilityState === 'visible') void reg.update().catch(() => undefined);
      });
    }
  });

createApp(App).use(router).mount('#app');
