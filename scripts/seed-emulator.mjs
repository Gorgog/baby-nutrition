// Заполнить ЭМУЛЯТОРЫ синтетикой: два независимых аккаунта. У mom — неделя записей, лекарства, напоминание;
// у dad — только своя дата рождения (чужих записей он не видит: один аккаунт = свои данные, BN-account).
// Запуск при поднятых эмуляторах: npm run seed. На прод не ходит: адреса эмуляторов задаются здесь же.
// Демо-проект — GCLOUD_PROJECT (по умолчанию demo-baby-nutrition; пара к VITE_EMULATOR_PROJECT приложения).
// Тестовые входы (только эмулятор): mom@example.test / dad@example.test, пароль test-pass-1.
process.env.FIRESTORE_EMULATOR_HOST ??= '127.0.0.1:8080';
process.env.FIREBASE_AUTH_EMULATOR_HOST ??= '127.0.0.1:9099';

const { initializeApp } = await import('firebase-admin/app');
const { getAuth } = await import('firebase-admin/auth');
const { getFirestore, Timestamp } = await import('firebase-admin/firestore');

initializeApp({ projectId: process.env.GCLOUD_PROJECT ?? 'demo-baby-nutrition' });
const auth = getAuth();
const db = getFirestore();
const PASSWORD = 'test-pass-1';
const MOM = 'mom';

async function user(uid, email) {
  try {
    await auth.deleteUser(uid);
  } catch {
    /* не было */
  }
  await auth.createUser({ uid, email, password: PASSWORD, emailVerified: true });
}

async function clear(path) {
  const snap = await db.collection(path).get();
  await Promise.all(snap.docs.map((d) => d.ref.delete()));
}

await user('mom', 'mom@example.test');
await user('dad', 'dad@example.test');
await Promise.all(
  ['mom', 'dad'].flatMap((uid) => ['events', 'medicines', 'subscriptions'].map((c) => clear(`users/${uid}/${c}`)))
);
await db.doc('reminders/dad').delete();

const now = new Date();
const at = (daysAgo, h, m) => {
  const d = new Date(now.getFullYear(), now.getMonth(), now.getDate() - daysAgo, h, m);
  return Timestamp.fromDate(d);
};
const birth = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 23, 9, 20);
await db.doc(`users/${MOM}`).set({ birthAt: Timestamp.fromDate(birth) });
await db
  .doc('users/dad')
  .set({ birthAt: Timestamp.fromDate(new Date(now.getFullYear(), now.getMonth(), now.getDate() - 40, 14, 5)) });

const batch = db.batch();
const ev = () => db.collection(`users/${MOM}/events`).doc();
// Синтетический ритм: кормление каждые ~3 ч, объёмы 30–50 мл, грудь 10–20 мин; сегодня — до текущего часа.
const slots = [
  [0, 40],
  [3, 10],
  [6, 25],
  [9, 40],
  [12, 45],
  [15, 10],
  [18, 10],
  [21, 20]
];
for (let day = 6; day >= 0; day--) {
  slots.forEach(([h, m], i) => {
    const start = at(day, h, m);
    if (start.toDate() > now) return;
    const end = Timestamp.fromMillis(start.toMillis() + (20 + (i % 3) * 5) * 60_000);
    // Кормление, которое по времени ещё шло бы, не кладём: иначе в эти 20–30 мин на главной нет «Начать кормление»
    // и регрессия падает в зависимости от часа запуска.
    if (end.toMillis() > Date.now()) return;
    const ml = 30 + ((day * 7 + i * 5) % 25);
    const breastSec = (10 + ((day * 3 + i * 7) % 11)) * 60 + 15;
    // Виды кормлений (BN-edits): левая и правая грудь; молоко; смесь; грудь + докорм молоком и смесью. Самые старые
    // (6 дней назад) — в формате до BN-edits (поле ml): приложение читает оба.
    const kind = (day + i) % 4;
    const half = Math.round(breastSec / 2);
    const side = i % 2 ? 'right' : 'left';
    const empty = { milkMl: 0, formulaMl: 0, leftSec: 0, rightSec: 0, breastSince: null };
    const rec =
      day === 6
        ? kind % 2
          ? { ml, bottleKind: 'formula', breastSec: 0, breastSince: null }
          : { ml: 0, bottleKind: 'milk', breastSec, breastSince: null }
        : kind === 0
          ? { ...empty, leftSec: breastSec - half, rightSec: half, breastSide: side }
          : kind === 1
            ? { ...empty, milkMl: ml }
            : kind === 2
              ? { ...empty, formulaMl: ml }
              : { ...empty, leftSec: breastSec, milkMl: 20, formulaMl: Math.round(ml / 2), breastSide: 'left' };
    batch.set(ev(), {
      type: 'feeding',
      startAt: start,
      endAt: end,
      ...rec,
      updatedAt: Timestamp.now()
    });
  });
  for (const [h, kind] of [
    [8, 'pee'],
    [11, 'poop'],
    [14, 'pee'],
    [17, 'both'],
    [20, 'pee']
  ]) {
    const t = at(day, h, 30);
    if (t.toDate() <= now) batch.set(ev(), { type: 'diaper', startAt: t, kind, updatedAt: Timestamp.now() });
  }
  const med = at(day, 11, 5);
  if (med.toDate() <= now)
    batch.set(ev(), {
      type: 'medicine',
      startAt: med,
      name: 'Капли для животика',
      amount: 3,
      unit: 'капли',
      updatedAt: Timestamp.now()
    });
}
batch.set(db.collection(`users/${MOM}/medicines`).doc(), {
  name: 'Капли для животика',
  usualAmount: 3,
  unit: 'капли',
  updatedAt: Timestamp.now()
});
batch.set(db.collection(`users/${MOM}/medicines`).doc(), {
  name: 'Витамин (пример)',
  usualAmount: 1,
  unit: 'капли',
  updatedAt: Timestamp.now()
});
await batch.commit();
await db.doc(`reminders/${MOM}`).set({ dueAt: Timestamp.fromMillis(Date.now() + 45 * 60_000), sentAt: null });
console.log('эмулятор заполнен — входы mom@example.test (неделя записей) / dad@example.test (пусто)');
process.exit(0);
