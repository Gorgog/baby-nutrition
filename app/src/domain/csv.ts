import { dateTime } from './format';
import type { DiaryEvent } from './types';

const HEADER = ['Тип', 'Начало', 'Конец', 'Мл', 'Лекарство', 'Количество', 'Единица', 'Подгузник'];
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
      if (e.type === 'feeding') return ['Кормление', start, e.endAt ? dateTime(e.endAt) : '', num(e.ml), '', '', '', ''];
      if (e.type === 'medicine') return ['Лекарство', start, '', '', e.name, num(e.amount), e.unit, ''];
      return ['Подгузник', start, '', '', '', '', '', DIAPER[e.kind]];
    });
  return '﻿' + [HEADER, ...rows].map((r) => r.map(cell).join(';')).join('\r\n');
}
