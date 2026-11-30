import { describe, expect, it } from 'vitest';
import { clock, dose, hhmm, sinceText, stopwatch } from './format';

describe('format', () => {
  it('hhmm — часы и минуты с нулями', () => {
    expect(hhmm(new Date(2026, 10, 30, 7, 5))).toBe('07:05');
  });

  it('sinceText — «прошло» по-русски', () => {
    const min = 60_000;
    expect(sinceText(30 * 1000)).toBe('только что');
    expect(sinceText(5 * min)).toBe('5 мин');
    expect(sinceText(60 * min)).toBe('1 ч');
    expect(sinceText(135 * min)).toBe('2 ч 15 мин');
    expect(sinceText(-5 * min)).toBe('только что');
  });

  it('stopwatch — мм:сс, после часа — ч:мм:сс', () => {
    expect(stopwatch(760)).toBe('12:40');
    expect(stopwatch(3725)).toBe('1:02:05');
  });

  it('clock — минуты длительности', () => {
    expect(clock(25 * 60_000)).toBe('25 мин');
    expect(clock(95 * 60_000)).toBe('1 ч 35 мин');
  });

  it('dose — доза с единицей: склонение капель, десятичная запятая', () => {
    expect(dose(1, 'капли')).toBe('1 капля');
    expect(dose(3, 'капли')).toBe('3 капли');
    expect(dose(5, 'капли')).toBe('5 капель');
    expect(dose(21, 'капли')).toBe('21 капля');
    expect(dose(1.5, 'капли')).toBe('1,5 капли');
    expect(dose(2.5, 'мл')).toBe('2,5 мл');
    expect(dose(1, 'шт.')).toBe('1 шт.');
  });
});
