// Сценарий со скриншотами против эмуляторов (данные — синтетика из npm run seed).
// Нужны: npm run emulators, npm run seed, npm run dev (Vite на :5173). Браузер — системный Chrome.
// usage: node scripts/shots.mjs <папка-для-скринов>
// Окно 390×844 — экран телефона: приложение мобильное (решение design-v1). Другой размер — SHOTS_SIZE=360x640.
import { mkdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { chromium } from 'playwright-core';

const out = resolve(process.argv[2] ?? 'shots');
mkdirSync(out, { recursive: true });
const APP = process.env.APP_URL ?? 'http://localhost:5173';

const [width, height] = (process.env.SHOTS_SIZE ?? '390x844').split('x').map(Number);

const browser = await chromium.launch({ channel: 'chrome', headless: true });
const ctx = await browser.newContext({
  viewport: { width, height },
  deviceScaleFactor: 2,
  locale: 'ru-RU',
  timezoneId: 'Asia/Tbilisi'
});
const page = await ctx.newPage();
const errors = [];
page.on('pageerror', (e) => errors.push(String(e)));
page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));

let n = 0;
async function shot(name, what) {
  n += 1;
  const file = `${String(n).padStart(2, '0')}-${name}.png`;
  await page.waitForTimeout(400);
  await page.screenshot({ path: `${out}/${file}`, fullPage: false });
  console.log(`${file} — ${what}`);
}

await page.goto(APP);
await page.getByLabel('Почта').fill('mom@example.test');
await page.getByLabel('Пароль').fill('test-pass-1');
await shot('login', 'вход по почте и паролю');
await page.getByRole('button', { name: 'Войти' }).click();

await page.getByText('Настроим за минуту').waitFor();
await shot('welcome', 'первый запуск на этом телефоне: дата рождения (уже есть в аккаунте) и уведомления');
await page.getByRole('button', { name: 'Начать' }).click();

await page.getByRole('heading', { name: 'Сегодня' }).waitFor();
await shot('main', 'главная: прошло с кормления, напоминание, плитки в два ряда с «мин у груди», лента с грудью и бутылочкой');

await page.getByRole('link', { name: /Начать кормление/ }).click();
await page.getByText('Кормление идёт').waitFor();
await page.getByRole('radio', { name: 'Грудь' }).click();
await shot('feeding-breast', 'кормление: вкладка «Грудь», таймер не запущен — «Засечь время»');
await page.getByRole('button', { name: 'Засечь время' }).click();
await page.waitForTimeout(4200);
await shot('feeding-breast-run', 'таймер груди идёт — кнопка «Стоп»');
await page.getByRole('radio', { name: 'Бутылочка' }).click();
await page.getByRole('radio', { name: 'Смесь' }).click();
await page.getByRole('button', { name: '+20', exact: true }).click();
await page.getByRole('button', { name: '+10', exact: true }).click();
await shot('feeding-bottle', 'вкладка «Бутылочка»: смесь 30 мл; грудь на паузе — видно в строке «В этом кормлении»');
await page.getByRole('button', { name: 'Ввести, сколько выпил' }).click();
await page.getByLabel('Сколько выпил, мл').fill('35');
await shot('feeding-type', 'ввод числа по нажатию на мл');
await page.getByRole('button', { name: 'OK' }).click();
await page.getByRole('radio', { name: 'Грудь' }).click();
await shot('feeding-breast-paused', 'назад на «Грудь»: время сохранилось, на паузе — «Продолжить»');
await page.getByRole('button', { name: /Закончить кормление/ }).click();

await page.getByText('Кормление записано').waitFor();
await page.getByRole('button', { name: /Через 2 ч/ }).click();
await shot('finish', 'итог: у груди (мин), смесь 35 мл, начало / конец / длилось в три колонки, напоминание через 2 ч');
await page.getByRole('button', { name: /Сохранить/ }).click();

await page.getByRole('heading', { name: 'Сегодня' }).waitFor();
await shot('main-after', 'главная после кормления: «только что», напоминание, итоги выросли');

await page.getByRole('link', { name: 'Лекарство' }).click();
await page.getByRole('button', { name: 'мл', exact: true }).click();
await page.getByRole('button', { name: 'Больше' }).click();
await shot('medicine', 'лекарство: список «добавляли раньше», количество с ±, единица мл');
await page.getByRole('button', { name: /Записать/ }).click();

await page.getByRole('link', { name: 'Подгузник' }).click();
await shot('diaper', 'подгузник: одно нажатие, итог за сегодня');
await page.getByRole('button', { name: /Покакал/ }).click();

await page.getByRole('heading', { name: 'Сегодня' }).waitFor();
await shot('main-feed', 'главная: в ленте лекарство и подгузник, плитка «покакал» +1');

await page.getByRole('link', { name: 'Неделя' }).click();
await shot('week', 'неделя: среднее, график мл по дням, таблица со столбцом «Грудь» (мин)');

await page.getByRole('link', { name: 'Настройки' }).click();
await shot('settings-green', 'настройки: темы, дата рождения, уведомления, выгрузка');
await page.getByRole('button', { name: /Оранжевая/ }).click();
await shot('settings-orange', 'тема «Оранжевая»');
await page.getByRole('button', { name: /Голубая/ }).click();
await page.getByRole('link', { name: 'Сегодня' }).click();
await shot('main-blue', 'главная в теме «Голубая»');
await page.getByRole('link', { name: 'Настройки' }).click();
await page.getByRole('button', { name: /Зелёная/ }).click();

await page.goto(`${APP}/age`);
await page.getByText('Возраст малыша').waitFor();
await shot('age', 'возраст: дни, часы, недели, месяцы, годы, период');

await browser.close();
if (errors.length) {
  console.log('ОШИБКИ В КОНСОЛИ:\n' + errors.join('\n'));
  process.exit(1);
}
console.log(`готово: ${n} скринов в ${out}`);
