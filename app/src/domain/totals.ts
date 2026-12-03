import { addDays, sameDay, startOfDay } from './day';
import { bottleMl, breastSecs } from './feeding';
import type { DiaryEvent, FeedingEvent } from './types';

export interface DayTotals {
  feedings: number;
  /** Мл из бутылочки — молоко и смесь вместе. */
  ml: number;
  /** Секунды у груди, с идущим таймером на момент `now`. */
  breastSec: number;
  poop: number;
  pee: number;
  medicines: number;
}

/** Итоги календарного дня, в который попадает `day`. Событие относится к дню своего начала. */
export function dayTotals(events: readonly DiaryEvent[], day: Date, now: Date = new Date()): DayTotals {
  const t: DayTotals = { feedings: 0, ml: 0, breastSec: 0, poop: 0, pee: 0, medicines: 0 };
  for (const e of events) {
    if (!sameDay(e.startAt, day)) continue;
    if (e.type === 'feeding') {
      t.feedings++;
      t.ml += bottleMl(e);
      t.breastSec += breastSecs(e, now);
    } else if (e.type === 'medicine') {
      t.medicines++;
    } else {
      if (e.kind === 'poop' || e.kind === 'both') t.poop++;
      if (e.kind === 'pee' || e.kind === 'both') t.pee++;
    }
  }
  return t;
}

export interface WeekDay extends DayTotals {
  date: Date;
}

/** Итоги по дням за `days` суток, последний элемент — день `today`. */
export function weekByDay(events: readonly DiaryEvent[], today: Date, days = 7, now: Date = today): WeekDay[] {
  const end = startOfDay(today);
  return Array.from({ length: days }, (_, i) => {
    const date = addDays(end, i - (days - 1));
    return { date, ...dayTotals(events, date, now) };
  });
}

/** Последнее законченное кормление (по концу); идущее не считается. */
export function lastFinishedFeeding(events: readonly DiaryEvent[]): FeedingEvent | null {
  let best: FeedingEvent | null = null;
  for (const e of events) {
    if (e.type !== 'feeding' || !e.endAt) continue;
    if (!best || e.endAt.getTime() > best.endAt!.getTime()) best = e;
  }
  return best;
}

/** Кормление, которое сейчас идёт (последнее начатое без конца). */
export function feedingInProgress(events: readonly DiaryEvent[]): FeedingEvent | null {
  let best: FeedingEvent | null = null;
  for (const e of events) {
    if (e.type !== 'feeding' || e.endAt) continue;
    if (!best || e.startAt.getTime() > best.startAt.getTime()) best = e;
  }
  return best;
}

/**
 * Пустые идущие кормления (без мл и без засечённой груди ни с одной стороны), начатые в пределах 10 минут от `kept`: двойники от
 * одновременного «Начать» на двух телефонах.
 */
export function duplicateRunning(events: readonly DiaryEvent[], kept: FeedingEvent): FeedingEvent[] {
  const WINDOW = 10 * 60_000;
  return events.filter(
    (e): e is FeedingEvent =>
      e.type === 'feeding' &&
      e.id !== kept.id &&
      e.endAt === null &&
      bottleMl(e) === 0 &&
      e.leftSec + e.rightSec + e.otherSec === 0 &&
      !e.breastSince &&
      Math.abs(e.startAt.getTime() - kept.startAt.getTime()) <= WINDOW
  );
}
