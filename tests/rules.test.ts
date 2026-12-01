// Правила Firestore на эмуляторе: один аккаунт = свои данные (BN-account). Всё под users/{uid} читает и пишет
// только сам владелец с подтверждённой почтой; документ профиля для этого не нужен. Напоминание — reminders/{uid}.
// Запуск: npm run test:rules (поднимает эмулятор Firestore, нужна Java). Данные — синтетика.
// Уже запущенные эмуляторы: FIRESTORE_EMULATOR_HOST=127.0.0.1:8080 RULES_PROJECT=<свой demo-id> npx vitest run --config vitest.rules.config.ts
import { readFileSync } from 'node:fs';
import { afterAll, beforeAll, beforeEach, describe, it } from 'vitest';
import { assertFails, assertSucceeds, initializeTestEnvironment, type RulesTestEnvironment } from '@firebase/rules-unit-testing';
import { collection, deleteDoc, doc, getDoc, getDocs, setDoc, Timestamp, updateDoc } from 'firebase/firestore';

let env: RulesTestEnvironment;
const now = Timestamp.fromDate(new Date(2026, 10, 30, 12, 0));
// Срок напоминания — от настоящего «сейчас»: правила не берут сроки из далёкого прошлого и будущего.
const soon = () => Timestamp.fromMillis(Date.now() + 2 * 3600_000);

beforeAll(async () => {
  env = await initializeTestEnvironment({
    projectId: process.env.RULES_PROJECT ?? 'demo-baby-nutrition',
    firestore: { rules: readFileSync('firestore.rules', 'utf8') }
  });
});
afterAll(() => env.cleanup());

beforeEach(async () => {
  await env.clearFirestore();
  await env.withSecurityRulesDisabled(async (ctx) => {
    const db = ctx.firestore();
    await setDoc(doc(db, 'users', 'mom'), { birthAt: now });
    await setDoc(doc(db, 'users', 'mom', 'events', 'e1'), { type: 'feeding', startAt: now, endAt: null, ml: 20, updatedAt: now });
    await setDoc(doc(db, 'users', 'mom', 'medicines', 'm1'), { name: 'Капли', usualAmount: 3, unit: 'капли', updatedAt: now });
    await setDoc(doc(db, 'users', 'mom', 'subscriptions', 'sMom'), {
      endpoint: 'https://fcm.googleapis.com/fcm/send/mom',
      keys: { p256dh: 'x', auth: 'y' },
      device: 'iPhone',
      updatedAt: now
    });
    await setDoc(doc(db, 'reminders', 'mom'), { dueAt: soon(), sentAt: null });
    // Старая модель (bn-v1 / bn-signup) — к ней доступа больше нет.
    await setDoc(doc(db, 'families', 'fam1'), { members: ['mom'], birthAt: now, createdAt: now });
  });
});

// По умолчанию — подтвердивший почту аккаунт; unverified — только что зарегистрированный, ссылку ещё не открыл.
const as = (uid: string | null) =>
  (uid ? env.authenticatedContext(uid, { email_verified: true }) : env.unauthenticatedContext()).firestore();
const unverified = (uid: string) => env.authenticatedContext(uid, { email_verified: false }).firestore();
const feeding = () => ({ type: 'feeding', startAt: now, endAt: null, ml: 0, updatedAt: now });
const goodSub = () => ({
  endpoint: 'https://fcm.googleapis.com/fcm/send/abc',
  keys: { p256dh: 'BPk', auth: 'aa' },
  device: 'Android',
  updatedAt: now
});

describe('новый аккаунт', () => {
  it('сразу пишет и читает свои записи — документ профиля не нужен', async () => {
    const db = as('solo');
    await assertSucceeds(setDoc(doc(db, 'users', 'solo', 'events', 'f1'), feeding()));
    await assertSucceeds(getDocs(collection(db, 'users', 'solo', 'events')));
    await assertSucceeds(getDoc(doc(db, 'users', 'solo')));
  });

  it('заводит профиль с датой рождения и меняет её', async () => {
    const db = as('solo');
    await assertSucceeds(setDoc(doc(db, 'users', 'solo'), { birthAt: now }));
    await assertSucceeds(updateDoc(doc(db, 'users', 'solo'), { birthAt: Timestamp.fromDate(new Date(2026, 10, 1)) }));
  });

  it('в профиле — только дата рождения', async () => {
    const db = as('solo');
    await assertFails(setDoc(doc(db, 'users', 'solo'), { birthAt: now, extra: 1 }));
    await assertFails(setDoc(doc(db, 'users', 'solo'), { birthAt: 'вчера' }));
    await assertFails(updateDoc(doc(as('mom'), 'users', 'mom'), { role: 'admin' }));
  });

  it('удалить профиль нельзя', async () => {
    await assertFails(deleteDoc(doc(as('mom'), 'users', 'mom')));
  });
});

describe('чужие данные', () => {
  it('чужой и аноним не читают ни профиль, ни записи, ни лекарства, ни подписки, ни напоминание', async () => {
    for (const db of [as('stranger'), as(null)]) {
      await assertFails(getDoc(doc(db, 'users', 'mom')));
      await assertFails(getDocs(collection(db, 'users', 'mom', 'events')));
      await assertFails(getDoc(doc(db, 'users', 'mom', 'events', 'e1')));
      await assertFails(getDocs(collection(db, 'users', 'mom', 'medicines')));
      await assertFails(getDoc(doc(db, 'users', 'mom', 'subscriptions', 'sMom')));
      await assertFails(getDoc(doc(db, 'reminders', 'mom')));
    }
  });

  it('чужой не пишет, не меняет и не удаляет', async () => {
    const db = as('stranger');
    await assertFails(setDoc(doc(db, 'users', 'mom'), { birthAt: now }));
    await assertFails(setDoc(doc(db, 'users', 'mom', 'events', 'x'), feeding()));
    await assertFails(updateDoc(doc(db, 'users', 'mom', 'events', 'e1'), { ml: 99 }));
    await assertFails(deleteDoc(doc(db, 'users', 'mom', 'events', 'e1')));
    await assertFails(
      setDoc(doc(db, 'users', 'mom', 'medicines', 'x'), { name: 'X', usualAmount: 1, unit: 'мл', updatedAt: now })
    );
    await assertFails(setDoc(doc(db, 'users', 'mom', 'subscriptions', 'fake'), goodSub()));
    await assertFails(deleteDoc(doc(db, 'users', 'mom', 'subscriptions', 'sMom')));
    await assertFails(setDoc(doc(db, 'reminders', 'mom'), { dueAt: soon(), sentAt: null }));
    await assertFails(deleteDoc(doc(db, 'reminders', 'mom')));
  });

  it('старая модель семей закрыта', async () => {
    await assertFails(getDoc(doc(as('mom'), 'families', 'fam1')));
    await assertFails(setDoc(doc(as('solo'), 'families', 'solo'), { members: ['solo'], birthAt: null, createdAt: now }));
  });
});

describe('без подтверждения почты', () => {
  it('ничего своего не читает и не пишет', async () => {
    const db = unverified('mom');
    await assertFails(getDoc(doc(db, 'users', 'mom')));
    await assertFails(setDoc(doc(db, 'users', 'mom'), { birthAt: now }));
    await assertFails(getDoc(doc(db, 'users', 'mom', 'events', 'e1')));
    await assertFails(setDoc(doc(db, 'users', 'mom', 'events', 'e9'), feeding()));
    await assertFails(setDoc(doc(db, 'users', 'mom', 'subscriptions', 's9'), goodSub()));
    await assertFails(setDoc(doc(db, 'reminders', 'mom'), { dueAt: soon(), sentAt: null }));
    await assertFails(setDoc(doc(unverified('solo'), 'users', 'solo', 'events', 'f1'), feeding()));
  });
});

describe('записи', () => {
  it('владелец создаёт кормление, меняет и удаляет', async () => {
    const db = as('mom');
    await assertSucceeds(setDoc(doc(db, 'users', 'mom', 'events', 'e2'), feeding()));
    await assertSucceeds(updateDoc(doc(db, 'users', 'mom', 'events', 'e1'), { ml: 45, endAt: now, updatedAt: now }));
    await assertSucceeds(deleteDoc(doc(db, 'users', 'mom', 'events', 'e2')));
  });

  it('кормление грудью и бутылочкой — одна запись (BN-feeding); старая запись без новых полей тоже годна', async () => {
    const at = (id: string) => doc(as('mom'), 'users', 'mom', 'events', id);
    await assertSucceeds(
      setDoc(at('g1'), { ...feeding(), bottleKind: 'formula', breastSec: 0, breastSince: now })
    );
    await assertSucceeds(setDoc(at('g2'), { ...feeding(), bottleKind: 'milk', breastSec: 86400, breastSince: null }));
    await assertSucceeds(
      // Старая идущая запись без полей груди: «Засечь время» дописывает их.
      updateDoc(doc(as('mom'), 'users', 'mom', 'events', 'e1'), { breastSec: 0, breastSince: now, bottleKind: 'milk', updatedAt: now })
    );
    await assertSucceeds(setDoc(at('g3'), feeding()));
  });

  it('таймер груди: устаревший снимок второго телефона база отклоняет (ревью BN-feeding, 2-й круг)', async () => {
    const ago = (sec: number) => Timestamp.fromMillis(Date.now() - sec * 1000);
    const at = (id: string) => doc(as('mom'), 'users', 'mom', 'events', id);
    await env.withSecurityRulesDisabled(async (ctx) => {
      const db = ctx.firestore();
      const base = { type: 'feeding', startAt: ago(3600), endAt: null, ml: 0, bottleKind: 'milk', updatedAt: now };
      await setDoc(doc(db, 'users', 'mom', 'events', 'run'), { ...base, breastSec: 300, breastSince: ago(600) });
      await setDoc(doc(db, 'users', 'mom', 'events', 'paused'), { ...base, breastSec: 300, breastSince: null });
      await setDoc(doc(db, 'users', 'mom', 'events', 'done'), { ...base, endAt: ago(60), breastSec: 300, breastSince: null });
    });
    // «Стоп» по свежему снимку: 300 + 600 с — да; насчитать лишние полчаса — нет.
    await assertSucceeds(updateDoc(at('run'), { breastSec: 900, breastSince: null, updatedAt: now }));
    await env.withSecurityRulesDisabled((ctx) =>
      setDoc(doc(ctx.firestore(), 'users', 'mom', 'events', 'run'), { breastSec: 300, breastSince: ago(600) }, { merge: true })
    );
    // Часы телефона спешат на 400 с: честный «Стоп» насчитывает больше, чем видит сервер, — проходит (3-й круг ревью M1).
    await assertSucceeds(updateDoc(at('run'), { breastSec: 300 + 600 + 400, breastSince: null, endAt: null, updatedAt: now }));
    await env.withSecurityRulesDisabled((ctx) =>
      setDoc(doc(ctx.firestore(), 'users', 'mom', 'events', 'run'), { breastSec: 300, breastSince: ago(600) }, { merge: true })
    );
    // Меньше, чем уже накоплено, «Стоп» не пишет.
    await assertFails(updateDoc(at('run'), { breastSec: 100, breastSince: null, updatedAt: now }));
    // «Стоп», а второй телефон уже поставил паузу — запись со старым снимком не проходит.
    await assertFails(updateDoc(at('paused'), { breastSec: 1500, breastSince: null, updatedAt: now }));
    // «Продолжить», а таймер уже идёт с другого телефона — не перезапускаем (отрезок другого телефона не теряется).
    await assertFails(updateDoc(at('run'), { breastSince: now, updatedAt: now }));
    // «Засечь» из офлайн-очереди по чужому накопленному (телефон видел 0, на сервере 300) — нет (3-й круг ревью M2).
    await assertFails(updateDoc(at('paused'), { breastSec: 0, breastSince: ago(1), endAt: null, updatedAt: now }));
    await assertSucceeds(updateDoc(at('paused'), { breastSec: 300, breastSince: ago(1), endAt: null, updatedAt: now }));
    // «Стоп» со второго телефона по уже законченному кормлению — нет: снять конец нельзя (3-й круг ревью M2).
    await assertFails(updateDoc(at('done'), { breastSec: 1800, breastSince: null, endAt: null, updatedAt: now }));
    // Таймер не трогают — мл, вид бутылочки, конец: как раньше.
    await assertSucceeds(updateDoc(at('run'), { ml: 30, bottleKind: 'formula', updatedAt: now }));
    // Законченное кормление: минуты у груди правятся руками свободно.
    await assertSucceeds(updateDoc(at('done'), { breastSec: 720, breastSince: null, updatedAt: now }));
    // Конец кормления — отдельной записью после паузы; конец по идущему таймеру тоже проходит (счёт до конца).
    await assertSucceeds(updateDoc(at('run'), { endAt: now, updatedAt: now }));
  });

  it('кривые записи отклоняются', async () => {
    const at = (id: string) => doc(as('mom'), 'users', 'mom', 'events', id);
    await assertFails(setDoc(at('b1'), { ...feeding(), ml: -5 }));
    await assertFails(setDoc(at('b2'), { ...feeding(), type: 'sleep' }));
    await assertFails(setDoc(at('b3'), { ...feeding(), extra: 1 }));
    await assertFails(setDoc(at('b4'), { ...feeding(), createdBy: 'mom' }));
    await assertFails(setDoc(at('b5'), { ...feeding(), bottleKind: 'juice' }));
    await assertFails(setDoc(at('b6'), { ...feeding(), breastSec: 86401 }));
    await assertFails(setDoc(at('b7'), { ...feeding(), breastSec: -1 }));
    await assertFails(setDoc(at('b8'), { ...feeding(), breastSince: '12:00' }));
    await assertSucceeds(
      setDoc(at('m1'), { type: 'medicine', startAt: now, name: 'Капли', amount: 3, unit: 'капли', updatedAt: now })
    );
    await assertFails(
      setDoc(at('m2'), { type: 'medicine', startAt: now, name: 'Капли', amount: 3, unit: 'ложки', updatedAt: now })
    );
    await assertSucceeds(setDoc(at('d1'), { type: 'diaper', startAt: now, kind: 'both', updatedAt: now }));
    await assertFails(setDoc(at('d2'), { type: 'diaper', startAt: now, kind: 'blue', updatedAt: now }));
  });
});

describe('лекарства', () => {
  it('владелец сохраняет «добавляли раньше», кривое — нельзя', async () => {
    const at = (id: string) => doc(as('mom'), 'users', 'mom', 'medicines', id);
    await assertSucceeds(setDoc(at('m2'), { name: 'Сироп', usualAmount: 2.5, unit: 'мл', updatedAt: now }));
    await assertFails(setDoc(at('m3'), { name: '', usualAmount: 1, unit: 'мл', updatedAt: now }));
    await assertFails(setDoc(at('m4'), { name: 'X', usualAmount: 1, unit: 'ложки', updatedAt: now }));
  });
});

describe('подписки на пуш (регистрация открыта — только адреса пуш-сервисов, без лишних полей)', () => {
  it('владелец пишет, читает и удаляет свою подписку', async () => {
    const db = as('mom');
    await assertSucceeds(setDoc(doc(db, 'users', 'mom', 'subscriptions', 'ok1'), goodSub()));
    await assertSucceeds(
      setDoc(doc(db, 'users', 'mom', 'subscriptions', 'ok2'), { ...goodSub(), endpoint: 'https://web.push.apple.com/QGx' })
    );
    await assertSucceeds(getDoc(doc(db, 'users', 'mom', 'subscriptions', 'sMom')));
    await assertSucceeds(deleteDoc(doc(db, 'users', 'mom', 'subscriptions', 'sMom')));
  });

  it('чужой адрес, http, лишнее поле, без ключей — нельзя', async () => {
    const at = (id: string) => doc(as('mom'), 'users', 'mom', 'subscriptions', id);
    await assertFails(setDoc(at('b1'), { ...goodSub(), endpoint: 'https://slow.attacker.example:8443/any/path' }));
    await assertFails(setDoc(at('b2'), { ...goodSub(), endpoint: 'http://fcm.googleapis.com/fcm/send/abc' }));
    await assertFails(setDoc(at('b3'), { ...goodSub(), endpoint: 'https://fcm.googleapis.com.attacker.example/x' }));
    await assertFails(setDoc(at('b4'), { ...goodSub(), junk: 'x'.repeat(1000) }));
    await assertFails(setDoc(at('b5'), { endpoint: goodSub().endpoint, device: 'x', updatedAt: now }));
    await assertFails(setDoc(at('b6'), { ...goodSub(), keys: { p256dh: 'BPk', auth: 'aa', extra: 'x' } }));
    await assertFails(setDoc(at('b7'), { ...goodSub(), uid: 'mom' }));
  });
});

describe('напоминание', () => {
  it('владелец ставит, читает и снимает своё', async () => {
    const db = as('solo');
    await assertSucceeds(setDoc(doc(db, 'reminders', 'solo'), { dueAt: soon(), sentAt: null }));
    await assertSucceeds(getDoc(doc(db, 'reminders', 'solo')));
    await assertSucceeds(deleteDoc(doc(db, 'reminders', 'solo')));
  });

  it('клиент не помечает отправленным и не пишет лишнего', async () => {
    const db = as('mom');
    await assertFails(setDoc(doc(db, 'reminders', 'mom'), { dueAt: soon(), sentAt: now }));
    await assertFails(setDoc(doc(db, 'reminders', 'mom'), { dueAt: soon(), sentAt: null, attempts: 0 }));
    await assertFails(setDoc(doc(db, 'reminders', 'mom'), { dueAt: soon(), sentAt: null, setBy: 'mom' }));
  });

  it('срок в далёком прошлом или будущем — нельзя', async () => {
    const db = as('mom');
    await assertFails(setDoc(doc(db, 'reminders', 'mom'), { dueAt: Timestamp.fromDate(new Date(2000, 0, 1)), sentAt: null }));
    await assertFails(
      setDoc(doc(db, 'reminders', 'mom'), { dueAt: Timestamp.fromMillis(Date.now() + 10 * 24 * 3600_000), sentAt: null })
    );
    await assertSucceeds(
      setDoc(doc(db, 'reminders', 'mom'), { dueAt: Timestamp.fromMillis(Date.now() + 3 * 3600_000), sentAt: null })
    );
  });
});
