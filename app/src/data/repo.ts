// ЕДИНСТВЕННЫЙ модуль доступа к данным (решение backend-firebase-pwa): экраны не знают про Firestore.
// Переезд на другой бэкенд = замена этого файла.
// Записи не ждут ответа сервера (await): офлайн запись сразу видна в кэше и уходит позже сама.
import {
  collection,
  deleteDoc,
  doc,
  getDocs,
  getDocsFromServer,
  limit,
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
import type { DiaperKind, DiaryEvent, Medicine, MedicineUnit } from '../domain/types';

export interface Family {
  id: string;
  members: string[];
  birthAt: Date | null;
}

export interface Reminder {
  dueAt: Date;
  sentAt: Date | null;
  setBy: string;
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
export const currentUid = () => auth.currentUser?.uid ?? '';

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

// ── Семья ─────────────────────────────────────────────────────────────
/**
 * Семья, в которой состоит uid. `null` — семьи точно нет (ответ сервера); пустой ответ из офлайн-кэша — ошибка:
 * иначе первый вход без сети завёл бы вторую семью рядом с настоящей.
 */
export async function findFamily(uid: string, { serverOnly = false } = {}): Promise<Family | null> {
  const q = query(collection(db, 'families'), where('members', 'array-contains', uid), limit(1));
  // serverOnly: только подтверждённое сервером — не своя же неотправленная запись из локального кэша.
  const snap = await (serverOnly ? getDocsFromServer(q) : getDocs(q));
  // Ответ сервера SDK всё равно дополняет своими ожидающими записями — их отсеять (hasPendingWrites).
  const d = snap.docs.find((x) => !serverOnly || !x.metadata.hasPendingWrites);
  if (!d) {
    if (snap.metadata.fromCache) throw new Error('Нет сети: семью не проверить');
    return null;
  }
  const data = d.data();
  return { id: d.id, members: data.members ?? [], birthAt: toDate(data.birthAt) };
}

/**
 * Своя семья из одного (правила: id = свой uid, дата создания — серверная). Ждём ответа сервера: подписки на
 * записи открываются сразу после, и правила должны уже видеть семью (сеть есть — findFamily только что ответил).
 */
export async function createOwnFamily(uid: string): Promise<Family> {
  await setDoc(doc(db, 'families', uid), { members: [uid], birthAt: null, createdAt: serverTimestamp() });
  return { id: uid, members: [uid], birthAt: null };
}

export function watchFamily(fid: string, cb: (f: Family) => void): Unsubscribe {
  return onSnapshot(doc(db, 'families', fid), (d) => {
    const data = d.data();
    if (data) cb({ id: d.id, members: data.members ?? [], birthAt: toDate(data.birthAt) });
  });
}

export function setBirth(fid: string, birthAt: Date) {
  fire(updateDoc(doc(db, 'families', fid), { birthAt: ts(birthAt) }));
}

// ── Записи ────────────────────────────────────────────────────────────
function parseEvent(id: string, d: DocumentData): DiaryEvent | null {
  const startAt = toDate(d.startAt);
  if (!startAt) return null;
  const base = { id, createdBy: String(d.createdBy ?? ''), startAt };
  if (d.type === 'feeding') return { ...base, type: 'feeding', endAt: toDate(d.endAt), ml: Number(d.ml ?? 0) };
  if (d.type === 'medicine')
    return { ...base, type: 'medicine', name: String(d.name), amount: Number(d.amount), unit: d.unit as MedicineUnit };
  if (d.type === 'diaper') return { ...base, type: 'diaper', kind: d.kind as DiaperKind };
  return null;
}

/** Живой список записей с даты `from` (неделя для итогов + идущее кормление). */
export function watchEvents(fid: string, from: Date, cb: (events: DiaryEvent[]) => void): Unsubscribe {
  const q = query(collection(db, 'families', fid, 'events'), where('startAt', '>=', ts(from)));
  return onSnapshot(q, (snap) => {
    cb(snap.docs.map((d) => parseEvent(d.id, d.data())).filter((e): e is DiaryEvent => e !== null));
  });
}

/** Все записи семьи — с сервера: кэш телефона держит только последние дни, офлайн-выгрузка вышла бы неполной (ревью M8). */
export async function allEvents(fid: string): Promise<DiaryEvent[]> {
  const snap = await getDocsFromServer(collection(db, 'families', fid, 'events'));
  return snap.docs.map((d) => parseEvent(d.id, d.data())).filter((e): e is DiaryEvent => e !== null);
}

const newEventRef = (fid: string) => doc(collection(db, 'families', fid, 'events'));
const stamp = () => ({ createdBy: currentUid(), updatedAt: serverTimestamp() });

export function startFeeding(fid: string, startAt: Date): string {
  const ref = newEventRef(fid);
  fire(setDoc(ref, { type: 'feeding', startAt: ts(startAt), endAt: null, ml: 0, ...stamp() }));
  return ref.id;
}

export function updateFeeding(fid: string, id: string, patch: { ml?: number; startAt?: Date; endAt?: Date | null }) {
  const data: Record<string, unknown> = { updatedAt: serverTimestamp() };
  if (patch.ml !== undefined) data.ml = Math.max(0, Math.round(patch.ml));
  if (patch.startAt) data.startAt = ts(patch.startAt);
  if (patch.endAt !== undefined) data.endAt = patch.endAt ? ts(patch.endAt) : null;
  fire(updateDoc(doc(db, 'families', fid, 'events', id), data));
}

export function addMedicineEvent(fid: string, e: { name: string; amount: number; unit: MedicineUnit; at: Date }) {
  fire(
    setDoc(newEventRef(fid), { type: 'medicine', startAt: ts(e.at), name: e.name, amount: e.amount, unit: e.unit, ...stamp() })
  );
}

export function addDiaper(fid: string, kind: DiaperKind, at: Date) {
  fire(setDoc(newEventRef(fid), { type: 'diaper', startAt: ts(at), kind, ...stamp() }));
}

export function deleteEvent(fid: string, id: string) {
  fire(deleteDoc(doc(db, 'families', fid, 'events', id)));
}

// ── Лекарства: список «добавляли раньше» ──────────────────────────────
export function watchMedicines(fid: string, cb: (m: Medicine[]) => void): Unsubscribe {
  return onSnapshot(collection(db, 'families', fid, 'medicines'), (snap) =>
    cb(
      snap.docs
        .map((d) => ({ id: d.id, name: String(d.data().name), usualAmount: Number(d.data().usualAmount), unit: d.data().unit }))
        .sort((a, b) => a.name.localeCompare(b.name, 'ru'))
    )
  );
}

export function saveMedicine(fid: string, m: { id?: string; name: string; usualAmount: number; unit: MedicineUnit }) {
  const ref = m.id ? doc(db, 'families', fid, 'medicines', m.id) : doc(collection(db, 'families', fid, 'medicines'));
  fire(setDoc(ref, { name: m.name, usualAmount: m.usualAmount, unit: m.unit, updatedAt: serverTimestamp() }));
  return ref.id;
}

// ── Напоминание ───────────────────────────────────────────────────────
export function watchReminder(fid: string, cb: (r: Reminder | null) => void): Unsubscribe {
  return onSnapshot(doc(db, 'reminders', fid), (d) => {
    const data = d.data();
    const dueAt = data && toDate(data.dueAt);
    cb(dueAt ? { dueAt, sentAt: toDate(data.sentAt), setBy: String(data.setBy) } : null);
  });
}

export function setReminder(fid: string, dueAt: Date) {
  fire(setDoc(doc(db, 'reminders', fid), { dueAt: ts(dueAt), sentAt: null, setBy: currentUid() }));
}

export function clearReminder(fid: string) {
  fire(deleteDoc(doc(db, 'reminders', fid)));
}

// ── Пуш-подписка этого телефона ───────────────────────────────────────
export async function saveSubscription(fid: string, sub: PushSubscriptionJSON, device: string) {
  const id = await subscriptionId(sub.endpoint ?? '');
  await setDoc(doc(db, 'families', fid, 'subscriptions', id), {
    uid: currentUid(),
    endpoint: sub.endpoint,
    keys: sub.keys,
    device,
    updatedAt: serverTimestamp()
  });
}

/** Выход с телефона: его подписка больше не получает напоминаний семьи. */
export async function deleteSubscription(fid: string, endpoint: string) {
  fire(deleteDoc(doc(db, 'families', fid, 'subscriptions', await subscriptionId(endpoint))));
}

async function subscriptionId(endpoint: string): Promise<string> {
  const hash = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(endpoint));
  return Array.from(new Uint8Array(hash).slice(0, 16), (b) => b.toString(16).padStart(2, '0')).join('');
}

export async function sendTestPush(fid: string): Promise<{ sent: number }> {
  const call = httpsCallable<{ fid: string }, { sent: number }>(functions, 'sendTestPush');
  return (await call({ fid })).data;
}
