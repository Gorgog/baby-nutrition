// Правила Firestore на эмуляторе: доступ только у подтвердивших почту участников семьи; свою семью из одного
// подтверждённый аккаунт создаёт сам (открытая регистрация, BN-signup).
// Запуск: npm run test:rules (поднимает эмулятор Firestore, нужна Java). Данные — синтетика.
import { readFileSync } from 'node:fs';
import { afterAll, beforeAll, beforeEach, describe, it } from 'vitest';
import { assertFails, assertSucceeds, initializeTestEnvironment, type RulesTestEnvironment } from '@firebase/rules-unit-testing';
import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  query,
  serverTimestamp,
  setDoc,
  Timestamp,
  updateDoc,
  where
} from 'firebase/firestore';

let env: RulesTestEnvironment;
const FID = 'fam1';
const now = Timestamp.fromDate(new Date(2026, 10, 30, 12, 0));

beforeAll(async () => {
  env = await initializeTestEnvironment({
    projectId: 'demo-baby-nutrition',
    firestore: { rules: readFileSync('firestore.rules', 'utf8') }
  });
});
afterAll(() => env.cleanup());

beforeEach(async () => {
  await env.clearFirestore();
  await env.withSecurityRulesDisabled(async (ctx) => {
    const db = ctx.firestore();
    await setDoc(doc(db, 'families', FID), { members: ['mom', 'dad'], birthAt: now, createdAt: now });
    await setDoc(doc(db, 'families', FID, 'events', 'e1'), {
      type: 'feeding',
      startAt: now,
      endAt: null,
      ml: 20,
      createdBy: 'mom',
      updatedAt: now
    });
    await setDoc(doc(db, 'families', FID, 'subscriptions', 'sMom'), {
      uid: 'mom',
      endpoint: 'https://push.example/mom',
      keys: { p256dh: 'x', auth: 'y' },
      device: 'iPhone',
      updatedAt: now
    });
  });
});

// По умолчанию — подтвердивший почту аккаунт; unverified — только что зарегистрированный, ссылку ещё не открыл.
const as = (uid: string | null) =>
  (uid ? env.authenticatedContext(uid, { email_verified: true }) : env.unauthenticatedContext()).firestore();
const unverified = (uid: string) => env.authenticatedContext(uid, { email_verified: false }).firestore();
const ownFamily = (uid: string) => ({ members: [uid], birthAt: null, createdAt: serverTimestamp() });
const feeding = (by: string) => ({ type: 'feeding', startAt: now, endAt: null, ml: 0, createdBy: by, updatedAt: now });

describe('семья', () => {
  it('участник читает свою семью и находит её запросом', async () => {
    await assertSucceeds(getDoc(doc(as('dad'), 'families', FID)));
    await assertSucceeds(getDocs(query(collection(as('dad'), 'families'), where('members', 'array-contains', 'dad'))));
  });

  it('чужой и аноним не читают', async () => {
    await assertFails(getDoc(doc(as('stranger'), 'families', FID)));
    await assertFails(getDoc(doc(as(null), 'families', FID)));
  });

  it('участник меняет только дату рождения, не состав семьи', async () => {
    await assertSucceeds(updateDoc(doc(as('mom'), 'families', FID), { birthAt: now }));
    await assertFails(updateDoc(doc(as('mom'), 'families', FID), { members: ['mom', 'dad', 'stranger'] }));
    await assertFails(setDoc(doc(as('stranger'), 'families', 'fam2'), { members: ['stranger'], birthAt: now, createdAt: now }));
  });
});

describe('своя семья при регистрации', () => {
  it('подтверждённый создаёт семью из одного под своим id и читает её', async () => {
    await assertSucceeds(setDoc(doc(as('solo'), 'families', 'solo'), ownFamily('solo')));
    await assertSucceeds(getDoc(doc(as('solo'), 'families', 'solo')));
    await assertSucceeds(setDoc(doc(as('solo'), 'families', 'solo', 'events', 'f1'), feeding('solo')));
  });

  it('нельзя: чужой id, лишний участник, лишние поля, своя дата создания', async () => {
    await assertFails(setDoc(doc(as('solo'), 'families', 'other'), ownFamily('solo')));
    await assertFails(setDoc(doc(as('solo'), 'families', 'solo'), { ...ownFamily('solo'), members: ['solo', 'mom'] }));
    await assertFails(setDoc(doc(as('solo'), 'families', 'solo'), { ...ownFamily('solo'), birthAt: now }));
    await assertFails(setDoc(doc(as('solo'), 'families', 'solo'), { ...ownFamily('solo'), extra: 1 }));
    await assertFails(setDoc(doc(as('solo'), 'families', 'solo'), { ...ownFamily('solo'), createdAt: now }));
  });

  it('уже существующую семью не перезаписать заново (повторное создание)', async () => {
    await env.withSecurityRulesDisabled((ctx) =>
      setDoc(doc(ctx.firestore(), 'families', 'mom2'), { members: ['mom2'], birthAt: now, createdAt: now })
    );
    await assertFails(setDoc(doc(as('mom2'), 'families', 'mom2'), ownFamily('mom2')));
  });

  it('удалить семью нельзя', async () => {
    await assertFails(deleteDoc(doc(as('mom'), 'families', FID)));
  });
});

describe('без подтверждения почты', () => {
  it('не создаёт семью', async () => {
    await assertFails(setDoc(doc(unverified('solo'), 'families', 'solo'), ownFamily('solo')));
  });

  it('участник с неподтверждённой почтой не читает и не пишет данные семьи', async () => {
    const db = unverified('mom');
    await assertFails(getDoc(doc(db, 'families', FID)));
    await assertFails(getDocs(query(collection(db, 'families'), where('members', 'array-contains', 'mom'))));
    await assertFails(getDoc(doc(db, 'families', FID, 'events', 'e1')));
    await assertFails(setDoc(doc(db, 'families', FID, 'events', 'e9'), feeding('mom')));
    await assertFails(setDoc(doc(db, 'reminders', FID), { dueAt: now, sentAt: null, setBy: 'mom' }));
  });
});

describe('записи', () => {
  it('участник создаёт кормление от своего имени, меняет и удаляет', async () => {
    const db = as('dad');
    await assertSucceeds(setDoc(doc(db, 'families', FID, 'events', 'e2'), feeding('dad')));
    await assertSucceeds(updateDoc(doc(db, 'families', FID, 'events', 'e1'), { ml: 45, endAt: now, updatedAt: now }));
    await assertSucceeds(deleteDoc(doc(db, 'families', FID, 'events', 'e2')));
  });

  it('нельзя писать от чужого имени и чужому — в семью', async () => {
    await assertFails(setDoc(doc(as('dad'), 'families', FID, 'events', 'e3'), feeding('mom')));
    await assertFails(setDoc(doc(as('stranger'), 'families', FID, 'events', 'e3'), feeding('stranger')));
    await assertFails(getDoc(doc(as('stranger'), 'families', FID, 'events', 'e1')));
  });

  it('кривые записи отклоняются', async () => {
    const db = as('mom');
    await assertFails(setDoc(doc(db, 'families', FID, 'events', 'b1'), { ...feeding('mom'), ml: -5 }));
    await assertFails(setDoc(doc(db, 'families', FID, 'events', 'b2'), { ...feeding('mom'), type: 'sleep' }));
    await assertFails(setDoc(doc(db, 'families', FID, 'events', 'b3'), { ...feeding('mom'), extra: 1 }));
    await assertSucceeds(
      setDoc(doc(db, 'families', FID, 'events', 'm1'), {
        type: 'medicine',
        startAt: now,
        name: 'Капли',
        amount: 3,
        unit: 'капли',
        createdBy: 'mom',
        updatedAt: now
      })
    );
    await assertFails(
      setDoc(doc(db, 'families', FID, 'events', 'm2'), {
        type: 'medicine',
        startAt: now,
        name: 'Капли',
        amount: 3,
        unit: 'ложки',
        createdBy: 'mom',
        updatedAt: now
      })
    );
    await assertSucceeds(
      setDoc(doc(db, 'families', FID, 'events', 'd1'), {
        type: 'diaper',
        startAt: now,
        kind: 'both',
        createdBy: 'mom',
        updatedAt: now
      })
    );
  });

  it('автора записи поменять нельзя', async () => {
    await assertFails(updateDoc(doc(as('dad'), 'families', FID, 'events', 'e1'), { createdBy: 'dad' }));
  });
});

describe('подписки на пуш', () => {
  it('владелец пишет и читает свою подписку', async () => {
    const db = as('dad');
    await assertSucceeds(
      setDoc(doc(db, 'families', FID, 'subscriptions', 'sDad'), {
        uid: 'dad',
        endpoint: 'https://fcm.googleapis.com/fcm/send/dad',
        keys: { p256dh: 'x', auth: 'y' },
        device: 'Android',
        updatedAt: now
      })
    );
    await assertSucceeds(getDoc(doc(db, 'families', FID, 'subscriptions', 'sDad')));
  });

  it('чужую подписку не читает, не меняет и не подделывает', async () => {
    const db = as('dad');
    await assertFails(getDoc(doc(db, 'families', FID, 'subscriptions', 'sMom')));
    await assertFails(updateDoc(doc(db, 'families', FID, 'subscriptions', 'sMom'), { endpoint: 'https://evil.example' }));
    await assertFails(
      setDoc(doc(db, 'families', FID, 'subscriptions', 'fake'), {
        uid: 'mom',
        endpoint: 'https://fcm.googleapis.com/fcm/send/x',
        keys: { p256dh: 'x', auth: 'y' },
        device: 'x',
        updatedAt: now
      })
    );
  });
});

describe('напоминание', () => {
  it('участник ставит и снимает напоминание своей семьи', async () => {
    const db = as('mom');
    // Срок — от настоящего «сейчас»: правила не берут напоминания из далёкого прошлого (ревью BN-signup H2).
    const soon = Timestamp.fromMillis(Date.now() + 2 * 3600_000);
    await assertSucceeds(setDoc(doc(db, 'reminders', FID), { dueAt: soon, sentAt: null, setBy: 'mom' }));
    await assertSucceeds(getDoc(doc(as('dad'), 'reminders', FID)));
    await assertSucceeds(deleteDoc(doc(db, 'reminders', FID)));
  });

  it('клиент не помечает напоминание отправленным и не пишет чужой семье', async () => {
    // Срок — годный (от настоящего «сейчас»): иначе отказ по сроку маскирует проверку прав (2-й круг ревью, MEDIUM-1).
    const soon = Timestamp.fromMillis(Date.now() + 2 * 3600_000);
    await assertFails(setDoc(doc(as('mom'), 'reminders', FID), { dueAt: soon, sentAt: now, setBy: 'mom' }));
    await assertFails(setDoc(doc(as('stranger'), 'reminders', FID), { dueAt: soon, sentAt: null, setBy: 'stranger' }));
  });
});

describe('открытая регистрация: подписки и напоминания не принимают мусор (ревью BN-signup H2)', () => {
  const good = (uid: string) => ({
    uid,
    endpoint: 'https://fcm.googleapis.com/fcm/send/abc',
    keys: { p256dh: 'BPk', auth: 'aa' },
    device: 'Android',
    updatedAt: now
  });

  it('подписка на пуш-сервис — можно', async () => {
    await assertSucceeds(setDoc(doc(as('dad'), 'families', FID, 'subscriptions', 'ok1'), good('dad')));
    await assertSucceeds(
      setDoc(doc(as('dad'), 'families', FID, 'subscriptions', 'ok2'), { ...good('dad'), endpoint: 'https://web.push.apple.com/QGx' })
    );
  });

  it('чужой адрес, http, лишнее поле, без ключей — нельзя', async () => {
    const db = as('dad');
    const at = (id: string) => doc(db, 'families', FID, 'subscriptions', id);
    await assertFails(setDoc(at('b1'), { ...good('dad'), endpoint: 'https://slow.attacker.example:8443/any/path' }));
    await assertFails(setDoc(at('b2'), { ...good('dad'), endpoint: 'http://fcm.googleapis.com/fcm/send/abc' }));
    await assertFails(setDoc(at('b3'), { ...good('dad'), endpoint: 'https://fcm.googleapis.com.attacker.example/x' }));
    await assertFails(setDoc(at('b4'), { ...good('dad'), junk: 'x'.repeat(1000) }));
    await assertFails(setDoc(at('b5'), { uid: 'dad', endpoint: good('dad').endpoint, device: 'x', updatedAt: now }));
    await assertFails(setDoc(at('b6'), { ...good('dad'), keys: { p256dh: 'BPk', auth: 'aa', extra: 'x' } }));
  });

  it('напоминание в далёком прошлом или будущем — нельзя', async () => {
    const db = as('mom');
    const old = Timestamp.fromDate(new Date(2000, 0, 1));
    const far = Timestamp.fromMillis(Date.now() + 10 * 24 * 3600_000);
    await assertFails(setDoc(doc(db, 'reminders', FID), { dueAt: old, sentAt: null, setBy: 'mom' }));
    await assertFails(setDoc(doc(db, 'reminders', FID), { dueAt: far, sentAt: null, setBy: 'mom' }));
    await assertSucceeds(
      setDoc(doc(db, 'reminders', FID), { dueAt: Timestamp.fromMillis(Date.now() + 3 * 3600_000), sentAt: null, setBy: 'mom' })
    );
  });
});
