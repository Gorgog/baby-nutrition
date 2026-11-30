// ПРОД: создать семью из двух уже заведённых в консоли аккаунтов (Authentication → Add user).
// Запуск (нужен доступ администратора к проекту: gcloud auth application-default login):
//   node scripts/setup-family.mjs <project-id> <почта-1> <почта-2>
// Пишет families/<id> с members = [uid1, uid2]. Существующую семью с этими участниками не дублирует.
const [projectId, ...emails] = process.argv.slice(2);
if (!projectId || emails.length !== 2) {
  console.error('usage: node scripts/setup-family.mjs <project-id> <почта-1> <почта-2>');
  process.exit(2);
}
if (process.env.FIRESTORE_EMULATOR_HOST) {
  console.error('Сброшен FIRESTORE_EMULATOR_HOST? Этот скрипт — для прод-проекта.');
  process.exit(2);
}

const { initializeApp } = await import('firebase-admin/app');
const { getAuth } = await import('firebase-admin/auth');
const { getFirestore, Timestamp } = await import('firebase-admin/firestore');

initializeApp({ projectId });
const uids = [];
for (const email of emails) uids.push((await getAuth().getUserByEmail(email)).uid);

const db = getFirestore();
const existing = await db.collection('families').where('members', 'array-contains', uids[0]).limit(1).get();
if (!existing.empty) {
  console.log('Семья уже есть:', existing.docs[0].id);
  process.exit(0);
}
const ref = db.collection('families').doc();
await ref.set({ members: uids, birthAt: null, createdAt: Timestamp.now() });
console.log('Создана семья', ref.id, '— дату рождения спросит экран первого запуска.');
process.exit(0);
