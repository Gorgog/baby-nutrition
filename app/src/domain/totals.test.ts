import { describe, expect, it } from 'vitest';
import { dayTotals, duplicateRunning, lastFinishedFeeding, weekByDay } from './totals';
import type { FeedingEvent } from './types';
import type { DiaryEvent } from './types';

const d = (day: number, h: number, m = 0) => new Date(2026, 10, day, h, m);
const feed = (id: string, start: Date, end: Date | null, ml: number): DiaryEvent => ({
  id,
  type: 'feeding',
  startAt: start,
  endAt: end,
  milkMl: ml,
  formulaMl: 0,
  leftSec: 0,
  rightSec: 0,
  otherSec: 0,
  breastSide: null,
  breastSince: null
});

const events: DiaryEvent[] = [
  feed('f0', d(29, 23, 40), d(30, 0, 5), 40), // начато вчера — в сегодняшние не входит
  feed('f1', d(30, 7, 15), d(30, 7, 40), 45),
  feed('f2', d(30, 9, 40), d(30, 10, 5), 35),
  { id: 'm1', type: 'medicine', startAt: d(30, 11, 5), name: 'Капли', amount: 3, unit: 'капли' },
  { id: 'p1', type: 'diaper', startAt: d(30, 11, 30), kind: 'poop' },
  { id: 'p2', type: 'diaper', startAt: d(30, 12, 0), kind: 'pee' },
  { id: 'p3', type: 'diaper', startAt: d(30, 13, 0), kind: 'both' },
  feed('f3', d(30, 14, 0), null, 20) // идёт сейчас
];

describe('dayTotals', () => {
  it('считает кормления, мл и подгузники за календарный день', () => {
    expect(dayTotals(events, d(30, 15), d(30, 15))).toEqual({ feedings: 3, ml: 100, breastSec: 0, poop: 2, pee: 2, medicines: 1 });
  });

  it('пустой день — нули', () => {
    expect(dayTotals(events, d(25, 12), d(30, 15))).toEqual({ feedings: 0, ml: 0, breastSec: 0, poop: 0, pee: 0, medicines: 0 });
  });

  it('время у груди — сумма сторон с идущим таймером; мл — молоко плюс смесь (BN-edits)', () => {
    const list: DiaryEvent[] = [
      { ...(feed('g1', d(30, 7), d(30, 7, 30), 0) as FeedingEvent), leftSec: 600, rightSec: 300 },
      { ...(feed('g2', d(30, 9), d(30, 9, 30), 20) as FeedingEvent), formulaMl: 15, otherSec: 300 },
      { ...(feed('g3', d(30, 14), null, 0) as FeedingEvent), rightSec: 60, breastSide: 'right', breastSince: d(30, 14, 5) }
    ];
    expect(dayTotals(list, d(30, 15), d(30, 14, 7))).toMatchObject({ feedings: 3, ml: 35, breastSec: 900 + 300 + 60 + 120 });
  });
});

describe('weekByDay', () => {
  it('7 дней по порядку, последний — сегодня', () => {
    const week = weekByDay(events, d(30, 15));
    expect(week).toHaveLength(7);
    expect(week[0]!.date).toEqual(new Date(2026, 10, 24));
    expect(week[5]).toMatchObject({ feedings: 1, ml: 40 });
    expect(week[6]).toMatchObject({ feedings: 3, ml: 100, medicines: 1 });
  });
});

describe('lastFinishedFeeding', () => {
  it('берёт последнее законченное кормление, а не идущее', () => {
    expect(lastFinishedFeeding(events)?.id).toBe('f2');
  });

  it('нет законченных — null', () => {
    expect(lastFinishedFeeding([feed('x', d(30, 1), null, 0)])).toBeNull();
  });
});

describe('duplicateRunning', () => {
  const run = (id: string, h: number, m: number, ml = 0) => feed(id, d(30, h, m), null, ml) as FeedingEvent;
  it('пустые идущие кормления в пределах 10 минут от закончившегося — двойники', () => {
    const kept = run('a', 14, 0, 40);
    const list = [
      kept,
      run('b', 14, 1),
      run('c', 14, 9),
      run('far', 14, 30),
      run('full', 14, 2, 20),
      feed('done', d(30, 13, 58), d(30, 14, 10), 0)
    ];
    expect(duplicateRunning(list, kept).map((e) => e.id)).toEqual(['b', 'c']);
  });

  it('идущее с засечённой грудью или смесью — не двойник (BN-edits)', () => {
    const kept = run('a', 14, 0, 40);
    const breast = { ...run('br', 14, 1), breastSide: 'left' as const, breastSince: d(30, 14, 2) };
    const banked = { ...run('bk', 14, 2), rightSec: 45 };
    const formula = { ...run('fm', 14, 3), formulaMl: 10 };
    const other = { ...run('ot', 14, 4), otherSec: 30 };
    expect(duplicateRunning([kept, breast, banked, formula, other], kept)).toEqual([]);
  });
});
