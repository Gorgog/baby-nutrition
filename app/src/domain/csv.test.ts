import { describe, expect, it } from 'vitest';
import { toCsv } from './csv';
import type { DiaryEvent } from './types';

const d = (h: number, m = 0) => new Date(2026, 10, 30, h, m);

describe('toCsv', () => {
  it('BOM, заголовок, строки по времени, разделитель «;»', () => {
    const events: DiaryEvent[] = [
      { id: 'p', type: 'diaper', startAt: d(11, 30), kind: 'both' },
      { id: 'f', type: 'feeding', startAt: d(7, 15), endAt: d(7, 40), ml: 45 },
      { id: 'm', type: 'medicine', startAt: d(9), name: 'Сироп; "детский"', amount: 2.5, unit: 'мл' }
    ];
    const lines = toCsv(events).split('\r\n');
    expect(lines[0]).toBe('﻿Тип;Начало;Конец;Мл;Бутылочка;Грудь, мин;Лекарство;Количество;Единица;Подгузник');
    expect(lines[1]).toBe('Кормление;2026-11-30 07:15;2026-11-30 07:40;45;молоко;0;;;;');
    expect(lines[2]).toBe('Лекарство;2026-11-30 09:00;;;;;"Сироп; ""детский""";2,5;мл;');
    expect(lines[3]).toBe('Подгузник;2026-11-30 11:30;;;;;;;;покакал и пописал');
  });

  it('идущее кормление — без конца; без мл — вид бутылочки пустой', () => {
    const csv = toCsv([{ id: 'f', type: 'feeding', startAt: d(14), endAt: null, ml: 0 }]);
    expect(csv.split('\r\n')[1]).toBe('Кормление;2026-11-30 14:00;;0;;0;;;;');
  });

  it('грудь и смесь в одной записи: минуты у груди с округлением до десятых (BN-feeding)', () => {
    const csv = toCsv([
      { id: 'f', type: 'feeding', startAt: d(7), endAt: d(7, 30), ml: 30, bottleKind: 'formula', breastSec: 750, breastSince: null }
    ]);
    expect(csv.split('\r\n')[1]).toBe('Кормление;2026-11-30 07:00;2026-11-30 07:30;30;смесь;12,5;;;;');
  });
});
