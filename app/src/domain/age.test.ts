import { describe, expect, it } from 'vitest';
import { agePeriod, babyAge, plural } from './age';

// Синтетические даты: рождение 7.11.2026 09:20 по местному времени.
const birth = new Date(2026, 10, 7, 9, 20);

describe('babyAge', () => {
  it('считает дни, часы, недели, месяцы и годы', () => {
    const a = babyAge(birth, new Date(2026, 10, 30, 15, 32));
    expect(a).toMatchObject({
      days: 23,
      hours: 6,
      totalHours: 558,
      totalMinutes: 33492,
      weeks: 3,
      weekDays: 2,
      months: 0,
      monthDays: 23,
      years: 0,
      dayOfLife: 24,
      neonatal: true
    });
  });

  it('в момент рождения — нулевой возраст, первый день жизни', () => {
    const a = babyAge(birth, birth);
    expect(a).toMatchObject({ days: 0, hours: 0, totalMinutes: 0, dayOfLife: 1, neonatal: true });
  });

  it('28-й день — ещё новорождённый, 29-й — уже нет', () => {
    expect(babyAge(birth, new Date(2026, 11, 4, 12, 0)).neonatal).toBe(true); // 27 полных дней → 28-й день
    expect(babyAge(birth, new Date(2026, 11, 5, 9, 20)).neonatal).toBe(false); // 28 полных → 29-й день
  });

  it('месяцы считает по календарю, с учётом дня и времени', () => {
    expect(babyAge(birth, new Date(2026, 11, 7, 9, 19))).toMatchObject({ months: 0, monthDays: 29 });
    expect(babyAge(birth, new Date(2026, 11, 7, 9, 20))).toMatchObject({ months: 1, monthDays: 0 });
    expect(babyAge(birth, new Date(2028, 0, 10, 10, 0))).toMatchObject({ years: 1, months: 14, monthDays: 3 });
  });

  it('будущая дата рождения не даёт отрицательного возраста', () => {
    expect(babyAge(birth, new Date(2026, 10, 1)).totalMinutes).toBe(0);
  });
});

describe('plural', () => {
  const day = ['день', 'дня', 'дней'] as const;
  it.each([
    [1, 'день'],
    [2, 'дня'],
    [5, 'дней'],
    [11, 'дней'],
    [21, 'день'],
    [23, 'дня'],
    [112, 'дней']
  ])('%i → %s', (n, word) => {
    expect(plural(n, day)).toBe(word);
  });
});

describe('agePeriod', () => {
  it.each([
    [new Date(2026, 10, 30), 'Новорождённый'],
    [new Date(2027, 5, 1), 'Грудной возраст'],
    [new Date(2027, 10, 7, 9, 20), 'Старше года'],
    [new Date(2029, 0, 1), 'Старше года']
  ])('%s → %s', (now, label) => {
    expect(agePeriod(babyAge(birth, now))).toBe(label);
  });
});
