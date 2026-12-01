// ЕДИНСТВЕННЫЙ модуль доступа к данным (решение backend-firebase-pwa): экраны не знают про Firestore.
// Переезд на другой бэкенд = замена этого файла.
// Записи не ждут ответа сервера (await): офлайн запись сразу видна в кэше и уходит позже сама.
import {
  collection,
  deleteDoc,
  doc,
  getDocsFromServer,
  onSnapshot,
  query,
  runTransaction,
  serverTimestamp,
  setDoc,
  Timestamp,
  updateDoc,
  where,
  type DocumentData,
  type Unsubscribe
} from 'firebase/firestore';
import {
  createUserWithEmailAndPassword,
  onAuthStateChanged,
  sendEmailVerification,
  sendPasswordResetEmail,
  signInWithEmailAndPassword,
  signOut,
  type User
} from 'firebase/auth';
import { httpsCallable } from 'firebase/functions';
import { auth, db, functions } from '../firebase';
import { BREAST_MAX_SEC, breastIntent, finishPatch } from '../domain/feeding';
import type { BottleKind, DiaperKind, DiaryEvent, FeedingEvent, Medicine, MedicineUnit } from '../domain/types';

/** Профиль аккаунта: пока только дата рождения малыша. */
export interface Profile {
  birthAt: Date | null;
}

export interface Reminder {
  dueAt: Date;
  sentAt: Date | null;
}

const ts = (d: Date) => Timestamp.fromDate(d);
const toDate = (v: unknown): Date | null => (v instanceof Timestamp ? v.toDate() : null);

/** Сбой фоновой записи не роняет экран: пишем в консоль, запись останется в очереди SDK. */
function fire(p: Promise<unknown>) {
  p.catch((e) => console.error('Запись не прошла', e));
}

// ── Вход ──────────────────────────────────────────────────────────────
export const onUser = (cb: (u: User | null) => void): Unsubscribe => onAuthStateChanged(auth, cb);
export const signIn = (email: string, password: string) => signInWithEmailAndPassword(auth, email, password);
export const logOut = () => signOut(auth);

// Регистрация открыта (BN-signup); письма Firebase — по-русски.
auth.languageCode = 'ru';

/**
 * Новый аккаунт + письмо со ссылкой подтверждения почты. Аккаунт уже создан, даже если письмо не ушло, —
 * поэтому исход письма возвращаем, а не бросаем (экран «Подтвердите почту» скажет правду, ревью M3).
 */
export async function signUp(email: string, password: string): Promise<{ mailSent: boolean }> {
  const cred = await createUserWithEmailAndPassword(auth, email, password);
  try {
    await sendEmailVerification(cred.user);
    return { mailSent: true };
  } catch (e) {
    console.warn('Письмо подтверждения не ушло', e);
    return { mailSent: false };
  }
}

export async function resendVerification() {
  if (auth.currentUser) await sendEmailVerification(auth.currentUser);
}

export const resetPassword = (email: string) => sendPasswordResetEmail(auth, email);

/**
 * Перед походом в Firestore — токен, где почта уже подтверждена. При старте SDK перечитывает аккаунт
 * (emailVerified = true), но токен из кэша до часа несёт email_verified: false, и правила не пускают (ревью H1).
 * Без сети обновить нельзя — тогда работаем с тем, что есть (офлайн-кэш Firestore).
 */
export async function ensureVerifiedToken() {
  const u = auth.currentUser;
  if (!u?.emailVerified) return;
  try {
    const t = await u.getIdTokenResult();
    if (t.claims.email_verified !== true) await u.getIdToken(true);
  } catch (e) {
    console.warn('Токен не обновился (нет сети?)', e);
  }
}

/**
 * Перечитать аккаунт с сервера после клика по ссылке в письме: reload обновляет emailVerified, а новый токен
 * нужен правилам Firestore — в старом email_verified ещё false.
 */
export async function refreshUser(): Promise<User | null> {
  const u = auth.currentUser;
  if (!u) return null;
  await u.reload();
  if (u.emailVerified) await u.getIdToken(true);
  return u;
}

// ── Профиль ───────────────────────────────────────────────────────────
/**
 * Профиль users/{uid}. Документа может не быть (дату рождения ещё не указали) — это не ошибка: правила пускают к
 * записям по пути, без профиля. `fromServer` — ответ подтверждён сервером, а не пустым локальным кэшем: по пустому
 * кэшу нельзя решать, что даты нет (второй телефон того же аккаунта увидел бы «Первый запуск»).
 */
export function watchProfile(
  uid: string,
  cb: (p: Profile, meta: { fromServer: boolean }) => void,
  onError: (e: Error) => void
): Unsubscribe {
  return onSnapshot(
    doc(db, 'users', uid),
    { includeMetadataChanges: true },
    (d) => cb({ birthAt: toDate(d.data()?.birthAt) }, { fromServer: !d.metadata.fromCache || d.exists() }),
    onError
  );
}

/** Дата рождения; документ профиля появляется при первой записи (merge — не затирает будущие поля). */
export function setBirth(uid: string, birthAt: Date) {
  fire(setDoc(doc(db, 'users', uid), { birthAt: ts(birthAt) }, { merge: true }));
}

// ── Записи ────────────────────────────────────────────────────────────
function parseEvent(id: string, d: DocumentData): DiaryEvent | null {
  const startAt = toDate(d.startAt);
  if (!startAt) return null;
  const base = { id, startAt };
  if (d.type === 'feeding')
    return {
      ...base,
      type: 'feeding',
      endAt: toDate(d.endAt),
      ml: Number(d.ml ?? 0),
      // Старые записи (до BN-feeding) полей груди и вида бутылочки не знают: молоко, грудь 0.
      bottleKind: d.bottleKind === 'formula' ? 'formula' : 'milk',
      breastSec: Number(d.breastSec ?? 0),
      breastSince: toDate(d.breastSince)
    };
  if (d.type === 'medicine')
    return { ...base, type: 'medicine', name: String(d.name), amount: Number(d.amount), unit: d.unit as MedicineUnit };
  if (d.type === 'diaper') return { ...base, type: 'diaper', kind: d.kind as DiaperKind };
  return null;
}

/** Живой список записей с даты `from` (неделя для итогов + идущее кормление). */
export function watchEvents(
  uid: string,
  from: Date,
  cb: (events: DiaryEvent[]) => void,
  onError: (e: Error) => void
): Unsubscribe {
  const q = query(collection(db, 'users', uid, 'events'), where('startAt', '>=', ts(from)));
  return onSnapshot(
    q,
    (snap) => cb(snap.docs.map((d) => parseEvent(d.id, d.data())).filter((e): e is DiaryEvent => e !== null)),
    onError
  );
}

/** Все записи аккаунта — с сервера: кэш телефона держит только последние дни, офлайн-выгрузка вышла бы неполной (ревью M8). */
export async function allEvents(uid: string): Promise<DiaryEvent[]> {
  const snap = await getDocsFromServer(collection(db, 'users', uid, 'events'));
  return snap.docs.map((d) => parseEvent(d.id, d.data())).filter((e): e is DiaryEvent => e !== null);
}

const newEventRef = (uid: string) => doc(collection(db, 'users', uid, 'events'));
const stamp = () => ({ updatedAt: serverTimestamp() });

export function startFeeding(uid: string, startAt: Date, bottleKind: BottleKind = 'milk'): string {
  const ref = newEventRef(uid);
  fire(
    setDoc(ref, {
      type: 'feeding',
      startAt: ts(startAt),
      endAt: null,
      ml: 0,
      bottleKind,
      breastSec: 0,
      breastSince: null,
      ...stamp()
    })
  );
  return ref.id;
}

export interface FeedingPatch {
  ml?: number;
  startAt?: Date;
  endAt?: Date | null;
  bottleKind?: BottleKind;
  breastSec?: number;
  /** Время телефона, не серверное: второй телефон считает таймер от него же. */
  breastSince?: Date | null;
}

function feedingData(patch: FeedingPatch): Record<string, unknown> {
  const data: Record<string, unknown> = { updatedAt: serverTimestamp() };
  if (patch.ml !== undefined) data.ml = Math.max(0, Math.min(2000, Math.round(patch.ml)));
  if (patch.bottleKind) data.bottleKind = patch.bottleKind;
  if (patch.breastSec !== undefined) data.breastSec = Math.max(0, Math.min(BREAST_MAX_SEC, Math.round(patch.breastSec)));
  if (patch.breastSince !== undefined) data.breastSince = patch.breastSince ? ts(patch.breastSince) : null;
  if (patch.startAt) data.startAt = ts(patch.startAt);
  if (patch.endAt !== undefined) data.endAt = patch.endAt ? ts(patch.endAt) : null;
  return data;
}

export function updateFeeding(uid: string, id: string, patch: FeedingPatch) {
  fire(updateDoc(doc(db, 'users', uid, 'events', id), feedingData(patch)));
}

/**
 * Правка таймера груди по свежему состоянию записи с сервера (транзакция): снимок на этом телефоне мог устареть —
 * второй телефон уже поставил паузу или запустил таймер (ревью M1). `make` получает запись и решает, что писать.
 * Без сети транзакция невозможна — пишем по снимку телефона (`local`), запись уйдёт позже сама.
 */
async function updateFeedingFresh(
  uid: string,
  local: FeedingEvent,
  make: (f: FeedingEvent) => FeedingPatch | null
): Promise<void> {
  const ref = doc(db, 'users', uid, 'events', local.id);
  const byLocal = () => {
    const p = make(local);
    if (p) fire(updateDoc(ref, feedingData(p)));
  };
  if (typeof navigator !== 'undefined' && navigator.onLine === false) return byLocal();
  try {
    await runTransaction(db, async (tx) => {
      const snap = await tx.get(ref);
      const f = snap.exists() ? parseEvent(snap.id, snap.data()) : null;
      if (f?.type !== 'feeding') return;
      const p = make(f);
      if (p) tx.update(ref, feedingData(p));
    });
  } catch (e) {
    console.warn('Транзакция не прошла — пишем по снимку телефона', e);
    byLocal();
  }
}

/** «Засечь время» / «Продолжить» (run) или «Стоп» / уход с вкладки «Грудь» (!run). */
export function setBreastRunning(uid: string, local: FeedingEvent, run: boolean) {
  return updateFeedingFresh(uid, local, (f) => breastIntent(f, run, new Date()));
}

/** «Закончить кормление»: конец, идущий таймер груди останавливается тем же моментом. */
export function finishFeeding(uid: string, local: FeedingEvent, at: Date) {
  return updateFeedingFresh(uid, local, (f) => (f.endAt ? null : finishPatch(f, at)));
}

export function addMedicineEvent(uid: string, e: { name: string; amount: number; unit: MedicineUnit; at: Date }) {
  fire(
    setDoc(newEventRef(uid), { type: 'medicine', startAt: ts(e.at), name: e.name, amount: e.amount, unit: e.unit, ...stamp() })
  );
}

export function addDiaper(uid: string, kind: DiaperKind, at: Date) {
  fire(setDoc(newEventRef(uid), { type: 'diaper', startAt: ts(at), kind, ...stamp() }));
}

export function deleteEvent(uid: string, id: string) {
  fire(deleteDoc(doc(db, 'users', uid, 'events', id)));
}

// ── Лекарства: список «добавляли раньше» ──────────────────────────────
export function watchMedicines(uid: string, cb: (m: Medicine[]) => void, onError: (e: Error) => void): Unsubscribe {
  return onSnapshot(
    collection(db, 'users', uid, 'medicines'),
    (snap) =>
      cb(
        snap.docs
          .map((d) => ({ id: d.id, name: String(d.data().name), usualAmount: Number(d.data().usualAmount), unit: d.data().unit }))
          .sort((a, b) => a.name.localeCompare(b.name, 'ru'))
      ),
    onError
  );
}

export function saveMedicine(uid: string, m: { id?: string; name: string; usualAmount: number; unit: MedicineUnit }) {
  const ref = m.id ? doc(db, 'users', uid, 'medicines', m.id) : doc(collection(db, 'users', uid, 'medicines'));
  fire(setDoc(ref, { name: m.name, usualAmount: m.usualAmount, unit: m.unit, updatedAt: serverTimestamp() }));
  return ref.id;
}

// ── Напоминание ───────────────────────────────────────────────────────
export function watchReminder(uid: string, cb: (r: Reminder | null) => void, onError: (e: Error) => void): Unsubscribe {
  return onSnapshot(
    doc(db, 'reminders', uid),
    (d) => {
      const data = d.data();
      const dueAt = data && toDate(data.dueAt);
      cb(dueAt ? { dueAt, sentAt: toDate(data.sentAt) } : null);
    },
    onError
  );
}

export function setReminder(uid: string, dueAt: Date) {
  fire(setDoc(doc(db, 'reminders', uid), { dueAt: ts(dueAt), sentAt: null }));
}

export function clearReminder(uid: string) {
  fire(deleteDoc(doc(db, 'reminders', uid)));
}

// ── Пуш-подписка этого телефона ───────────────────────────────────────
export async function saveSubscription(uid: string, sub: PushSubscriptionJSON, device: string) {
  const id = await subscriptionId(sub.endpoint ?? '');
  await setDoc(doc(db, 'users', uid, 'subscriptions', id), {
    endpoint: sub.endpoint,
    keys: sub.keys,
    device,
    updatedAt: serverTimestamp()
  });
}

/** Выход с телефона: его подписка больше не получает напоминаний аккаунта. */
export async function deleteSubscription(uid: string, endpoint: string) {
  fire(deleteDoc(doc(db, 'users', uid, 'subscriptions', await subscriptionId(endpoint))));
}

async function subscriptionId(endpoint: string): Promise<string> {
  const hash = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(endpoint));
  return Array.from(new Uint8Array(hash).slice(0, 16), (b) => b.toString(16).padStart(2, '0')).join('');
}

/** Тестовый пуш на телефоны своего аккаунта (функция берёт uid из входа). */
export async function sendTestPush(): Promise<{ sent: number }> {
  const call = httpsCallable<void, { sent: number }>(functions, 'sendTestPush');
  return (await call()).data;
}
