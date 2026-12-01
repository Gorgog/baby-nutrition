// Общее состояние приложения: пользователь, семья, живые записи, лекарства, напоминание, «сейчас».
import { computed, reactive, ref } from 'vue';
import type { Unsubscribe } from 'firebase/firestore';
import * as repo from '../data/repo';
import { addDays, startOfDay } from '../domain/day';
import { dayTotals, feedingInProgress, lastFinishedFeeding, weekByDay } from '../domain/totals';
import type { DiaryEvent, Medicine } from '../domain/types';

export const session = reactive({
  ready: false,
  uid: '' as string,
  email: '' as string,
  /** Почта подтверждена ссылкой из письма; до этого — только экран «Подтвердите почту» (правила тоже не пускают). */
  verified: false,
  /** Письмо подтверждения после регистрации: ушло / не ушло / неизвестно (вошёл неподтверждённым). */
  mailSent: null as boolean | null,
  family: null as repo.Family | null,
  /** Семью не удалось загрузить (нет сети при первом входе, отказ правил) — показать на экране входа. */
  loadError: '',
  events: [] as DiaryEvent[],
  medicines: [] as Medicine[],
  reminder: null as repo.Reminder | null
});

/** Тикающее «сейчас» — раз в секунду, для секундомера и «прошло». */
export const now = ref(new Date());
setInterval(() => (now.value = new Date()), 1000);

let subs: Unsubscribe[] = [];
const stopAll = () => {
  subs.forEach((u) => u());
  subs = [];
};

/** Сколько ждать первый снимок записей, прежде чем показать экраны (офлайн с пустым кэшем). */
const FIRST_SNAPSHOT_MS = 4000;

/** Сколько ждать, пока сервер примет новую семью (связь пропала посреди — не висеть на «Загружаем…», ревью M2). */
const CREATE_FAMILY_MS = 15000;

/**
 * Семьи нет — первый вход после регистрации: завести свою из одного (BN-signup). Второе устройство того же
 * аккаунта могло успеть раньше — тогда запись отклонена, а семья уже есть (ревью M1).
 */
async function ownFamily(uid: string): Promise<repo.Family> {
  try {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const late = new Promise<never>((_, reject) => {
      timer = setTimeout(() => reject(new Error('Сервер не ответил: семья не создана')), CREATE_FAMILY_MS);
    });
    try {
      return await Promise.race([repo.createOwnFamily(uid), late]);
    } finally {
      clearTimeout(timer);
    }
  } catch (e) {
    // Только сервер: семья из локального кэша (запись ещё не принята) открыла бы подписки, которые правила
    // тут же отклонят и SDK отключит насовсем — тихо мёртвый экран (2-й круг ревью, HIGH-1). Лучше видимая ошибка.
    const fam = await repo.findFamily(uid, { serverOnly: true }).catch(() => null);
    if (fam) return fam;
    throw e;
  }
}

/** Номер последнего load: устаревший вызов (быстрый выход и вход) не пишет в сессию. */
let gen = 0;

interface Who {
  uid: string;
  email: string;
  verified: boolean;
}
const nobody: Who = { uid: '', email: '', verified: false };
const who = (u: { uid: string; email: string | null; emailVerified: boolean } | null): Who =>
  u ? { uid: u.uid, email: u.email ?? '', verified: u.emailVerified } : nobody;

async function load({ uid, email, verified }: Who) {
  const my = ++gen;
  stopAll();
  // Пока не узнали семью и записи — «загрузка»: иначе маршруты и экраны решают по полусостоянию
  // (ревью H1: экран кормления видел пустой список и заводил второе кормление).
  session.ready = false;
  if (uid !== session.uid) session.mailSent = null;
  Object.assign(session, { uid, email, verified, family: null, loadError: '', events: [], medicines: [], reminder: null });
  if (!uid || !verified) {
    session.ready = true;
    return;
  }
  try {
    await repo.ensureVerifiedToken();
    if (my !== gen) return;
    const fam = (await repo.findFamily(uid)) ?? (await ownFamily(uid));
    if (my !== gen) return;
    session.family = fam;
    const from = addDays(startOfDay(new Date()), -8);
    let firstEvents: () => void = () => undefined;
    const gotEvents = new Promise<void>((resolve) => (firstEvents = resolve));
    subs.push(
      repo.watchFamily(fam.id, (f) => (session.family = f)),
      repo.watchEvents(fam.id, from, (e) => {
        session.events = e;
        firstEvents();
      }),
      repo.watchMedicines(fam.id, (m) => (session.medicines = m)),
      repo.watchReminder(fam.id, (r) => (session.reminder = r))
    );
    await Promise.race([gotEvents, new Promise((r) => setTimeout(r, FIRST_SNAPSHOT_MS))]);
  } catch (e) {
    console.error('Не удалось загрузить семью', e);
    if (my === gen) session.loadError = e instanceof Error ? e.message : String(e);
  } finally {
    if (my === gen) session.ready = true;
  }
}

export function startSession() {
  repo.onUser((user) => void load(who(user)));
}

/** Повторный вход тем же аккаунтом не меняет пользователя — перечитать семью вручную (ревью M4). */
export function reloadSession() {
  return load({ uid: session.uid, email: session.email, verified: session.verified });
}

/** «Я подтвердил(а)»: перечитать аккаунт с сервера; подтверждён — загрузить семью. Возвращает, подтверждён ли. */
export async function confirmVerified(): Promise<boolean> {
  const u = await repo.refreshUser();
  if (u?.emailVerified) await load(who(u));
  return !!u?.emailVerified;
}

export const fid = () => session.family?.id ?? '';

export const today = computed(() => dayTotals(session.events, now.value));
export const week = computed(() => weekByDay(session.events, now.value));
export const lastFeeding = computed(() => lastFinishedFeeding(session.events));
export const runningFeeding = computed(() => feedingInProgress(session.events));
/** Лента дня: записи сегодняшнего дня, новые сверху. */
export const todayFeed = computed(() =>
  session.events
    .filter((e) => startOfDay(e.startAt).getTime() === startOfDay(now.value).getTime())
    .sort((a, b) => b.startAt.getTime() - a.startAt.getTime())
);
