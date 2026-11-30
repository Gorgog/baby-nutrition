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

// При каждом входе в семью — обновить пуш-подписку этого телефона (могла смениться или протухнуть).
watch(
  () => session.family?.id,
  (id) => id && void refreshPush(id)
);

if ('serviceWorker' in navigator && import.meta.env.PROD) registerSW({ immediate: true });

createApp(App).use(router).mount('#app');
