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

export function startSession() {
  repo.onUser(async (user) => {
    stopAll();
    // Пока не узнали семью вошедшего — «загрузка», иначе проверка маршрута увидит полусостояние.
    if (user) session.ready = false;
    Object.assign(session, {
      uid: user?.uid ?? '',
      family: null,
      noFamily: false,
      loadError: '',
      events: [],
      medicines: [],
      reminder: null
    });
    if (!user) {
      session.ready = true;
      return;
    }
    try {
      const fam = await repo.findFamily(user.uid);
      if (!fam) {
        session.noFamily = true;
        return;
      }
      session.family = fam;
      const from = addDays(startOfDay(new Date()), -8);
      subs.push(
        repo.watchFamily(fam.id, (f) => (session.family = f)),
        repo.watchEvents(fam.id, from, (e) => (session.events = e)),
        repo.watchMedicines(fam.id, (m) => (session.medicines = m)),
        repo.watchReminder(fam.id, (r) => (session.reminder = r))
      );
    } catch (e) {
      console.error('Не удалось загрузить семью', e);
      session.loadError = e instanceof Error ? e.message : String(e);
    } finally {
      session.ready = true;
    }
  });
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
