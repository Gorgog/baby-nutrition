// Заполнить ЭМУЛЯТОРЫ синтетикой: два тестовых входа, семья, неделя записей, лекарства.
// Запуск при поднятых эмуляторах: npm run seed. На прод не ходит: адреса эмуляторов задаются здесь же.
// Тестовые входы (только эмулятор): mom@example.test / dad@example.test, пароль test-pass-1.
process.env.FIRESTORE_EMULATOR_HOST ??= '127.0.0.1:8080';
process.env.FIREBASE_AUTH_EMULATOR_HOST ??= '127.0.0.1:9099';

const { initializeApp } = await import('firebase-admin/app');
const { getAuth } = await import('firebase-admin/auth');
const { getFirestore, Timestamp } = await import('firebase-admin/firestore');

initializeApp({ projectId: 'demo-baby-nutrition' });
const auth = getAuth();
const db = getFirestore();
const PASSWORD = 'test-pass-1';
const FID = 'demo-family';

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
await Promise.all([clear(`families/${FID}/events`), clear(`families/${FID}/medicines`), clear(`families/${FID}/subscriptions`)]);

const now = new Date();
const at = (daysAgo, h, m) => {
  const d = new Date(now.getFullYear(), now.getMonth(), now.getDate() - daysAgo, h, m);
  return Timestamp.fromDate(d);
};
const birth = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 23, 9, 20);
await db.doc(`families/${FID}`).set({ members: ['mom', 'dad'], birthAt: Timestamp.fromDate(birth), createdAt: Timestamp.now() });

const batch = db.batch();
const ev = () => db.collection(`families/${FID}/events`).doc();
// Синтетический ритм: кормление каждые ~3 ч, объёмы 30–50 мл; сегодня — до текущего часа.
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
    const ml = 30 + ((day * 7 + i * 5) % 25);
    batch.set(ev(), {
      type: 'feeding',
      startAt: start,
      endAt: end.toMillis() > Date.now() ? null : end,
      ml,
      createdBy: i % 2 ? 'dad' : 'mom',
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
    if (t.toDate() <= now) batch.set(ev(), { type: 'diaper', startAt: t, kind, createdBy: 'mom', updatedAt: Timestamp.now() });
  }
  const med = at(day, 11, 5);
  if (med.toDate() <= now)
    batch.set(ev(), {
      type: 'medicine',
      startAt: med,
      name: 'Капли для животика',
      amount: 3,
      unit: 'капли',
      createdBy: 'dad',
      updatedAt: Timestamp.now()
    });
}
batch.set(db.collection(`families/${FID}/medicines`).doc(), {
  name: 'Капли для животика',
  usualAmount: 3,
  unit: 'капли',
  updatedAt: Timestamp.now()
});
batch.set(db.collection(`families/${FID}/medicines`).doc(), {
  name: 'Витамин (пример)',
  usualAmount: 1,
  unit: 'капли',
  updatedAt: Timestamp.now()
});
await batch.commit();
await db.doc(`reminders/${FID}`).set({ dueAt: Timestamp.fromMillis(Date.now() + 45 * 60_000), sentAt: null, setBy: 'mom' });
console.log('эмулятор заполнен: семья', FID, '— входы mom@example.test / dad@example.test');
process.exit(0);
