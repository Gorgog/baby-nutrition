import { describe, expect, it } from 'vitest';
import { toCsv } from './csv';
import type { DiaryEvent, FeedingEvent } from './types';

const d = (h: number, m = 0) => new Date(2026, 10, 30, h, m);
const feeding = (p: Partial<FeedingEvent>): FeedingEvent => ({
  id: 'f',
  type: 'feeding',
  startAt: d(7),
  endAt: null,
  milkMl: 0,
  formulaMl: 0,
  leftSec: 0,
  rightSec: 0,
  otherSec: 0,
  breastSide: null,
  breastSince: null,
  ...p
});

describe('toCsv', () => {
  it('BOM, заголовок, строки по времени, разделитель «;»', () => {
    const events: DiaryEvent[] = [
      { id: 'p', type: 'diaper', startAt: d(11, 30), kind: 'both' },
      feeding({ startAt: d(7, 15), endAt: d(7, 40), milkMl: 45 }),
      { id: 'm', type: 'medicine', startAt: d(9), name: 'Сироп; "детский"', amount: 2.5, unit: 'мл' }
    ];
    const lines = toCsv(events).split('\r\n');
    expect(lines[0]).toBe(
      '\uFEFFТип;Начало;Конец;Молоко, мл;Смесь, мл;Левая, мин;Правая, мин;Грудь без стороны, мин;Лекарство;Количество;Единица;Подгузник'
    );
    expect(lines[1]).toBe('Кормление;2026-11-30 07:15;2026-11-30 07:40;45;0;0;0;0;;;;');
    expect(lines[2]).toBe('Лекарство;2026-11-30 09:00;;;;;;;"Сироп; ""детский""";2,5;мл;');
    expect(lines[3]).toBe('Подгузник;2026-11-30 11:30;;;;;;;;;;покакал и пописал');
  });

  it('идущее кормление — без конца', () => {
    const csv = toCsv([feeding({ startAt: d(14) })]);
    expect(csv.split('\r\n')[1]).toBe('Кормление;2026-11-30 14:00;;0;0;0;0;0;;;;');
  });

  it('молоко и смесь, левая и правая — отдельными столбцами; минуты до десятых (BN-edits)', () => {
    const csv = toCsv([feeding({ endAt: d(7, 30), milkMl: 20, formulaMl: 15, leftSec: 750, rightSec: 300, otherSec: 60 })]);
    expect(csv.split('\r\n')[1]).toBe('Кормление;2026-11-30 07:00;2026-11-30 07:30;20;15;12,5;5;1;;;;');
  });
});
