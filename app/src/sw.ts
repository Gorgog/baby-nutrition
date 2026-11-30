/// <reference lib="webworker" />
// Service worker: офлайн-кэш приложения и показ пуша.
// Сервер шлёт декларативный Web Push ({ web_push: 8030, notification: {...} }): iOS 18.4+ показывает его сам,
// а здесь тот же JSON показываем для Android/Chrome и старых iOS.
import { cleanupOutdatedCaches, createHandlerBoundToURL, precacheAndRoute } from 'workbox-precaching';
import { NavigationRoute, registerRoute } from 'workbox-routing';

declare const self: ServiceWorkerGlobalScope;

precacheAndRoute(self.__WB_MANIFEST);
cleanupOutdatedCaches();
registerRoute(new NavigationRoute(createHandlerBoundToURL('/index.html')));

self.addEventListener('install', () => void self.skipWaiting());
self.addEventListener('activate', (e) => e.waitUntil(self.clients.claim()));

interface PushPayload {
  web_push?: number;
  notification?: { title?: string; body?: string; navigate?: string; tag?: string };
}

self.addEventListener('push', (event) => {
  let data: PushPayload = {};
  try {
    data = event.data?.json() ?? {};
  } catch {
    data = { notification: { title: 'Кормления', body: event.data?.text() ?? '' } };
  }
  const n = data.notification ?? {};
  event.waitUntil(
    self.registration.showNotification(n.title ?? 'Пора кормить', {
      body: n.body ?? '',
      tag: n.tag ?? 'feeding-reminder',
      icon: '/icon-192.png',
      badge: '/icon-192.png',
      data: { url: n.navigate ?? '/' },
      requireInteraction: true,
      // Тот же tag заменяет прошлое уведомление — без renotify замена приходит беззвучно (Chrome/Android).
      renotify: true
    } as NotificationOptions & { renotify: boolean }) // renotify нет в lib.dom TypeScript, браузеры его знают
  );
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const url = (event.notification.data as { url?: string } | undefined)?.url ?? '/';
  event.waitUntil(
    (async () => {
      const wins = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
      const win = wins[0];
      if (win) {
        await win.focus();
        if ('navigate' in win) await (win as WindowClient).navigate(url);
        return;
      }
      await self.clients.openWindow(url);
    })()
  );
});
