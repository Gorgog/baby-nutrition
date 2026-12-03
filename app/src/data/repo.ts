// ЕДИНСТВЕННЫЙ модуль доступа к данным (решение backend-firebase-pwa): экраны не знают про Firestore.
// Переезд на другой бэкенд = замена этого файла.
// Записи не ждут ответа сервера (await): офлайн запись сразу видна в кэше и уходит позже сама.
import {
  collection,
  deleteDoc,
  deleteField,
  doc,
  getDocsFromServer,
  onSnapshot,
  query,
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
import { breastEditPatch, breastIntent, finishPatch, mlPatch, type Bank } from '../domain/feeding';
import type { BottleKind, BreastSide, DiaperKind, DiaryEvent, FeedingEvent, Medicine, MedicineUnit } from '../domain/types';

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
  if (d.type === 'feeding') {
    // Старая запись (до BN-edits, есть поле ml): мл — молоко или смесь по bottleKind, грудь — «без стороны».
    const legacy = 'ml' in d;
    const ml = Number(d.ml ?? 0);
    return {
      ...base,
      type: 'feeding',
      endAt: toDate(d.endAt),
      milkMl: legacy ? (d.bottleKind === 'formula' ? 0 : ml) : Number(d.milkMl ?? 0),
      formulaMl: legacy ? (d.bottleKind === 'formula' ? ml : 0) : Number(d.formulaMl ?? 0),
      leftSec: Number(d.leftSec ?? 0),
      rightSec: Number(d.rightSec ?? 0),
      otherSec: Number((legacy ? d.breastSec : d.otherSec) ?? 0),
      breastSide: d.breastSide === 'left' || d.breastSide === 'right' ? d.breastSide : null,
      breastSince: toDate(d.breastSince),
      ...(legacy ? { legacy: true } : {})
    };
  }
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

export function startFeeding(uid: string, startAt: Date): string {
  const ref = newEventRef(uid);
  fire(
    setDoc(ref, {
      type: 'feeding',
      startAt: ts(startAt),
      endAt: null,
      milkMl: 0,
      formulaMl: 0,
      leftSec: 0,
      rightSec: 0,
      breastSince: null,
      ...stamp()
    })
  );
  return ref.id;
}

/** Старые поля уходят той же записью, что приносит новые: запись либо целиком старая, либо целиком новая (BN-edits). */
const LEGACY_DROP = { ml: deleteField(), bottleKind: deleteField(), breastSec: deleteField() };

/** Патч из domain/feeding → в базу: даты — Timestamp; старая запись переписывается целиком. */
function writeFeeding(uid: string, f: FeedingEvent, patch: Record<string, unknown> | null) {
  if (!patch) return patch;
  const data: Record<string, unknown> = { ...(f.legacy && 'milkMl' in patch ? LEGACY_DROP : {}), ...stamp() };
  for (const [k, v] of Object.entries(patch)) data[k] = v instanceof Date ? ts(v) : v;
  fire(updateDoc(doc(db, 'users', uid, 'events', f.id), data));
  return patch;
}

/** Начало и конец — правятся в любом формате записи, без переписывания. */
export function setFeedingTimes(uid: string, id: string, t: { startAt?: Date; endAt?: Date }) {
  const data: Record<string, unknown> = stamp();
  if (t.startAt) data.startAt = ts(t.startAt);
  if (t.endAt) data.endAt = ts(t.endAt);
  fire(updateDoc(doc(db, 'users', uid, 'events', id), data));
}

/**
 * Нажатие стороны груди или «Стоп» — сразу, по снимку телефона и времени нажатия: экран отвечает мгновенно и без
 * сети. Запись по устаревшему снимку (второй телефон уже нажал) отклонят правила базы, SDK откатит её — экран покажет
 * состояние с сервера (ревью BN-feeding, 2-й круг).
 */
export function setBreast(uid: string, local: FeedingEvent, cmd: BreastSide | 'stop') {
  return writeFeeding(uid, local, breastIntent(local, cmd, new Date()));
}

/** Возвращает записанный патч: следующая запись того же нажатия идёт по снимку после него (`applyPatch`). */
export function setBottleMl(uid: string, local: FeedingEvent, kind: BottleKind, ml: number) {
  return writeFeeding(uid, local, mlPatch(local, kind, ml, new Date()));
}

/** Правка минут стороны в законченном кормлении. */
export function setBreastSecs(uid: string, local: FeedingEvent, side: Bank, sec: number) {
  writeFeeding(uid, local, breastEditPatch(local, side, sec, new Date()));
}

/**
 * «Закончить кормление»: сначала пауза идущего таймера (и переписывание старой записи), потом конец — отдельными
 * записями. Отклонят паузу (устаревший снимок) — конец всё равно ляжет, а счёт идущего отрезка остановится на нём.
 */
export function finishFeeding(uid: string, local: FeedingEvent, at: Date) {
  const { endAt, ...rest } = finishPatch(local, at);
  // Пауза — ещё «кормление идёт» (endAt: null): закончил ли его уже второй телефон, проверят правила.
  if (Object.keys(rest).length) writeFeeding(uid, local, { ...rest, endAt: null });
  setFeedingTimes(uid, local.id, { endAt: endAt as Date });
}

export function addMedicineEvent(uid: string, e: { name: string; amount: number; unit: MedicineUnit; at: Date }) {
  fire(
    setDoc(newEventRef(uid), { type: 'medicine', startAt: ts(e.at), name: e.name, amount: e.amount, unit: e.unit, ...stamp() })
  );
}

export function addDiaper(uid: string, kind: DiaperKind, at: Date) {
  fire(setDoc(newEventRef(uid), { type: 'diaper', startAt: ts(at), kind, ...stamp() }));
}

export function updateDiaper(uid: string, id: string, p: { kind?: DiaperKind; startAt?: Date }) {
  const data: Record<string, unknown> = stamp();
  if (p.kind) data.kind = p.kind;
  if (p.startAt) data.startAt = ts(p.startAt);
  fire(updateDoc(doc(db, 'users', uid, 'events', id), data));
}

export function updateMedicineEvent(uid: string, id: string, e: { name: string; amount: number; unit: MedicineUnit; at: Date }) {
  fire(
    updateDoc(doc(db, 'users', uid, 'events', id), {
      startAt: ts(e.at),
      name: e.name,
      amount: e.amount,
      unit: e.unit,
      ...stamp()
    })
  );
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

/** Название из списка «добавляли раньше»; записанные приёмы хранят название у себя и не меняются. */
export function deleteMedicine(uid: string, id: string) {
  fire(deleteDoc(doc(db, 'users', uid, 'medicines', id)));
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
