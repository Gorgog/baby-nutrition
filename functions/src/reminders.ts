// Рассылка напоминаний «пора кормить» (решение push-timer-vue): функция раз в минуту берёт наступившие
// напоминания, ставит отметку «отправлено» ДО отправки (два запуска не пришлют дважды) и шлёт Web Push
// на все телефоны семьи. Логика без Firebase — хранилище и отправка подставляются (тесты на моках).

export interface StoredSubscription {
  id: string;
  uid: string;
  endpoint: string;
  keys: { p256dh: string; auth: string };
}

export interface DueReminder {
  fid: string;
  dueAt: Date;
  attempts: number;
}

export interface ReminderStore {
  /** Напоминания с dueAt <= now и без отметки «отправлено». */
  listDue(now: Date): Promise<DueReminder[]>;
  /** Атомарно поставить sentAt = now, если его ещё нет. false — забрал другой запуск. */
  claim(fid: string, now: Date, attempts: number): Promise<boolean>;
  /** Снять отметку, чтобы следующий запуск повторил. */
  release(fid: string): Promise<void>;
  subscriptions(fid: string): Promise<StoredSubscription[]>;
  deleteSubscription(fid: string, id: string): Promise<void>;
}

export interface PushSender {
  send(sub: StoredSubscription, payload: object): Promise<void>;
}

export const MAX_ATTEMPTS = 5;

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

/** Отправить на все подписки; мёртвые (404/410) удалить. */
export async function sendToAll(
  store: Pick<ReminderStore, 'deleteSubscription'>,
  sender: PushSender,
  fid: string,
  subs: StoredSubscription[],
  payload: object
): Promise<{ sent: number; removed: number; failed: number }> {
  let sent = 0;
  let removed = 0;
  let failed = 0;
  await Promise.all(
    subs.map(async (s) => {
      try {
        await sender.send(s, payload);
        sent++;
      } catch (e) {
        if (gone(e)) {
          await store.deleteSubscription(fid, s.id).catch((err) => console.warn(`удалить ${fid}/${s.id} не вышло`, err?.message));
          removed++;
        } else {
          failed++;
          console.warn(`push ${fid}/${s.id} не ушёл`, (e as Error)?.message);
        }
      }
    })
  );
  return { sent, removed, failed };
}

export async function processDueReminders(store: ReminderStore, sender: PushSender, now: Date, appUrl: string) {
  const due = await store.listDue(now);
  let sent = 0;
  let removed = 0;
  const release = async (fid: string, attempts: number) => {
    if (attempts >= MAX_ATTEMPTS) return;
    try {
      await store.release(fid);
    } catch (e) {
      console.warn(`release ${fid} не прошёл`, (e as Error)?.message);
    }
  };
  // Каждая семья — отдельно: сбой на одной не мешает другим.
  for (const r of due) {
    const attempts = r.attempts + 1;
    let claimed = false;
    try {
      claimed = await store.claim(r.fid, now, attempts);
      if (!claimed) continue;
      const subs = await store.subscriptions(r.fid);
      const res = await sendToAll(store, sender, r.fid, subs, reminderPayload(appUrl));
      sent += res.sent;
      removed += res.removed;
      // Ни один телефон не получил из-за сбоя (не из-за мёртвых подписок) — повторить через минуту, но не бесконечно.
      if (res.sent === 0 && res.failed > 0) await release(r.fid, attempts);
    } catch (e) {
      console.error(`напоминание ${r.fid}: сбой`, (e as Error)?.message);
      if (claimed) await release(r.fid, attempts);
    }
  }
  return { families: due.length, sent, removed };
}
