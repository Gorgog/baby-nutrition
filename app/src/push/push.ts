// Web Push на этом телефоне (решение push-timer-vue: прямой Web Push по VAPID, не FCM).
// iPhone: пуш работает только в приложении, добавленном на экран «Домой» (iOS 16.4+), и разрешение — только по нажатию.
import { deleteSubscription, saveSubscription } from '../data/repo';

export type PushState = 'unsupported' | 'need-install' | 'not-configured' | 'default' | 'denied' | 'granted';

const VAPID = import.meta.env.VITE_VAPID_PUBLIC_KEY as string | undefined;

const isIOS = () => /iPhone|iPad|iPod/.test(navigator.userAgent);
const standalone = () =>
  matchMedia('(display-mode: standalone)').matches || (navigator as Navigator & { standalone?: boolean }).standalone === true;

export function pushState(): PushState {
  if (isIOS() && !standalone()) return 'need-install';
  if (!('serviceWorker' in navigator) || !('PushManager' in window) || !('Notification' in window)) return 'unsupported';
  if (!VAPID) return 'not-configured';
  return Notification.permission as 'default' | 'denied' | 'granted';
}

function keyBytes(base64url: string): Uint8Array<ArrayBuffer> {
  const pad = '='.repeat((4 - (base64url.length % 4)) % 4);
  const raw = atob((base64url + pad).replace(/-/g, '+').replace(/_/g, '/'));
  const out = new Uint8Array(new ArrayBuffer(raw.length));
  for (let i = 0; i < raw.length; i++) out[i] = raw.charCodeAt(i);
  return out;
}

function deviceName(): string {
  const ua = navigator.userAgent;
  if (/iPhone/.test(ua)) return 'iPhone';
  if (/Android/.test(ua)) return 'Android';
  return 'Браузер';
}

async function subscribe(): Promise<PushSubscription> {
  const reg = await navigator.serviceWorker.ready;
  const key = keyBytes(VAPID!);
  const existing = await reg.pushManager.getSubscription();
  // Подписка на старый VAPID-ключ (ключ сменили) не примет пуши — переподписаться.
  const cur = existing?.options.applicationServerKey;
  // Браузер не отдаёт ключ (null) — считать подписку годной, иначе переподписка на каждом запуске.
  if (existing && (!cur || sameBytes(new Uint8Array(cur), key))) return existing;
  if (existing) await existing.unsubscribe();
  return reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: key });
}

function sameBytes(a: Uint8Array, b: Uint8Array): boolean {
  return a.length === b.length && a.every((x, i) => x === b[i]);
}

/** Выход из аккаунта: отписать этот телефон, чтобы напоминания аккаунта на него больше не шли. */
export async function dropPush(uid: string): Promise<void> {
  try {
    const reg = 'serviceWorker' in navigator ? await navigator.serviceWorker.getRegistration() : undefined;
    const sub = await reg?.pushManager.getSubscription();
    if (!sub) return;
    if (uid) await deleteSubscription(uid, sub.endpoint);
    await sub.unsubscribe(); // даже без сети: сервер получит 410 и удалит подписку сам
  } catch (e) {
    console.warn('Не удалось отписать телефон от уведомлений', e);
  }
}

/** По нажатию «Разрешить уведомления»: спросить разрешение, подписаться, сохранить подписку аккаунту. */
export async function enablePush(uid: string): Promise<PushState> {
  const st = pushState();
  if (st !== 'default' && st !== 'granted') return st;
  const perm = await Notification.requestPermission();
  if (perm !== 'granted') return perm as PushState;
  const sub = await subscribe();
  await saveSubscription(uid, sub.toJSON(), deviceName());
  return 'granted';
}

/** При каждом запуске: подписка могла смениться или протухнуть — обновить её и метку времени. */
export async function refreshPush(uid: string): Promise<void> {
  if (pushState() !== 'granted') return;
  try {
    const sub = await subscribe();
    await saveSubscription(uid, sub.toJSON(), deviceName());
  } catch (e) {
    console.warn('Не удалось обновить пуш-подписку', e);
  }
}
