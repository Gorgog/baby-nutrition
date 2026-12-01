import { describe, expect, it } from 'vitest';
import { breastIntent, breastSecs, defaultTab, feedingText, finishPatch, liveSummary, openTab, pauseBreast, resumeBreast } from './feeding';
import type { FeedingEvent } from './types';

const t = (h: number, m = 0, s = 0) => new Date(2026, 10, 30, h, m, s);
const f = (p: Partial<FeedingEvent> = {}): FeedingEvent => ({
  id: 'f',
  type: 'feeding',
  startAt: t(10),
  endAt: null,
  ml: 0,
  ...p
});

describe('breastSecs — время у груди', () => {
  it('старая запись без полей груди — 0', () => {
    expect(breastSecs(f(), t(11))).toBe(0);
  });
  it('на паузе — только накопленное', () => {
    expect(breastSecs(f({ breastSec: 125, breastSince: null }), t(11))).toBe(125);
  });
  it('таймер идёт — накопленное плюс с момента запуска', () => {
    expect(breastSecs(f({ breastSec: 60, breastSince: t(10, 5) }), t(10, 7, 30))).toBe(60 + 150);
  });
  it('часы другого телефона впереди — не уходит в минус', () => {
    expect(breastSecs(f({ breastSec: 30, breastSince: t(10, 5) }), t(10, 4))).toBe(30);
  });
  it('кормление закончено, а таймер в записи остался (старый снимок второго телефона) — счёт до конца, не дальше (ревью M1)', () => {
    const e = f({ endAt: t(10, 20), breastSec: 0, breastSince: t(10, 5) });
    expect(breastSecs(e, t(13, 20))).toBe(900);
  });
  it('не больше суток (предел правил базы)', () => {
    expect(breastSecs(f({ breastSec: 86000, breastSince: t(0) }), t(23))).toBe(86400);
  });
});

describe('пауза и продолжение', () => {
  it('пауза переносит идущее время в накопленное и снимает таймер', () => {
    expect(pauseBreast(f({ breastSec: 60, breastSince: t(10, 5) }), t(10, 6))).toEqual({ breastSec: 120, breastSince: null });
  });
  it('продолжение — таймер с этого момента, накопленное передаёт как есть (база сверит его, 3-й круг ревью M2)', () => {
    expect(resumeBreast(t(10, 9), 60)).toEqual({ breastSec: 60, breastSince: t(10, 9) });
  });
});

describe('breastIntent — нажатие по свежему состоянию записи с сервера (ревью M1)', () => {
  it('«Стоп»: идёт — пауза по серверному началу отрезка, не по снимку телефона', () => {
    // endAt: null — «кормление идёт»: по уже законченной записи база такой «Стоп» отклонит (3-й круг ревью M2).
    expect(breastIntent(f({ breastSec: 0, breastSince: t(10, 5) }), false, t(10, 10))).toEqual({
      breastSec: 300,
      breastSince: null,
      endAt: null
    });
  });
  it('«Стоп», а второй телефон уже поставил паузу — ничего не пишем (не 25 минут вместо 5)', () => {
    expect(breastIntent(f({ breastSec: 300, breastSince: null }), false, t(10, 30))).toBeNull();
  });
  it('«Продолжить», а таймер уже идёт с другого телефона (или двойное нажатие) — ничего не пишем', () => {
    expect(breastIntent(f({ breastSec: 60, breastSince: t(10, 5) }), true, t(10, 6))).toBeNull();
  });
  it('«Засечь время» / «Продолжить» на паузе — таймер с этого момента', () => {
    expect(breastIntent(f({ breastSec: 60, breastSince: null }), true, t(10, 9))).toEqual({
      breastSec: 60,
      breastSince: t(10, 9),
      endAt: null
    });
  });
  it('кормление уже закончено — таймер не трогаем', () => {
    expect(breastIntent(f({ endAt: t(10, 20) }), true, t(10, 30))).toBeNull();
  });
});

describe('finishPatch — «Закончить» по свежему состоянию записи (ревью M1)', () => {
  it('таймер идёт — останавливается концом кормления', () => {
    expect(finishPatch(f({ breastSec: 60, breastSince: t(10, 5) }), t(10, 10))).toEqual({
      endAt: t(10, 10),
      breastSec: 360,
      breastSince: null
    });
  });
  it('таймер на паузе — только конец', () => {
    expect(finishPatch(f({ breastSec: 60, breastSince: null }), t(10, 10))).toEqual({ endAt: t(10, 10) });
  });
});

describe('defaultTab — то, чем кормили в прошлый раз', () => {
  it('первого кормления не было — грудь, молоко', () => {
    expect(defaultTab(null)).toEqual({ tab: 'breast', bottleKind: 'milk' });
  });
  it('в прошлый раз только бутылочка со смесью — бутылочка, смесь', () => {
    expect(defaultTab(f({ ml: 60, bottleKind: 'formula', endAt: t(11) }))).toEqual({ tab: 'bottle', bottleKind: 'formula' });
  });
  it('в прошлый раз грудь (и докорм) — грудь, вид бутылочки из прошлого', () => {
    expect(defaultTab(f({ ml: 30, breastSec: 600, bottleKind: 'formula', endAt: t(11) }))).toEqual({
      tab: 'breast',
      bottleKind: 'formula'
    });
  });
  it('старая запись (только мл) — бутылочка, молоко', () => {
    expect(defaultTab(f({ ml: 40, endAt: t(11) }))).toEqual({ tab: 'bottle', bottleKind: 'milk' });
  });
});

describe('openTab — вкладка при возврате к идущему кормлению', () => {
  const last = f({ ml: 60, bottleKind: 'formula', endAt: t(9) });
  it('таймер груди идёт — грудь', () => {
    expect(openTab(f({ breastSince: t(10, 1), ml: 20 }), last)).toBe('breast');
  });
  it('только мл бутылочки — бутылочка', () => {
    expect(openTab(f({ ml: 20 }), null)).toBe('bottle');
  });
  it('грудь на паузе без мл — грудь', () => {
    expect(openTab(f({ breastSec: 40 }), last)).toBe('breast');
  });
  it('ничего ещё не внесено — как в прошлый раз', () => {
    expect(openTab(f(), last)).toBe('bottle');
    expect(openTab(f(), null)).toBe('breast');
  });
});

describe('подписи кормления', () => {
  it('идёт: «грудь мм:сс · смесь N мл», пусто — пустая строка', () => {
    expect(liveSummary(f(), t(11))).toBe('');
    expect(liveSummary(f({ breastSec: 252, ml: 30, bottleKind: 'formula' }), t(11))).toBe('грудь 04:12 · смесь 30 мл');
    expect(liveSummary(f({ ml: 30 }), t(11))).toBe('молоко 30 мл');
  });
  it('в ленте и итоге: минуты груди и мл бутылочки', () => {
    const now = t(12);
    expect(feedingText(f({ breastSec: 12 * 60 + 40, ml: 30, bottleKind: 'formula' }), now)).toBe('грудь 12 мин · смесь 30 мл');
    expect(feedingText(f({ breastSec: 20 }), now)).toBe('грудь <1 мин');
    expect(feedingText(f({ ml: 45 }), now)).toBe('молоко 45 мл');
    expect(feedingText(f(), now)).toBe('0 мл');
  });
});
