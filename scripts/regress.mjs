// Регрессия по находкам ревью BN-v1, регистрации BN-signup, аккаунта без семьи BN-account, груди/бутылочки BN-feeding и правок BN-edits — браузер против эмуляторов (синтетика), без скринов.
// Нужны: npm run emulators, npm run dev (:5173). Сценарий сам пересеивает данные (scripts/seed-emulator.mjs).
// usage: node scripts/regress.mjs   → «ok N из N» или список упавших, код выхода 1.
// Свои данные в общих эмуляторах: GCLOUD_PROJECT=<demo-id> APP_URL=<Vite с VITE_EMULATOR_PROJECT=<demo-id>>.
process.env.FIRESTORE_EMULATOR_HOST ??= '127.0.0.1:8080';
process.env.FIREBASE_AUTH_EMULATOR_HOST ??= '127.0.0.1:9099';
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { chromium } from 'playwright-core';
import { initializeApp } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';
import { FieldValue, getFirestore, Timestamp } from 'firebase-admin/firestore';

const APP = process.env.APP_URL ?? 'http://localhost:5173';
const MOM = 'mom';
initializeApp({ projectId: process.env.GCLOUD_PROJECT ?? 'demo-baby-nutrition' });
const db = getFirestore();
const browser = await chromium.launch({ channel: 'chrome', headless: true });
const results = [];

const seed = () => execFileSync('node', ['scripts/seed-emulator.mjs'], { stdio: ['ignore', 'ignore', 'pipe'] });
const running = async () =>
  (await db.collection(`users/${MOM}/events`).where('type', '==', 'feeding').get()).docs.filter(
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

// ONLY=M1,F2 — прогнать только эти случаи (по коду в начале названия).
const ONLY = process.env.ONLY ? process.env.ONLY.split(',') : null;
async function check(name, fn) {
  if (ONLY && !ONLY.includes(name.split(' ')[0])) return;
  try {
    seed();
    await fn();
    results.push(`ok   ${name}`);
  } catch (e) {
    const why = e.stderr ? String(e.stderr).split('\n').find((l) => /Error|error:/.test(l)) : '';
    results.push(`FAIL ${name}: ${e.message.split('\n')[0]}${why ? ' — ' + why.trim() : ''}`);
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
  await p.getByRole('radio', { name: 'Бутылочка' }).click();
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

// H2: первый запуск на аккаунте без даты рождения — «Начать» с первого нажатия.
await check('H2 первый запуск без birthAt — «Начать» с первого раза', async () => {
  await db.doc(`users/${MOM}`).update({ birthAt: FieldValue.delete() });
  const p = await page('mom@example.test', { welcomed: false });
  await p.getByText('Настроим за минуту').waitFor();
  await p.getByLabel('Дата').fill('2026-11-07');
  await p.getByLabel('Время').fill('09:20');
  await p.getByRole('button', { name: 'Начать' }).click();
  await p.waitForTimeout(2500);
  expect(new URL(p.url()).pathname === '/', `остались на ${new URL(p.url()).pathname}`);
  await p.context().close();
});

// M1: два телефона одного аккаунта стартуют одновременно — после «Закончить» на одном идущего кормления не остаётся.
await check('M1 два старта одновременно — фантом не висит', async () => {
  const a = await page('mom@example.test');
  const b = await page('mom@example.test');
  await Promise.all([a, b].map((p) => p.getByRole('heading', { name: 'Сегодня' }).waitFor()));
  await Promise.all([a, b].map((p) => p.getByRole('link', { name: /Начать кормление/ }).click()));
  await Promise.all([a, b].map((p) => p.getByText('Кормление идёт').waitFor()));
  await a.waitForTimeout(1000);
  await a.getByRole('radio', { name: 'Бутылочка' }).click();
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
  const b = await page('mom@example.test');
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

// R2 (BN-edits, было M2): просмотр записанного кормления — блока напоминания нет, «Готово» напоминание не трогает.
await check('R2 просмотр записанного кормления — без «Когда напомнить», «Готово» не трогает напоминание', async () => {
  const p = await page();
  await p.getByRole('heading', { name: 'Сегодня' }).waitFor();
  const last = (await db.collection(`users/${MOM}/events`).where('type', '==', 'feeding').get()).docs
    .filter((d) => d.get('endAt'))
    .sort((x, y) => y.get('endAt').toMillis() - x.get('endAt').toMillis())[0];
  const due = Timestamp.fromMillis(last.get('endAt').toMillis() + 120 * 60_000);
  await db.doc(`reminders/${MOM}`).set({ dueAt: due, sentAt: null });
  await p.goto(`${APP}/feeding/${last.id}/done`);
  await p.getByText('Кормление записано').waitFor();
  await p.waitForTimeout(500);
  expect(!(await p.getByText('Когда напомнить покормить?').isVisible()), 'блок напоминания виден при просмотре');
  await p.getByRole('button', { name: 'Готово' }).click();
  await p.getByRole('heading', { name: 'Сегодня' }).waitFor();
  await p.waitForTimeout(800);
  const r = await db.doc(`reminders/${MOM}`).get();
  expect(
    r.exists && r.get('dueAt').toMillis() === due.toMillis(),
    `напоминание изменилось: ${r.exists ? r.get('dueAt').toDate().toISOString() : 'удалено'}`
  );
  await p.context().close();
});

// R1 (BN-edits): «+30 мин» и «+1 ч» на главной сдвигают напоминание от его срока.
await check('R1 «+30 мин» и «+1 ч» на главной сдвигают напоминание', async () => {
  const due = Timestamp.fromMillis(Date.now() + 60 * 60_000);
  await db.doc(`reminders/${MOM}`).set({ dueAt: due, sentAt: null });
  const p = await page();
  await p.getByRole('heading', { name: 'Сегодня' }).waitFor();
  await p.getByRole('button', { name: '+30 мин' }).click();
  const want = async (ms) => {
    let r = await db.doc(`reminders/${MOM}`).get();
    for (let i = 0; i < 20 && r.get('dueAt').toMillis() !== ms; i++) {
      await p.waitForTimeout(300);
      r = await db.doc(`reminders/${MOM}`).get();
    }
    expect(r.get('dueAt').toMillis() === ms, `срок ${r.get('dueAt').toDate().toISOString()}, ждали ${new Date(ms).toISOString()}`);
  };
  await want(due.toMillis() + 30 * 60_000);
  await p.getByRole('button', { name: '+1 ч' }).click();
  await want(due.toMillis() + 90 * 60_000);
  await p.context().close();
});

// M3: старт нового кормления снимает старое напоминание.
await check('M3 начало кормления снимает напоминание', async () => {
  const p = await page();
  await p.getByRole('heading', { name: 'Сегодня' }).waitFor();
  expect((await db.doc(`reminders/${MOM}`).get()).exists, 'нет напоминания в сиде');
  await p.getByRole('link', { name: /Начать кормление/ }).click();
  await p.getByText('Кормление идёт').waitFor();
  await p.waitForTimeout(1000);
  expect(!(await db.doc(`reminders/${MOM}`).get()).exists, 'напоминание осталось');
  await p.context().close();
});

// Регистрация открыта (BN-signup), семьи нет (BN-account): новый аккаунт сразу пользуется приложением,
// профиль users/{uid} появляется с первой датой рождения.
async function dropUser(email) {
  try {
    const u = await getAuth().getUserByEmail(email);
    await getAuth().deleteUser(u.uid);
    await db.doc(`users/${u.uid}`).delete();
  } catch {
    /* не было */
  }
}

async function register(ctx, email) {
  const p = await ctx.newPage();
  await p.goto(APP + '/login');
  await p.getByRole('button', { name: 'Создать аккаунт' }).click();
  await p.getByLabel('Почта').fill(email);
  await p.getByLabel('Пароль').fill('test-pass-1');
  await p.getByRole('button', { name: 'Создать аккаунт' }).click();
  await p.getByRole('heading', { name: 'Подтвердите почту' }).waitFor();
  return p;
}

await check('S1 регистрация → «Подтвердите почту» → подтвердил → первый запуск → свои записи', async () => {
  const email = 'new-parent@example.test';
  await dropUser(email);
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, locale: 'ru-RU' });
  const p = await register(ctx, email);
  expect(await p.getByText(email).isVisible(), 'на экране нет почты');
  const u = await getAuth().getUserByEmail(email);
  // Не подтвердил — не пускает.
  await p.getByRole('button', { name: 'Я подтвердил(а)' }).click();
  await p.getByText('пока не подтверждена').waitFor();
  await p.goto(APP + '/');
  await p.getByRole('heading', { name: 'Подтвердите почту' }).waitFor();
  // Ссылка из письма открыта (эмулятор: ставим флаг администратором).
  await getAuth().updateUser(u.uid, { emailVerified: true });
  await p.getByRole('button', { name: 'Я подтвердил(а)' }).click();
  await p.waitForURL('**/welcome', { timeout: 10000 });
  await p.getByLabel('Дата').fill('2026-11-07');
  await p.getByLabel('Время').fill('09:20');
  await p.getByRole('button', { name: 'Начать' }).click();
  await p.getByRole('heading', { name: 'Сегодня' }).waitFor();
  await p.getByRole('link', { name: /Подгузник/ }).click();
  await p.getByRole('button', { name: /Пописал/ }).click();
  await p.waitForTimeout(1500);
  const prof = await db.doc(`users/${u.uid}`).get();
  expect(prof.exists && prof.get('birthAt'), 'нет профиля с датой рождения');
  expect((await db.collection(`users/${u.uid}/events`).get()).size === 1, 'запись подгузника не легла в свой аккаунт');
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
  // Новый аккаунт без даты рождения — первый запуск; ничего заранее не создаётся.
  await p.waitForURL('**/welcome', { timeout: 10000 });
  expect(!(await db.doc(`users/${u.uid}`).get()).exists, 'профиль создан без даты рождения');
  await p.context().close();
  await dropUser(email);
});

await check('S4 подтвердил почту, приложение перезапустилось — пускает, а не «Не получилось загрузить» (ревью H1)', async () => {
  const email = 'reload-after-verify@example.test';
  await dropUser(email);
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, locale: 'ru-RU' });
  const p = await register(ctx, email);
  const u = await getAuth().getUserByEmail(email);
  await getAuth().updateUser(u.uid, { emailVerified: true });
  // Человек открыл ссылку в Почте, PWA выгрузилась и стартует заново — кнопку «Я подтвердил(а)» не нажимал.
  await p.reload();
  await p.waitForURL('**/welcome', { timeout: 10000 });
  // Запись ляжет на сервер, только если токен обновлён (email_verified: true) — иначе правила отклонят.
  await p.getByLabel('Дата').fill('2026-11-07');
  await p.getByLabel('Время').fill('09:20');
  await p.getByRole('button', { name: 'Начать' }).click();
  await p.getByRole('heading', { name: 'Сегодня' }).waitFor();
  let prof;
  for (let i = 0; i < 20 && !prof?.exists; i++) {
    await p.waitForTimeout(250);
    prof = await db.doc(`users/${u.uid}`).get();
  }
  expect(prof.exists && prof.get('birthAt'), 'дата рождения не легла на сервер — токен не обновлён');
  await ctx.close();
  await dropUser(email);
});

await check('S5 два аккаунта не видят записей друг друга (BN-account)', async () => {
  await db.collection(`users/${MOM}/events`).add({
    type: 'medicine',
    startAt: Timestamp.now(),
    name: 'Метка только у mom',
    amount: 1,
    unit: 'мл',
    updatedAt: Timestamp.now()
  });
  const mom = await page('mom@example.test');
  await mom.getByText('Метка только у mom').first().waitFor();
  const dad = await page('dad@example.test');
  await dad.getByRole('heading', { name: 'Сегодня' }).waitFor();
  await dad.waitForTimeout(1500);
  expect((await dad.getByText('Метка только у mom').count()) === 0, 'dad видит запись mom');
  await mom.context().close();
  await dad.context().close();
});

// Правила отклонили подписки (токен, невыкатанные правила, сбой) — видимая ошибка и «Повторить», а не тихий
// «Первый запуск» с отключёнными подписками (ревью BN-account MEDIUM-1).
async function putRules(content) {
  const host = process.env.FIRESTORE_EMULATOR_HOST;
  const project = process.env.GCLOUD_PROJECT ?? 'demo-baby-nutrition';
  const r = await fetch(`http://${host}/emulator/v1/projects/${project}:securityRules`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ rules: { files: [{ name: 'firestore.rules', content }] } })
  });
  if (!r.ok) throw new Error(`правила не загрузились: ${r.status}`);
}
const RULES = readFileSync('firestore.rules', 'utf8');

await check('S6 подписки отклонены — «Не получилось загрузить» и «Повторить», а не первый запуск', async () => {
  await putRules("rules_version = '2';\nservice cloud.firestore { match /databases/{d}/documents { match /{p=**} { allow read, write: if false; } } }");
  try {
    const p = await page('mom@example.test', { welcomed: false });
    await p.getByText('Не получилось загрузить записи').waitFor({ timeout: 15000 });
    await p.waitForTimeout(2000);
    expect(await p.getByText('Не получилось загрузить записи').isVisible(), 'ошибка загрузки пропала');
    expect(!(await p.getByText('Настроим за минуту').isVisible()), 'при ошибке загрузки показан первый запуск');
    await putRules(RULES);
    await p.getByRole('button', { name: 'Повторить' }).click();
    await p.getByText('Настроим за минуту').waitFor({ timeout: 15000 });
    await p.context().close();
  } finally {
    await putRules(RULES);
  }
});

await check('S3 занятая почта и «Забыли пароль?» — понятные ответы', async () => {
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, locale: 'ru-RU' });
  const p = await ctx.newPage();
  await p.goto(APP + '/login');
  // Неверный пароль и несуществующая почта — один ответ: чья почта зарегистрирована, не раскрываем (BN-texts).
  for (const [mail, pw] of [['mom@example.test', 'wrong-pass-1'], ['nobody@example.test', 'test-pass-1']]) {
    await p.getByLabel('Почта').fill(mail);
    await p.getByLabel('Пароль').fill(pw);
    await p.getByRole('button', { name: 'Войти' }).click();
    await p.getByText('Неверная почта или пароль.').waitFor();
  }
  await p.getByRole('button', { name: 'Создать аккаунт' }).click();
  await p.getByLabel('Почта').fill('mom@example.test');
  await p.getByLabel('Пароль').fill('test-pass-1');
  await p.getByRole('button', { name: 'Создать аккаунт' }).click();
  await p.getByRole('alert').filter({ hasText: 'С этой почтой уже есть аккаунт' }).waitFor({ timeout: 15000 });
  await p.getByRole('button', { name: /войти/ }).click();
  await p.getByRole('button', { name: 'Забыли пароль?' }).click();
  await p.getByLabel('Почта').fill('nobody@example.test');
  await p.getByRole('button', { name: 'Прислать письмо' }).click();
  await p.getByText('Если с этой почтой есть аккаунт').waitFor();
  await ctx.close();
});

await check('W1 выгрузка с «Недели» без интернета — понятный текст, а не тишина (ревью BN-texts M3)', async () => {
  const p = await page();
  await p.getByRole('heading', { name: 'Сегодня' }).waitFor();
  await p.getByRole('link', { name: 'Неделя' }).click();
  await p.getByRole('button', { name: /Выгрузить/ }).waitFor();
  await p.context().setOffline(true);
  await p.getByRole('button', { name: /Выгрузить/ }).click();
  await p.getByText('Для выгрузки нужен интернет').waitFor({ timeout: 15000 });
  await p.context().close();
});

// ── BN-feeding / BN-edits: грудь (левая и правая) и бутылочка (молоко и смесь) в одной записи ─────────────
const runningDoc = async () => (await running())[0];
const breastClock = async (p) => p.locator('.big-num .num').innerText();
const toSec = (t) => t.split(':').reduce((a, x) => a * 60 + Number(x), 0);
const waitDoc = async (p, ref, ok) => {
  let d = await ref.get();
  for (let i = 0; i < 20 && !ok(d); i++) {
    await p.waitForTimeout(300);
    d = await ref.get();
  }
  return d;
};
const ownEvent = async (data) => {
  const ref = db.collection(`users/${MOM}/events`).doc();
  await ref.set({ startAt: Timestamp.fromMillis(Date.now() - 5 * 60_000), ...data, updatedAt: Timestamp.now() });
  return ref;
};

await check('F1 таймер груди: вкладка «Бутылочка» ставит паузу, назад — время не обнулилось, «Продолжить» считает дальше', async () => {
  const p = await page();
  await p.getByRole('heading', { name: 'Сегодня' }).waitFor();
  await p.getByRole('link', { name: /Начать кормление/ }).click();
  await p.getByRole('radio', { name: 'Грудь' }).click();
  await p.getByRole('radio', { name: /Левая/ }).click();
  await p.getByRole('button', { name: 'Засечь время' }).click();
  await p.waitForTimeout(3200);
  await p.getByRole('radio', { name: 'Бутылочка' }).click();
  await p.waitForTimeout(2500);
  const d = await runningDoc();
  expect(d.get('breastSince') === null, 'таймер в базе не на паузе');
  expect(d.get('leftSec') >= 3 && d.get('leftSec') <= 5, `накоплено ${d.get('leftSec')} с, ждали 3–5`);
  await p.getByRole('radio', { name: 'Грудь' }).click();
  const paused = toSec(await breastClock(p));
  expect(paused === d.get('leftSec'), `на экране ${paused} с, в базе ${d.get('leftSec')} с — пауза шла дальше`);
  await p.getByRole('button', { name: 'Продолжить' }).click();
  // Часы экрана тикают раз в секунду — запас в секунду сверх ожидаемых двух.
  await p.waitForTimeout(3200);
  const resumed = toSec(await breastClock(p));
  expect(resumed >= paused + 2, `после «Продолжить» ${resumed} с — счёт не пошёл от ${paused}`);
  await p.context().close();
});

await check('F2 молоко и смесь — свои мл: переключение не сбрасывает, одна запись (BN-edits)', async () => {
  const p = await page();
  await p.getByRole('heading', { name: 'Сегодня' }).waitFor();
  const before = (await running()).length;
  await p.getByRole('link', { name: /Начать кормление/ }).click();
  await p.getByRole('radio', { name: 'Бутылочка' }).click();
  await p.getByRole('radio', { name: /Молоко/ }).click();
  await p.getByRole('button', { name: '+20', exact: true }).click();
  await p.getByRole('radio', { name: /Смесь/ }).click();
  await p.getByRole('button', { name: 'Ввести, сколько выпил' }).getByText('0 мл').waitFor({ timeout: 5000 });
  await p.getByRole('button', { name: '+10', exact: true }).click();
  await p.getByRole('button', { name: '+5', exact: true }).click();
  await p.getByRole('radio', { name: 'Грудь' }).click();
  await p.getByRole('radio', { name: 'Бутылочка' }).click();
  await p.getByRole('radio', { name: /Молоко/ }).click();
  await p.getByRole('button', { name: 'Ввести, сколько выпил' }).getByText('20 мл').waitFor({ timeout: 5000 });
  await p.getByRole('radio', { name: /Смесь/ }).click();
  await p.getByRole('button', { name: 'Ввести, сколько выпил' }).getByText('15 мл').waitFor({ timeout: 5000 });
  await p.waitForTimeout(1500);
  const list = await running();
  expect(list.length === before + 1, `идущих записей ${list.length}, ждали ${before + 1}`);
  const d = list.find((x) => x.get('milkMl') === 20);
  expect(d && d.get('formulaMl') === 15, 'в базе нет записи молоко 20 + смесь 15');
  await p.context().close();
});

await check('F3 второй телефон видит идущий таймер груди', async () => {
  const a = await page();
  await a.getByRole('heading', { name: 'Сегодня' }).waitFor();
  await a.getByRole('link', { name: /Начать кормление/ }).click();
  await a.getByRole('radio', { name: 'Грудь' }).click();
  await a.getByRole('radio', { name: /Правая/ }).click();
  await a.getByRole('button', { name: 'Засечь время' }).click();
  await a.waitForTimeout(3000);
  const b = await page();
  await b.getByRole('heading', { name: 'Сегодня' }).waitFor();
  await b.getByRole('link', { name: /Вернуться к кормлению/ }).click();
  await b.getByRole('button', { name: 'Стоп' }).waitFor();
  expect((await b.getByRole('radio', { name: /Правая/ }).getAttribute('aria-checked')) === 'true', 'второй телефон не на правой');
  const t = toSec(await breastClock(b));
  expect(t >= 2, `второй телефон показывает ${t} с`);
  await a.context().close();
  await b.context().close();
});

await check('F4 «Закончить» при идущем таймере — минуты в итоге и в плитке «мин у груди»', async () => {
  // Своё кормление: 2 мин 30 с у левой накоплено + идёт ещё минуту — итог 3 мин.
  const ref = await ownEvent({
    type: 'feeding',
    endAt: null,
    milkMl: 0,
    formulaMl: 0,
    leftSec: 150,
    rightSec: 0,
    breastSide: 'left',
    breastSince: Timestamp.fromMillis(Date.now() - 61_000)
  });
  const p = await page();
  await p.getByRole('heading', { name: 'Сегодня' }).waitFor();
  const tile = async () => Number(await p.locator('.stat', { hasText: 'мин у груди' }).locator('.v').innerText());
  const minBefore = await tile();
  await p.getByRole('link', { name: /Вернуться к кормлению/ }).click();
  await p.getByRole('button', { name: /Закончить кормление/ }).click();
  await p.getByText('Кормление записано').waitFor();
  await p.getByRole('button', { name: 'Изменить: Левая грудь' }).getByText('3 мин').waitFor();
  const d = await waitDoc(p, ref, (x) => x.get('endAt') !== null);
  expect(d.get('breastSince') === null && d.get('endAt') !== null, 'таймер не остановлен или нет конца');
  expect(d.get('leftSec') >= 210 && d.get('leftSec') <= 215, `в базе ${d.get('leftSec')} с`);
  await p.getByRole('button', { name: /Сохранить/ }).click();
  await p.getByRole('heading', { name: 'Сегодня' }).waitFor();
  const minAfter = await tile();
  // До «Закончить» плитка уже считала идущий таймер (≈3 мин), после — то же самое, но из накопленного.
  expect(minAfter >= minBefore && minAfter - minBefore <= 1, `плитка была ${minBefore}, стала ${minAfter}`);
  await p.context().close();
});

await check('F5 итог: все строки всегда — забытую грудь и мл можно внести, ноль строку не прячет (ревью H1)', async () => {
  const p = await page();
  await p.getByRole('heading', { name: 'Сегодня' }).waitFor();
  await p.getByRole('link', { name: /Начать кормление/ }).click();
  await p.getByRole('radio', { name: 'Бутылочка' }).click();
  await p.getByRole('button', { name: /Закончить кормление/ }).click();
  await p.getByText('Кормление записано').waitFor();
  await p.getByRole('button', { name: 'Изменить: Правая грудь' }).click();
  await p.getByLabel('Правая грудь, мин').fill('12');
  await p.getByRole('button', { name: 'OK' }).click();
  await p.getByRole('button', { name: 'Изменить: Смесь' }).click();
  await p.getByLabel('Смесь, мл').fill('30');
  await p.getByRole('button', { name: 'OK' }).click();
  await p.getByRole('button', { name: 'Изменить: Правая грудь' }).getByText('12 мин').waitFor();
  await p.getByRole('button', { name: 'Изменить: Смесь' }).getByText('30 мл').waitFor();
  await p.getByRole('button', { name: 'Изменить: Левая грудь' }).getByText('0 мин').waitFor();
  await p.getByRole('button', { name: 'Изменить: Молоко' }).getByText('0 мл').waitFor();
  await p.context().close();
});

await check('F6 набранные, но не подтверждённые мл не теряются при смене вкладки (ревью M2)', async () => {
  const p = await page();
  await p.getByRole('heading', { name: 'Сегодня' }).waitFor();
  await p.getByRole('link', { name: /Начать кормление/ }).click();
  await p.getByRole('radio', { name: 'Бутылочка' }).click();
  await p.getByRole('button', { name: 'Ввести, сколько выпил' }).click();
  await p.getByLabel('Сколько выпил, мл').fill('60');
  await p.getByRole('radio', { name: 'Грудь' }).click();
  await p.getByRole('radio', { name: 'Бутылочка' }).click();
  await p.getByRole('button', { name: 'Ввести, сколько выпил' }).getByText('60 мл').waitFor({ timeout: 5000 });
  await p.context().close();
});

await check('F7 случайно засекли грудь — меньше минуты исправляется на 0; «Сохранить» не теряет набранное (проверка правок N3)', async () => {
  const p = await page();
  await p.getByRole('heading', { name: 'Сегодня' }).waitFor();
  await p.getByRole('link', { name: /Начать кормление/ }).click();
  await p.getByRole('radio', { name: 'Грудь' }).click();
  await p.getByRole('radio', { name: /Левая/ }).click();
  await p.getByRole('button', { name: 'Засечь время' }).click();
  await p.waitForTimeout(3000);
  await p.getByRole('button', { name: /Закончить кормление/ }).click();
  await p.getByText('Кормление записано').waitFor();
  const url = p.url();
  await p.getByRole('button', { name: 'Изменить: Левая грудь' }).click();
  await p.getByLabel('Левая грудь, мин').fill('0');
  await p.getByRole('button', { name: 'OK' }).click();
  await p.getByRole('button', { name: 'Изменить: Левая грудь' }).getByText('0 мин').waitFor({ timeout: 5000 });
  await p.getByRole('button', { name: 'Изменить: Молоко' }).click();
  await p.getByLabel('Молоко, мл').fill('40');
  await p.getByRole('button', { name: /Сохранить/ }).click();
  await p.getByRole('heading', { name: 'Сегодня' }).waitFor();
  // Проверяем базу, а не перезагрузку страницы: та обрывает запись, ещё не ушедшую на сервер.
  const ref = db.doc(`users/${MOM}/events/${new URL(url).pathname.split('/')[2]}`);
  const d = await waitDoc(p, ref, (x) => x.get('milkMl') === 40);
  expect(d.get('milkMl') === 40, `в базе ${d.get('milkMl')} мл молока, ждали 40`);
  expect(d.get('leftSec') === 0, `у левой в базе ${d.get('leftSec')} с, ждали 0`);
  await p.context().close();
});

await check('F8 смена груди на ходу: таймер переходит на правую, левая в накопленном (BN-edits)', async () => {
  const p = await page();
  await p.getByRole('heading', { name: 'Сегодня' }).waitFor();
  await p.getByRole('link', { name: /Начать кормление/ }).click();
  await p.getByRole('radio', { name: 'Грудь' }).click();
  await p.getByRole('radio', { name: /Левая/ }).click();
  await p.getByRole('button', { name: 'Засечь время' }).click();
  await p.waitForTimeout(2500);
  await p.getByRole('radio', { name: /Правая/ }).click();
  await p.getByRole('button', { name: 'Стоп' }).waitFor();
  await p.waitForTimeout(1500);
  const d = await runningDoc();
  expect(d.get('breastSide') === 'right' && d.get('breastSince') !== null, 'таймер не перешёл на правую');
  expect(d.get('leftSec') >= 2 && d.get('leftSec') <= 4, `левая накопила ${d.get('leftSec')} с, ждали 2–4`);
  await p.context().close();
});

await check('F9 старая запись: строка «Грудь», правка переписывает её в новый формат (BN-edits)', async () => {
  const ref = await ownEvent({
    type: 'feeding',
    endAt: Timestamp.fromMillis(Date.now() - 60_000),
    ml: 30,
    bottleKind: 'formula',
    breastSec: 600,
    breastSince: null
  });
  const p = await page();
  await p.getByRole('heading', { name: 'Сегодня' }).waitFor();
  await p.goto(`${APP}/feeding/${ref.id}/done`);
  await p.getByRole('button', { name: 'Изменить: Грудь' }).getByText('10 мин').waitFor();
  await p.getByRole('button', { name: 'Изменить: Смесь' }).getByText('30 мл').waitFor();
  expect(!(await p.getByRole('button', { name: 'Изменить: Левая грудь' }).count()), 'у старой записи есть «Левая»');
  await p.getByRole('button', { name: 'Изменить: Молоко' }).click();
  await p.getByLabel('Молоко, мл').fill('50');
  await p.getByRole('button', { name: 'OK' }).click();
  const d = await waitDoc(p, ref, (x) => x.get('milkMl') === 50);
  expect(d.get('milkMl') === 50 && d.get('formulaMl') === 30 && d.get('otherSec') === 600, 'запись не переписана');
  expect(d.get('ml') === undefined && d.get('breastSec') === undefined, 'старые поля остались');
  await p.context().close();
});

await check('F10 старая идущая запись: мл набраны без «OK», сразу «Закончить» — мл в базе (ревью BN-edits M2)', async () => {
  const ref = await ownEvent({
    type: 'feeding',
    endAt: null,
    ml: 0,
    bottleKind: 'milk',
    breastSec: 120,
    breastSince: Timestamp.fromMillis(Date.now() - 30_000)
  });
  const p = await page();
  await p.getByRole('heading', { name: 'Сегодня' }).waitFor();
  await p.getByRole('link', { name: /Вернуться к кормлению/ }).click();
  await p.getByRole('radio', { name: 'Бутылочка' }).click();
  await p.getByRole('radio', { name: /Молоко/ }).click();
  await p.getByRole('button', { name: 'Ввести, сколько выпил' }).click();
  await p.getByLabel('Сколько выпил, мл').fill('50');
  await p.getByRole('button', { name: /Закончить кормление/ }).click();
  await p.getByText('Кормление записано').waitFor();
  const d = await waitDoc(p, ref, (x) => x.get('endAt') !== null && x.get('milkMl') === 50);
  expect(d.get('milkMl') === 50, `молока в базе ${d.get('milkMl')}, ждали 50`);
  expect(d.get('otherSec') >= 150, `грудь без стороны ${d.get('otherSec')} с, ждали ≥ 150`);
  expect(d.get('endAt') !== null, 'нет конца');
  await p.context().close();
});

// ── BN-edits: ввод чисел, удаление и правка записей ──────────────────
await check('N1 «Лекарство»: стёртое число не возвращается, новое набирается', async () => {
  const p = await page();
  await p.getByRole('heading', { name: 'Сегодня' }).waitFor();
  await p.getByRole('link', { name: 'Лекарство' }).click();
  const dose = p.getByLabel('Количество');
  await dose.fill('');
  await p.waitForTimeout(2200);
  expect((await dose.inputValue()) === '', `стёртое вернулось: «${await dose.inputValue()}»`);
  expect(await p.getByRole('button', { name: /Записать/ }).isDisabled(), 'пустое количество, а «Записать» доступна');
  await dose.pressSequentially('7');
  await p.waitForTimeout(2200);
  expect((await dose.inputValue()) === '7', `набрали 7, в поле «${await dose.inputValue()}»`);
  await p.context().close();
});

await check('D1 подгузник с главной: открыть, поменять вид, удалить', async () => {
  const ref = await ownEvent({ type: 'diaper', kind: 'pee' });
  const p = await page();
  await p.getByRole('heading', { name: 'Сегодня' }).waitFor();
  const hhmm = new Date(Date.now() - 5 * 60_000).toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Tbilisi' });
  await p.getByRole('link', { name: new RegExp(`${hhmm}.*Подгузник`) }).first().click();
  await p.getByRole('button', { name: /Покакал/ }).first().waitFor();
  await p.getByRole('button', { name: /И то и другое/ }).click();
  let d = await waitDoc(p, ref, (x) => x.get('kind') === 'both');
  expect(d.get('kind') === 'both', `вид в базе ${d.get('kind')}`);
  await p.goto(`${APP}/diaper/${ref.id}`);
  p.once('dialog', (dlg) => dlg.accept());
  await p.getByRole('button', { name: 'Удалить запись' }).click();
  await p.getByRole('heading', { name: 'Сегодня' }).waitFor();
  d = await waitDoc(p, ref, (x) => !x.exists);
  expect(!d.exists, 'запись подгузника не удалена');
  await p.context().close();
});

await check('D2 лекарство с главной: поправить дозу, удалить', async () => {
  const ref = await ownEvent({ type: 'medicine', name: 'Капли для животика', amount: 3, unit: 'капли' });
  const p = await page();
  await p.getByRole('heading', { name: 'Сегодня' }).waitFor();
  await p.goto(`${APP}/medicine/${ref.id}`);
  const dose = p.getByLabel('Количество');
  await dose.fill('5');
  await p.getByRole('button', { name: /Сохранить/ }).click();
  await p.getByRole('heading', { name: 'Сегодня' }).waitFor();
  let d = await waitDoc(p, ref, (x) => x.get('amount') === 5);
  expect(d.get('amount') === 5, `доза в базе ${d.get('amount')}`);
  await p.getByRole('link', { name: /Капли для животика/ }).first().click();
  p.once('dialog', (dlg) => dlg.accept());
  await p.getByRole('button', { name: 'Удалить запись' }).click();
  await p.getByRole('heading', { name: 'Сегодня' }).waitFor();
  d = await waitDoc(p, ref, (x) => !x.exists);
  expect(!d.exists, 'запись лекарства не удалена');
  await p.context().close();
});

await check('D3 название лекарства удаляется из списка, записанные приёмы остаются', async () => {
  const events = async () =>
    (await db.collection(`users/${MOM}/events`).where('type', '==', 'medicine').get()).size;
  const before = await events();
  const p = await page();
  await p.getByRole('heading', { name: 'Сегодня' }).waitFor();
  await p.getByRole('link', { name: 'Лекарство' }).click();
  await p.getByRole('button', { name: 'изменить список' }).click();
  await p.getByRole('button', { name: 'Удалить «Капли для животика»' }).click();
  await p.getByRole('button', { name: 'готово' }).click();
  const names = async () => (await db.collection(`users/${MOM}/medicines`).get()).docs.map((d) => d.get('name'));
  let left = await names();
  for (let i = 0; i < 20 && left.includes('Капли для животика'); i++) {
    await p.waitForTimeout(300);
    left = await names();
  }
  expect(left.length === 1 && left[0] === 'Витамин (пример)', `осталось: ${left.join(', ')}`);
  expect((await events()) === before, 'записанные приёмы изменились');
  await p.context().close();
});

await browser.close();
seed();
console.log(results.join('\n'));
const failed = results.filter((r) => r.startsWith('FAIL')).length;
console.log(failed ? `упало ${failed} из ${results.length}` : `ok ${results.length} из ${results.length}`);
process.exit(failed ? 1 : 0);
