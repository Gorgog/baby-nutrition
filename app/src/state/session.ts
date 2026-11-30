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
  family: null as repo.Family | null,
  noFamily: false,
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

/** Номер последнего load: устаревший вызов (быстрый выход и вход) не пишет в сессию. */
let gen = 0;

async function load(uid: string) {
  const my = ++gen;
  stopAll();
  // Пока не узнали семью и записи — «загрузка»: иначе маршруты и экраны решают по полусостоянию
  // (ревью H1: экран кормления видел пустой список и заводил второе кормление).
  session.ready = false;
  Object.assign(session, { uid, family: null, noFamily: false, loadError: '', events: [], medicines: [], reminder: null });
  if (!uid) {
    session.ready = true;
    return;
  }
  try {
    const fam = await repo.findFamily(uid);
    if (my !== gen) return;
    if (!fam) {
      session.noFamily = true;
      return;
    }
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
  repo.onUser((user) => void load(user?.uid ?? ''));
}

/** Повторный вход тем же аккаунтом не меняет пользователя — перечитать семью вручную (ревью M4). */
export function reloadSession() {
  return load(session.uid);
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
