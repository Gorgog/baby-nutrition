// Регрессия по находкам ревью BN-v1 и регистрации BN-signup — браузер против эмуляторов (синтетика), без скринов.
// Нужны: npm run emulators, npm run dev (:5173). Сценарий сам пересеивает данные (scripts/seed-emulator.mjs).
// usage: node scripts/regress.mjs   → «ok N из N» или список упавших, код выхода 1.
process.env.FIRESTORE_EMULATOR_HOST ??= '127.0.0.1:8080';
process.env.FIREBASE_AUTH_EMULATOR_HOST ??= '127.0.0.1:9099';
import { execFileSync } from 'node:child_process';
import { chromium } from 'playwright-core';
import { initializeApp } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';
import { getFirestore, Timestamp } from 'firebase-admin/firestore';

const APP = process.env.APP_URL ?? 'http://localhost:5173';
const FID = 'demo-family';
initializeApp({ projectId: 'demo-baby-nutrition' });
const db = getFirestore();
const browser = await chromium.launch({ channel: 'chrome', headless: true });
const results = [];

const seed = () => execFileSync('node', ['scripts/seed-emulator.mjs'], { stdio: 'ignore' });
const running = async () =>
  (await db.collection(`families/${FID}/events`).where('type', '==', 'feeding').get()).docs.filter(
    (d) => d.get('endAt') === null
  );

async function page(email = 'mom@example.test', { welcomed = true } = {}) {
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, locale: 'ru-RU', timezoneId: 'Asia/Tbilisi' });
  if (welcomed) await ctx.addInitScript(() => localStorage.setItem('bn-welcomed', '1'));
  const p = await ctx.newPage();
  await p.goto(APP + '/login');
  await p.getByLabel('Почта').fill(email);
  await p.getByLabel('Пароль').fill('test-pass-1');
  await p.getByRole('button', { name: 'Войти' }).click();
  return p;
}

async function check(name, fn) {
  try {
    seed();
    await fn();
    results.push(`ok   ${name}`);
  } catch (e) {
    results.push(`FAIL ${name}: ${e.message.split('\n')[0]}`);
  }
}
const expect = (cond, msg) => {
  if (!cond) throw new Error(msg);
};

// H1: перезагрузка экрана кормления не плодит новые кормления и не теряет мл.
await check('H1 перезагрузка /feeding — одно кормление, мл на месте', async () => {
  const p = await page();
  await p.getByRole('heading', { name: 'Сегодня' }).waitFor();
  const before = (await running()).length;
  await p.getByRole('link', { name: /Начать кормление/ }).click();
  await p.getByRole('button', { name: '+10', exact: true }).click();
  await p.waitForTimeout(500);
  for (let i = 0; i < 2; i++) {
    await p.reload();
    await p.getByText('Кормление идёт').waitFor();
    await p.waitForTimeout(1500);
  }
  const after = (await running()).length;
  expect(after === before + 1, `идущих кормлений было ${before}, стало ${after}`);
  expect(
    await p
      .getByRole('button', { name: 'Ввести, сколько выпил' })
      .innerText()
      .then((t) => t.includes('10')),
    'на экране не 10 мл'
  );
  await p.context().close();
});

// H2: первый запуск на семье без даты рождения — «Начать» с первого нажатия.
await check('H2 первый запуск без birthAt — «Начать» с первого раза', async () => {
  await db.doc(`families/${FID}`).update({ birthAt: null });
  const p = await page('mom@example.test', { welcomed: false });
  await p.getByText('Настроим за минуту').waitFor();
  await p.getByLabel('Дата').fill('2026-11-07');
  await p.getByLabel('Время').fill('09:20');
  await p.getByRole('button', { name: 'Начать' }).click();
  await p.waitForTimeout(2500);
  expect(new URL(p.url()).pathname === '/', `остались на ${new URL(p.url()).pathname}`);
  await p.context().close();
});

// M1: два одновременных старта — после «Закончить» на одном телефоне идущего кормления не остаётся.
await check('M1 два старта одновременно — фантом не висит', async () => {
  const a = await page('mom@example.test');
  const b = await page('dad@example.test');
  await Promise.all([a, b].map((p) => p.getByRole('heading', { name: 'Сегодня' }).waitFor()));
  await Promise.all([a, b].map((p) => p.getByRole('link', { name: /Начать кормление/ }).click()));
  await Promise.all([a, b].map((p) => p.getByText('Кормление идёт').waitFor()));
  await a.waitForTimeout(1000);
  await a.getByRole('button', { name: '+20', exact: true }).click();
  await a.getByRole('button', { name: /Закончить кормление/ }).click();
  await a.getByText('Кормление записано').waitFor();
  await a.waitForTimeout(1500);
  const left = (await running()).length;
  expect(left === 0, `идущих кормлений осталось ${left}`);
  await a.context().close();
  await b.context().close();
});

// M1 (2-й круг): два старта одновременно, на одном «Отменить» — двойник второго телефона не остаётся фантомом.
await check('M1b два старта, «Отменить» — фантом не висит', async () => {
  const a = await page('mom@example.test');
  const b = await page('dad@example.test');
  await Promise.all([a, b].map((p) => p.getByRole('heading', { name: 'Сегодня' }).waitFor()));
  await Promise.all([a, b].map((p) => p.getByRole('link', { name: /Начать кормление/ }).click()));
  await Promise.all([a, b].map((p) => p.getByText('Кормление идёт').waitFor()));
  await a.waitForTimeout(1000);
  await a.getByRole('button', { name: /Отменить/ }).click();
  await a.waitForTimeout(1500);
  const left = (await running()).length;
  expect(left === 0, `идущих кормлений осталось ${left}`);
  await a.context().close();
  await b.context().close();
});

// M2: «Сохранить» у последнего кормления без изменений не переставляет напоминание.
await check('M2 «Сохранить» без изменений — напоминание то же', async () => {
  const p = await page();
  await p.getByRole('heading', { name: 'Сегодня' }).waitFor();
  const last = (await db.collection(`families/${FID}/events`).where('type', '==', 'feeding').get()).docs
    .filter((d) => d.get('endAt'))
    .sort((x, y) => y.get('endAt').toMillis() - x.get('endAt').toMillis())[0];
  const due = Timestamp.fromMillis(last.get('endAt').toMillis() + 120 * 60_000);
  await db.doc(`reminders/${FID}`).set({ dueAt: due, sentAt: null, setBy: 'dad' });
  await p.evaluate(() => localStorage.setItem('bn-reminder-choice', 'none'));
  await p.goto(`${APP}/feeding/${last.id}/done`);
  await p.getByText('Кормление записано').waitFor();
  await p.getByRole('button', { name: /Сохранить/ }).click();
  await p.waitForTimeout(1000);
  const r = await db.doc(`reminders/${FID}`).get();
  expect(
    r.exists && r.get('dueAt').toMillis() === due.toMillis(),
    `напоминание изменилось: ${r.exists ? r.get('dueAt').toDate().toISOString() : 'удалено'}`
  );
  await p.context().close();
});

// M3: старт нового кормления снимает старое напоминание.
await check('M3 начало кормления снимает напоминание', async () => {
  const p = await page();
  await p.getByRole('heading', { name: 'Сегодня' }).waitFor();
  expect((await db.doc(`reminders/${FID}`).get()).exists, 'нет напоминания в сиде');
  await p.getByRole('link', { name: /Начать кормление/ }).click();
  await p.getByText('Кормление идёт').waitFor();
  await p.waitForTimeout(1000);
  expect(!(await db.doc(`reminders/${FID}`).get()).exists, 'напоминание осталось');
  await p.context().close();
});

// Регистрация открыта (BN-signup): новый аккаунт сам получает семью из одного после подтверждения почты.
async function dropUser(email) {
  try {
    const u = await getAuth().getUserByEmail(email);
    await getAuth().deleteUser(u.uid);
    await db.doc(`families/${u.uid}`).delete();
  } catch {
    /* не было */
  }
}

await check('S1 регистрация → «Подтвердите почту» → подтвердил → первый запуск, своя семья', async () => {
  const email = 'new-parent@example.test';
  await dropUser(email);
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, locale: 'ru-RU' });
  const p = await ctx.newPage();
  await p.goto(APP + '/login');
  await p.getByRole('button', { name: 'Создать аккаунт' }).click();
  await p.getByLabel('Почта').fill(email);
  await p.getByLabel('Пароль').fill('test-pass-1');
  await p.getByRole('button', { name: 'Создать аккаунт' }).click();
  await p.getByRole('heading', { name: 'Подтвердите почту' }).waitFor();
  expect(await p.getByText(email).isVisible(), 'на экране нет почты');
  const u = await getAuth().getUserByEmail(email);
  expect(!(await db.doc(`families/${u.uid}`).get()).exists, 'семья создана до подтверждения');
  // Не подтвердил — не пускает.
  await p.getByRole('button', { name: 'Я подтвердил(а)' }).click();
  await p.getByText('ещё не подтверждена').waitFor();
  await p.goto(APP + '/');
  await p.getByRole('heading', { name: 'Подтвердите почту' }).waitFor();
  // Ссылка из письма открыта (эмулятор: ставим флаг администратором).
  await getAuth().updateUser(u.uid, { emailVerified: true });
  await p.getByRole('button', { name: 'Я подтвердил(а)' }).click();
  await p.waitForURL('**/welcome', { timeout: 10000 });
  const fam = await db.doc(`families/${u.uid}`).get();
  expect(fam.exists && JSON.stringify(fam.get('members')) === JSON.stringify([u.uid]), 'нет своей семьи из одного');
  await ctx.close();
  await dropUser(email);
});

await check('S2 вход неподтверждённым — только экран подтверждения; повторный вход подтверждённым — первый запуск', async () => {
  const email = 'unverified@example.test';
  await dropUser(email);
  await getAuth().createUser({ email, password: 'test-pass-1' });
  const p = await page(email);
  await p.getByRole('heading', { name: 'Подтвердите почту' }).waitFor();
  await p.getByRole('button', { name: /Выйти/ }).click();
  await p.waitForURL('**/login');
  const u = await getAuth().getUserByEmail(email);
  await getAuth().updateUser(u.uid, { emailVerified: true });
  await p.getByLabel('Почта').fill(email);
  await p.getByLabel('Пароль').fill('test-pass-1');
  await p.getByRole('button', { name: 'Войти' }).click();
  // Новый аккаунт без даты рождения — первый запуск (своя семья создана при входе).
  await p.waitForURL('**/welcome', { timeout: 10000 });
  expect((await db.doc(`families/${u.uid}`).get()).exists, 'нет своей семьи');
  await p.context().close();
  await dropUser(email);
});

await check('S4 подтвердил почту, приложение перезапустилось — пускает, а не «Не удалось загрузить» (ревью H1)', async () => {
  const email = 'reload-after-verify@example.test';
  await dropUser(email);
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, locale: 'ru-RU' });
  const p = await ctx.newPage();
  await p.goto(APP + '/login');
  await p.getByRole('button', { name: 'Создать аккаунт' }).click();
  await p.getByLabel('Почта').fill(email);
  await p.getByLabel('Пароль').fill('test-pass-1');
  await p.getByRole('button', { name: 'Создать аккаунт' }).click();
  await p.getByRole('heading', { name: 'Подтвердите почту' }).waitFor();
  const u = await getAuth().getUserByEmail(email);
  await getAuth().updateUser(u.uid, { emailVerified: true });
  // Человек открыл ссылку в Почте, PWA выгрузилась и стартует заново — кнопку «Я подтвердил(а)» не нажимал.
  await p.reload();
  await p.waitForURL('**/welcome', { timeout: 10000 });
  expect((await db.doc(`families/${u.uid}`).get()).exists, 'семья не создана');
  await ctx.close();
  await dropUser(email);
});

await check('S5 сервер не принял семью за 15 с — видимая ошибка, а не тихий вход с мёртвыми подписками (2-й круг, HIGH-1)', async () => {
  const email = 'slow-write@example.test';
  await dropUser(email);
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, locale: 'ru-RU' });
  const p = await ctx.newPage();
  await p.goto(APP + '/login');
  await p.getByRole('button', { name: 'Создать аккаунт' }).click();
  await p.getByLabel('Почта').fill(email);
  await p.getByLabel('Пароль').fill('test-pass-1');
  await p.getByRole('button', { name: 'Создать аккаунт' }).click();
  await p.getByRole('heading', { name: 'Подтвердите почту' }).waitFor();
  const u = await getAuth().getUserByEmail(email);
  await getAuth().updateUser(u.uid, { emailVerified: true });
  await ctx.route(/Firestore\/Write\//, (r) => r.abort());
  await p.getByRole('button', { name: 'Я подтвердил(а)' }).click();
  await p.getByText('Не удалось загрузить данные').waitFor({ timeout: 25000 });
  expect(!/\/welcome$|\/$/.test(new URL(p.url()).pathname), 'пустили внутрь без семьи на сервере');
  await ctx.close();
  await dropUser(email);
});

await check('S3 занятая почта и «Забыли пароль?» — понятные ответы', async () => {
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, locale: 'ru-RU' });
  const p = await ctx.newPage();
  await p.goto(APP + '/login');
  await p.getByRole('button', { name: 'Создать аккаунт' }).click();
  await p.getByLabel('Почта').fill('mom@example.test');
  await p.getByLabel('Пароль').fill('test-pass-1');
  await p.getByRole('button', { name: 'Создать аккаунт' }).click();
  await p.getByText('уже зарегистрирована').waitFor();
  await p.getByRole('button', { name: /войти/ }).click();
  await p.getByRole('button', { name: 'Забыли пароль?' }).click();
  await p.getByLabel('Почта').fill('nobody@example.test');
  await p.getByRole('button', { name: 'Прислать письмо' }).click();
  await p.getByText('Если такой аккаунт есть').waitFor();
  await ctx.close();
});

await browser.close();
seed();
console.log(results.join('\n'));
const failed = results.filter((r) => r.startsWith('FAIL')).length;
console.log(failed ? `упало ${failed} из ${results.length}` : `ok ${results.length} из ${results.length}`);
process.exit(failed ? 1 : 0);
