import { plural } from './age';
import type { MedicineUnit } from './types';

const pad = (n: number) => String(n).padStart(2, '0');

export function hhmm(d: Date): string {
  return `${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

/** Сколько прошло: «только что», «5 мин», «2 ч 15 мин». */
export function sinceText(ms: number): string {
  const min = Math.floor(ms / 60_000);
  if (min < 1) return 'только что';
  return clock(min * 60_000);
}

/** Длительность в часах и минутах: «25 мин», «1 ч 35 мин». */
export function clock(ms: number): string {
  const min = Math.max(0, Math.floor(ms / 60_000));
  const h = Math.floor(min / 60);
  const m = min % 60;
  if (h === 0) return `${m} мин`;
  return m === 0 ? `${h} ч` : `${h} ч ${m} мин`;
}

/** Секундомер: «12:40», после часа — «1:02:05». */
export function stopwatch(totalSec: number): string {
  const s = Math.max(0, Math.floor(totalSec));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  return h > 0 ? `${h}:${pad(m)}:${pad(s % 60)}` : `${pad(m)}:${pad(s % 60)}`;
}

/** Доза лекарства для показа: «1 капля», «5 капель», «1,5 капли», «2,5 мл». Хранится единица «капли». */
export function dose(amount: number, unit: MedicineUnit): string {
  const n = String(amount).replace('.', ',');
  if (unit !== 'капли') return `${n} ${unit}`;
  const word = Number.isInteger(amount) ? plural(amount, ['капля', 'капли', 'капель']) : 'капли';
  return `${n} ${word}`;
}

export function dateTime(d: Date): string {
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${hhmm(d)}`;
}
