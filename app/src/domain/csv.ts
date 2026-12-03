import { dateTime } from './format';
import { sideSecs } from './feeding';
import type { DiaryEvent } from './types';

const HEADER = [
  'Тип',
  'Начало',
  'Конец',
  'Молоко, мл',
  'Смесь, мл',
  'Левая, мин',
  'Правая, мин',
  'Грудь без стороны, мин',
  'Лекарство',
  'Количество',
  'Единица',
  'Подгузник'
];
const DIAPER = { poop: 'покакал', pee: 'пописал', both: 'покакал и пописал' } as const;

function cell(v: string): string {
  return /[;"\r\n]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v;
}

const num = (n: number) => String(n).replace('.', ',');

/** Выгрузка всех записей: CSV для Excel/Numbers (BOM, «;», десятичная запятая), по времени начала. */
export function toCsv(events: readonly DiaryEvent[]): string {
  const rows = [...events]
    .sort((a, b) => a.startAt.getTime() - b.startAt.getTime())
    .map((e) => {
      const start = dateTime(e.startAt);
      if (e.type === 'feeding') {
        // Минуты у груди — до десятых; идущий таймер — на момент выгрузки.
        const now = new Date();
        const min = (s: 'left' | 'right' | 'other') => num(Math.round(sideSecs(e, s, now) / 6) / 10);
        const end = e.endAt ? dateTime(e.endAt) : '';
        return [
          'Кормление',
          start,
          end,
          num(e.milkMl),
          num(e.formulaMl),
          min('left'),
          min('right'),
          min('other'),
          '',
          '',
          '',
          ''
        ];
      }
      const none = ['', '', '', '', ''];
      if (e.type === 'medicine') return ['Лекарство', start, '', ...none, e.name, num(e.amount), e.unit, ''];
      return ['Подгузник', start, '', ...none, '', '', '', DIAPER[e.kind]];
    });
  return '﻿' + [HEADER, ...rows].map((r) => r.map(cell).join(';')).join('\r\n');
}
