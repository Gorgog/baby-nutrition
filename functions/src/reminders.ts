// Рассылка напоминаний «пора кормить» (решение push-timer-vue): функция раз в минуту берёт наступившие
// напоминания, ставит отметку «отправлено» ДО отправки (два запуска не пришлют дважды) и шлёт Web Push
// на все телефоны аккаунта. Логика без Firebase — хранилище и отправка подставляются (тесты на моках).

export interface StoredSubscription {
  id: string;
  endpoint: string;
  keys: { p256dh: string; auth: string };
}

export interface DueReminder {
  uid: string;
  dueAt: Date;
  attempts: number;
}

export interface ReminderStore {
  /** Напоминания с dueAt <= now и без отметки «отправлено». */
  listDue(now: Date): Promise<DueReminder[]>;
  /** Атомарно поставить sentAt = now, если его ещё нет. false — забрал другой запуск. */
  claim(uid: string, now: Date, attempts: number): Promise<boolean>;
  /** Снять отметку, чтобы следующий запуск повторил. */
  release(uid: string): Promise<void>;
  subscriptions(uid: string): Promise<StoredSubscription[]>;
  deleteSubscription(uid: string, id: string): Promise<void>;
}

export interface PushSender {
  send(sub: StoredSubscription, payload: object): Promise<void>;
}

export const MAX_ATTEMPTS = 5;
/** Больше телефонов одного аккаунта за раз не шлём: регистрация открыта, подписки пишет клиент (ревью BN-signup H2). */
export const MAX_SUBS_PER_USER = 10;
/** Напоминание старше суток — мусор или забытое: не берём, иначе оно встаёт первым в очередь (сортировка по dueAt). */
export const STALE_MS = 24 * 3600_000;

// Адреса браузерных пуш-сервисов: Apple (Safari/iOS), Google (Chrome/Android), Mozilla, Microsoft.
// Функция ходит только туда — подписка с чужим адресом не заставит её стучаться на произвольный сервер.
const PUSH_HOSTS = [/^web\.push\.apple\.com$/, /^fcm\.googleapis\.com$/, /\.push\.services\.mozilla\.com$/, /\.notify\.windows\.com$/];

export function isPushServiceEndpoint(endpoint: string): boolean {
  if (typeof endpoint !== 'string' || endpoint.length > 1024) return false;
  let url: URL;
  try {
    url = new URL(endpoint);
  } catch {
    return false;
  }
  return url.protocol === 'https:' && url.port === '' && PUSH_HOSTS.some((h) => h.test(url.hostname));
}

/** Декларативный Web Push (iOS 18.4+ показывает сам); тот же JSON разбирает sw.ts на Android. */
export function reminderPayload(appUrl: string) {
  return {
    web_push: 8030,
    notification: {
      title: 'Пора кормить',
      body: 'Сработало напоминание, поставленное после кормления',
      navigate: appUrl,
      lang: 'ru-RU',
      tag: 'feeding-reminder'
    }
  };
}

const gone = (e: unknown) => {
  const code = (e as { statusCode?: number })?.statusCode;
  return code === 404 || code === 410;
};

/** Отправить на подписки (не больше MAX_SUBS_PER_USER); мёртвые (404/410) и с чужим адресом — удалить. */
export async function sendToAll(
  store: Pick<ReminderStore, 'deleteSubscription'>,
  sender: PushSender,
  uid: string,
  subs: StoredSubscription[],
  payload: object
): Promise<{ sent: number; removed: number; failed: number }> {
  let sent = 0;
  let removed = 0;
  let failed = 0;
  const drop = (s: StoredSubscription) =>
    store.deleteSubscription(uid, s.id).catch((err) => console.warn(`удалить ${uid}/${s.id} не вышло`, err?.message));
  const valid = subs.filter((s) => isPushServiceEndpoint(s.endpoint));
  for (const s of subs) if (!valid.includes(s)) await drop(s);
  removed += subs.length - valid.length;
  await Promise.all(
    valid.slice(0, MAX_SUBS_PER_USER).map(async (s) => {
      try {
        await sender.send(s, payload);
        sent++;
      } catch (e) {
        if (gone(e)) {
          await drop(s);
          removed++;
        } else {
          failed++;
          console.warn(`push ${uid}/${s.id} не ушёл`, (e as Error)?.message);
        }
      }
    })
  );
  return { sent, removed, failed };
}

export async function processDueReminders(store: ReminderStore, sender: PushSender, now: Date, appUrl: string) {
  const due = (await store.listDue(now)).filter((r) => now.getTime() - r.dueAt.getTime() <= STALE_MS);
  let sent = 0;
  let removed = 0;
  const release = async (uid: string, attempts: number) => {
    if (attempts >= MAX_ATTEMPTS) return;
    try {
      await store.release(uid);
    } catch (e) {
      console.warn(`release ${uid} не прошёл`, (e as Error)?.message);
    }
  };
  // Каждый аккаунт — отдельно: сбой у одного не мешает другим.
  for (const r of due) {
    const attempts = r.attempts + 1;
    let claimed = false;
    try {
      claimed = await store.claim(r.uid, now, attempts);
      if (!claimed) continue;
      const subs = await store.subscriptions(r.uid);
      const res = await sendToAll(store, sender, r.uid, subs, reminderPayload(appUrl));
      sent += res.sent;
      removed += res.removed;
      // Ни один телефон не получил из-за сбоя (не из-за мёртвых подписок) — повторить через минуту, но не бесконечно.
      if (res.sent === 0 && res.failed > 0) await release(r.uid, attempts);
    } catch (e) {
      console.error(`напоминание ${r.uid}: сбой`, (e as Error)?.message);
      if (claimed) await release(r.uid, attempts);
    }
  }
  return { users: due.length, sent, removed };
}
