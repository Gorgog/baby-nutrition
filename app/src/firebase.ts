// Подключение Firebase. Ключи веб-конфига Firebase публичны по замыслу — защищают данные правила Firestore.
// Локально (npm run dev) приложение ходит в эмуляторы на demo-проекте; прод-конфиг — переменные VITE_FIREBASE_*.
import { initializeApp } from 'firebase/app';
import { connectAuthEmulator, getAuth, indexedDBLocalPersistence, initializeAuth } from 'firebase/auth';
import {
  connectFirestoreEmulator,
  initializeFirestore,
  persistentLocalCache,
  persistentMultipleTabManager
} from 'firebase/firestore';
import { connectFunctionsEmulator, getFunctions } from 'firebase/functions';

const env = import.meta.env;
// Эмуляторы — явно (VITE_USE_EMULATORS=1) или в npm run dev без прод-конфига; прод-сборку без конфига
// ловит vite.config.ts (ревью L4), чтобы установленное приложение не стучалось в localhost.
export const useEmulators = env.VITE_USE_EMULATORS === '1' || (env.DEV && !env.VITE_FIREBASE_PROJECT_ID);

// Демо-проект эмуляторов: по умолчанию demo-baby-nutrition; другой (VITE_EMULATOR_PROJECT) — свои данные в тех же
// эмуляторах, когда ими пользуется ещё одна ветка (сид и тесты правил не стирают её данные).
const demoProject = env.VITE_EMULATOR_PROJECT || 'demo-baby-nutrition';
const config = useEmulators
  ? { apiKey: 'demo-key', authDomain: `${demoProject}.firebaseapp.com`, projectId: demoProject, appId: 'demo' }
  : {
      apiKey: env.VITE_FIREBASE_API_KEY,
      authDomain: env.VITE_FIREBASE_AUTH_DOMAIN,
      projectId: env.VITE_FIREBASE_PROJECT_ID,
      appId: env.VITE_FIREBASE_APP_ID,
      messagingSenderId: env.VITE_FIREBASE_SENDER_ID
    };

export const firebaseApp = initializeApp(config);

// indexedDB: вход переживает перезапуск установленного приложения на iPhone.
export const auth = (() => {
  try {
    return initializeAuth(firebaseApp, { persistence: indexedDBLocalPersistence });
  } catch {
    return getAuth(firebaseApp);
  }
})();

// Офлайн: записи ложатся в локальный кэш и уходят на сервер, когда появится сеть.
export const db = initializeFirestore(firebaseApp, {
  localCache: persistentLocalCache({ tabManager: persistentMultipleTabManager() })
});

export const functions = getFunctions(firebaseApp, 'europe-west1');

if (useEmulators) {
  const host = location.hostname;
  // Свой эмулятор Auth (VITE_AUTH_EMULATOR_PORT): клиентский вход в эмуляторе не разделяется по проектам.
  connectAuthEmulator(auth, `http://${host}:${env.VITE_AUTH_EMULATOR_PORT || 9099}`, { disableWarnings: true });
  connectFirestoreEmulator(db, host, 8080);
  connectFunctionsEmulator(functions, host, 5001);
}
