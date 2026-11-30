// Cloud Functions (тариф Blaze): напоминания раз в минуту и тестовый пуш.
// Ключ VAPID_PRIVATE_KEY — секрет (firebase functions:secrets:set), в репозитории его нет.
import { initializeApp } from 'firebase-admin/app';
import { getFirestore, Timestamp } from 'firebase-admin/firestore';
import { defineSecret, defineString } from 'firebase-functions/params';
import { onSchedule } from 'firebase-functions/v2/scheduler';
import { HttpsError, onCall } from 'firebase-functions/v2/https';
import webpush from 'web-push';
import { processDueReminders, sendToAll, type PushSender, type ReminderStore, type StoredSubscription } from './reminders.js';

initializeApp();
const db = getFirestore();

const VAPID_PRIVATE_KEY = defineSecret('VAPID_PRIVATE_KEY');
const VAPID_PUBLIC_KEY = defineString('VAPID_PUBLIC_KEY');
const APP_URL = defineString('APP_URL'); // https://<проект>.web.app/ — и subject VAPID, и ссылка из уведомления
const REGION = 'europe-west1';

function sender(): PushSender {
  webpush.setVapidDetails(APP_URL.value(), VAPID_PUBLIC_KEY.value(), VAPID_PRIVATE_KEY.value());
  return {
    async send(sub, payload) {
      // topic — по tag уведомления: недоставленный тест не вытесняет недоставленное напоминание (ревью L2).
      const tag = (payload as { notification?: { tag?: string } }).notification?.tag ?? 'feeding';
      await webpush.sendNotification({ endpoint: sub.endpoint, keys: sub.keys }, JSON.stringify(payload), {
        TTL: 60 * 60,
        urgency: 'high',
        topic: tag.replace(/[^A-Za-z0-9_-]/g, '').slice(0, 32) || 'feeding',
        timeout: 10_000
      });
    }
  };
}

async function familySubscriptions(fid: string): Promise<StoredSubscription[]> {
  const snap = await db.collection('families').doc(fid).collection('subscriptions').get();
  return snap.docs.map((d) => ({ id: d.id, uid: d.get('uid'), endpoint: d.get('endpoint'), keys: d.get('keys') }));
}

const store: ReminderStore = {
  async listDue(now) {
    const snap = await db.collection('reminders').where('dueAt', '<=', Timestamp.fromDate(now)).get();
    return snap.docs
      .filter((d) => !d.get('sentAt'))
      .map((d) => ({ fid: d.id, dueAt: (d.get('dueAt') as Timestamp).toDate(), attempts: Number(d.get('attempts') ?? 0) }));
  },
  async claim(fid, now, attempts) {
    const ref = db.collection('reminders').doc(fid);
    return db.runTransaction(async (tx) => {
      const d = await tx.get(ref);
      if (!d.exists || d.get('sentAt')) return false;
      // Клиент мог успеть переставить напоминание на позже (ревью M6) — не отправлять раньше срока.
      if ((d.get('dueAt') as Timestamp).toMillis() > now.getTime()) return false;
      tx.update(ref, { sentAt: Timestamp.fromDate(now), attempts });
      return true;
    });
  },
  async release(fid) {
    // Документ мог исчезнуть (клиент снял напоминание) — тогда и повторять нечего.
    const ref = db.collection('reminders').doc(fid);
    await db.runTransaction(async (tx) => {
      if ((await tx.get(ref)).exists) tx.update(ref, { sentAt: null });
    });
  },
  subscriptions: familySubscriptions,
  async deleteSubscription(fid, id) {
    await db.collection('families').doc(fid).collection('subscriptions').doc(id).delete();
  }
};

export const sendDueReminders = onSchedule(
  { schedule: 'every 1 minutes', region: REGION, secrets: [VAPID_PRIVATE_KEY], retryCount: 0, timeoutSeconds: 50 },
  async () => {
    const r = await processDueReminders(store, sender(), new Date(), APP_URL.value());
    if (r.families) console.log('напоминания', r);
  }
);

/** «Прислать тестовый пуш» — только на свои телефоны вызывающего. */
export const sendTestPush = onCall({ region: REGION, secrets: [VAPID_PRIVATE_KEY] }, async (req) => {
  const uid = req.auth?.uid;
  const fid = String((req.data as { fid?: unknown })?.fid ?? '');
  if (!uid) throw new HttpsError('unauthenticated', 'Нужно войти');
  if (!/^[A-Za-z0-9_-]{1,64}$/.test(fid)) throw new HttpsError('invalid-argument', 'Нет семьи');
  const fam = await db.collection('families').doc(fid).get();
  if (!fam.exists || !(fam.get('members') as string[] | undefined)?.includes(uid)) {
    throw new HttpsError('permission-denied', 'Не участник семьи');
  }
  const mine = (await familySubscriptions(fid)).filter((s) => s.uid === uid);
  const payload = {
    web_push: 8030,
    notification: {
      title: 'Тестовое уведомление',
      body: 'Уведомления на этом телефоне работают',
      navigate: APP_URL.value(),
      tag: 'test'
    }
  };
  const res = await sendToAll(store, sender(), fid, mine, payload);
  return { sent: res.sent };
});
