import { dateTime } from './format';
import { bottleKindName, bottleKindOf, breastSecs } from './feeding';
import type { DiaryEvent } from './types';

const HEADER = ['Тип', 'Начало', 'Конец', 'Мл', 'Бутылочка', 'Грудь, мин', 'Лекарство', 'Количество', 'Единица', 'Подгузник'];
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
        const min = Math.round(breastSecs(e, new Date()) / 6) / 10;
        const kind = e.ml ? bottleKindName(bottleKindOf(e)) : '';
        return ['Кормление', start, e.endAt ? dateTime(e.endAt) : '', num(e.ml), kind, num(min), '', '', '', ''];
      }
      if (e.type === 'medicine') return ['Лекарство', start, '', '', '', '', e.name, num(e.amount), e.unit, ''];
      return ['Подгузник', start, '', '', '', '', '', '', '', DIAPER[e.kind]];
    });
  return '﻿' + [HEADER, ...rows].map((r) => r.map(cell).join(';')).join('\r\n');
}
