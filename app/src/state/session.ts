// Общее состояние приложения: пользователь, дата рождения, живые записи, лекарства, напоминание, «сейчас».
// Один аккаунт = свои данные (BN-account): всё читается по uid, заранее ничего не создаётся.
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
  /** Дата рождения малыша из профиля аккаунта; null — ещё не указана (первый запуск). */
  birthAt: null as Date | null,
  /** Данные не загрузились (отказ правил, сбой) — App.vue показывает ошибку и «Повторить». */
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
  // Пока не пришли записи и профиль — «загрузка»: иначе маршруты и экраны решают по полусостоянию
  // (ревью H1: экран кормления видел пустой список и заводил второе кормление).
  session.ready = false;
  if (uid !== session.uid) session.mailSent = null;
  Object.assign(session, { uid, email, verified, birthAt: null, loadError: '', events: [], medicines: [], reminder: null });
  if (!uid || !verified) {
    session.ready = true;
    return;
  }
  // Подписка отклонена (правила, сбой) — SDK её отключил: видимая ошибка вместо тихо пустого экрана.
  const failed = (e: Error) => {
    console.error('Не удалось загрузить данные', e);
    if (my !== gen) return;
    session.loadError = e.message;
    session.ready = true;
  };
  try {
    // Правила требуют email_verified в токене — без этого первые подписки отклонились бы навсегда (ревью H1).
    await repo.ensureVerifiedToken();
    if (my !== gen) return;
    const from = addDays(startOfDay(new Date()), -8);
    let gotEvents: () => void = () => undefined;
    let gotProfile: () => void = () => undefined;
    const firstEvents = new Promise<void>((resolve) => (gotEvents = resolve));
    const firstProfile = new Promise<void>((resolve) => (gotProfile = resolve));
    subs.push(
      repo.watchProfile(
        uid,
        (p, { fromServer }) => {
          session.birthAt = p.birthAt;
          if (fromServer) gotProfile();
        },
        failed
      ),
      repo.watchEvents(
        uid,
        from,
        (e) => {
          session.events = e;
          gotEvents();
        },
        failed
      ),
      repo.watchMedicines(uid, (m) => (session.medicines = m), failed),
      repo.watchReminder(uid, (r) => (session.reminder = r), failed)
    );
    // Без сети и с пустым кэшем ответа сервера не будет — через FIRST_SNAPSHOT_MS показываем то, что есть.
    await Promise.race([Promise.all([firstEvents, firstProfile]), new Promise((r) => setTimeout(r, FIRST_SNAPSHOT_MS))]);
  } catch (e) {
    failed(e instanceof Error ? e : new Error(String(e)));
  } finally {
    if (my === gen) session.ready = true;
  }
}

export function startSession() {
  repo.onUser((user) => void load(who(user)));
}

/** «Повторить» после ошибки загрузки: пользователь тот же — перечитать данные вручную (ревью M4). */
export function reloadSession() {
  return load({ uid: session.uid, email: session.email, verified: session.verified });
}

/** «Я подтвердил(а)»: перечитать аккаунт с сервера; подтверждён — загрузить данные. Возвращает, подтверждён ли. */
export async function confirmVerified(): Promise<boolean> {
  const u = await repo.refreshUser();
  if (u?.emailVerified) await load(who(u));
  return !!u?.emailVerified;
}

/** uid вошедшего — ключ всех его данных. */
export const uid = () => session.uid;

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
