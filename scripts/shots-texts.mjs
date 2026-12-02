// Скрины подсказок и ошибок (BN-texts): вход, регистрация, сброс пароля, подсказки таймера груди, уведомления.
// Нужны: npm run emulators, npm run seed, npm run dev (Vite на :5173). Данные — синтетика из сида.
// usage: node scripts/shots-texts.mjs <папка-для-скринов>
import { mkdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { chromium } from 'playwright-core';

const out = resolve(process.argv[2] ?? 'shots-texts');
mkdirSync(out, { recursive: true });
const APP = process.env.APP_URL ?? 'http://localhost:5173';

const browser = await chromium.launch({ channel: 'chrome', headless: true });
const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, locale: 'ru-RU' });
const page = await ctx.newPage();
const errors = [];
page.on('pageerror', (e) => errors.push(String(e)));

let n = 0;
async function shot(name, what) {
  n += 1;
  const file = `${String(n).padStart(2, '0')}-${name}.png`;
  await page.waitForTimeout(400);
  await page.screenshot({ path: `${out}/${file}` });
  console.log(`${file} — ${what}`);
}
const alert = () => page.getByRole('alert').first().waitFor({ timeout: 15000 });

await page.goto(APP);
await page.getByLabel('Почта').fill('mom@example.test');
await page.getByLabel('Пароль').fill('wrong-pass-1');
await page.getByRole('button', { name: 'Войти' }).click();
await alert();
await shot('login-wrong', 'вход: неверный пароль');

await page.getByLabel('Почта').fill('nobody@example.test');
await page.getByRole('button', { name: 'Войти' }).click();
await alert();
await shot('login-no-account', 'вход: такой почты нет — тот же ответ, что и на неверный пароль');

await page.getByRole('button', { name: 'Создать аккаунт' }).click();
await page.getByLabel('Почта').fill('mom@example.test');
await page.getByLabel(/Пароль/).fill('123');
await page.getByRole('button', { name: 'Создать аккаунт' }).click();
await alert();
await shot('signup-short', 'новый аккаунт: короткий пароль');
await page.getByLabel(/Пароль/).fill('test-pass-2');
await page.getByRole('button', { name: 'Создать аккаунт' }).click();
await page.getByRole('alert').filter({ hasText: 'С этой почтой уже есть аккаунт' }).waitFor({ timeout: 15000 });
await shot('signup-taken', 'новый аккаунт: почта уже занята');

await page.getByRole('button', { name: /войти/i }).last().click();
await page.getByRole('button', { name: 'Забыли пароль?' }).click();
await page.getByLabel('Почта').fill('mom@example.test');
await page.getByRole('button', { name: 'Прислать письмо' }).click();
await page.getByRole('status').first().waitFor({ timeout: 15000 });
await shot('reset-sent', 'сброс пароля: письмо отправлено');

await page.goto(APP);
await page.getByLabel('Почта').fill('mom@example.test');
await page.getByLabel('Пароль').fill('test-pass-1');
await page.getByRole('button', { name: 'Войти' }).click();
await page.getByText('Настроим за минуту').waitFor();
await page.getByRole('button', { name: 'Начать' }).click();
await page.getByRole('heading', { name: 'Сегодня' }).waitFor();

await page.getByRole('link', { name: /Начать кормление/ }).click();
await page.getByText('Кормление идёт').waitFor();
await page.getByRole('radio', { name: 'Грудь' }).click();
await page.mouse.wheel(0, 400);
await shot('feeding-breast-idle', 'грудь: подсказка до «Засечь время» и подсказки внизу экрана');
await page.getByRole('button', { name: 'Засечь время' }).click();
await page.waitForTimeout(2200);
await shot('feeding-breast-run', 'грудь: таймер идёт');
await page.getByRole('button', { name: 'Стоп' }).click();
await shot('feeding-breast-paused', 'грудь: на паузе');
await page.getByRole('button', { name: /Отменить/ }).click();

await page.goto(`${APP}/settings`);
await page.getByText('Уведомления на этом телефоне').waitFor();
await page.mouse.wheel(0, 300);
await shot('settings-push', 'настройки: состояние уведомлений');

console.log(errors.length ? `ошибки страницы: ${errors.join(' | ')}` : 'ошибок страницы нет');
await browser.close();
