import { describe, expect, it } from 'vitest';
import {
  applyPatch,
  breastEditPatch,
  breastIntent,
  breastSecs,
  bottleMl,
  defaultTab,
  feedingText,
  finishPatch,
  lastSide,
  liveSummary,
  mlPatch,
  openTab,
  runningSide,
  sideSecs
} from './feeding';
import type { FeedingEvent } from './types';

const t = (h: number, m = 0, s = 0) => new Date(2026, 10, 30, h, m, s);
const f = (p: Partial<FeedingEvent> = {}): FeedingEvent => ({
  id: 'f',
  type: 'feeding',
  startAt: t(10),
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

describe('время у груди — по сторонам (BN-edits)', () => {
  it('пусто — 0, ничего не идёт', () => {
    expect(breastSecs(f(), t(11))).toBe(0);
    expect(runningSide(f())).toBeNull();
  });
  it('на паузе — накопленное каждой стороны, сумма — всех', () => {
    const e = f({ leftSec: 420, rightSec: 300, otherSec: 60 });
    expect(sideSecs(e, 'left', t(11))).toBe(420);
    expect(sideSecs(e, 'right', t(11))).toBe(300);
    expect(breastSecs(e, t(11))).toBe(780);
  });
  it('идёт правая — идущий отрезок только у правой', () => {
    const e = f({ leftSec: 60, rightSec: 30, breastSide: 'right', breastSince: t(10, 5) });
    expect(runningSide(e)).toBe('right');
    expect(sideSecs(e, 'right', t(10, 7, 30))).toBe(30 + 150);
    expect(sideSecs(e, 'left', t(10, 7, 30))).toBe(60);
    expect(breastSecs(e, t(10, 7, 30))).toBe(240);
  });
  it('старая идущая запись без стороны — идёт «грудь без стороны»', () => {
    const e = f({ legacy: true, otherSec: 60, breastSince: t(10, 5) });
    expect(runningSide(e)).toBe('other');
    expect(sideSecs(e, 'other', t(10, 6))).toBe(120);
  });
  it('часы другого телефона впереди — не в минус; закончено — счёт до конца; не больше суток', () => {
    expect(sideSecs(f({ leftSec: 30, breastSide: 'left', breastSince: t(10, 5) }), 'left', t(10, 4))).toBe(30);
    const done = f({ endAt: t(10, 20), breastSide: 'left', breastSince: t(10, 5) });
    expect(sideSecs(done, 'left', t(13))).toBe(900);
    expect(sideSecs(f({ leftSec: 86000, breastSide: 'left', breastSince: t(0) }), 'left', t(23))).toBe(86400);
  });
});

describe('breastIntent — нажатия по снимку записи', () => {
  it('«Засечь» левую на паузе: таймер с этого момента, накопленное как видит телефон (база сверит)', () => {
    expect(breastIntent(f({ leftSec: 60, rightSec: 30 }), 'left', t(10, 9))).toEqual({
      leftSec: 60,
      rightSec: 30,
      breastSide: 'left',
      breastSince: t(10, 9),
      endAt: null
    });
  });
  it('смена на правую на ходу — одной записью: левая в накопленное, правая стартует', () => {
    const e = f({ leftSec: 60, breastSide: 'left', breastSince: t(10, 5) });
    expect(breastIntent(e, 'right', t(10, 10))).toEqual({
      leftSec: 360,
      rightSec: 0,
      breastSide: 'right',
      breastSince: t(10, 10),
      endAt: null
    });
  });
  it('та же сторона уже идёт — ничего; закончено — ничего', () => {
    expect(breastIntent(f({ breastSide: 'left', breastSince: t(10, 5) }), 'left', t(10, 6))).toBeNull();
    expect(breastIntent(f({ endAt: t(10, 20) }), 'left', t(10, 30))).toBeNull();
  });
  it('«Стоп»: идёт — пауза своей стороны; уже пауза — ничего', () => {
    expect(breastIntent(f({ rightSec: 30, breastSide: 'right', breastSince: t(10, 5) }), 'stop', t(10, 10))).toEqual({
      leftSec: 0,
      rightSec: 330,
      breastSince: null,
      endAt: null
    });
    expect(breastIntent(f({ rightSec: 30 }), 'stop', t(10, 10))).toBeNull();
  });
  it('старая запись: любое нажатие переписывает её в новый формат; идущая «грудь» — в otherSec', () => {
    const old = f({ legacy: true, milkMl: 0, formulaMl: 30, otherSec: 60, breastSince: t(10, 5) });
    expect(breastIntent(old, 'left', t(10, 10))).toEqual({
      milkMl: 0,
      formulaMl: 30,
      leftSec: 0,
      rightSec: 0,
      otherSec: 360,
      breastSide: 'left',
      breastSince: t(10, 10),
      endAt: null
    });
    expect(breastIntent(old, 'stop', t(10, 10))).toEqual({
      milkMl: 0,
      formulaMl: 30,
      leftSec: 0,
      rightSec: 0,
      otherSec: 360,
      breastSince: null,
      endAt: null
    });
  });
});

describe('finishPatch, mlPatch, breastEditPatch', () => {
  it('«Закончить»: идущая сторона останавливается концом кормления; на паузе — только конец', () => {
    expect(finishPatch(f({ leftSec: 60, breastSide: 'left', breastSince: t(10, 5) }), t(10, 10))).toEqual({
      endAt: t(10, 10),
      leftSec: 360,
      breastSince: null
    });
    expect(finishPatch(f({ leftSec: 60, breastSide: 'left' }), t(10, 10))).toEqual({ endAt: t(10, 10) });
  });
  it('мл молока и смеси — каждое своё поле', () => {
    expect(mlPatch(f({ milkMl: 20 }), 'formula', 15, t(10))).toEqual({ formulaMl: 15 });
    expect(mlPatch(f(), 'milk', 2500, t(10))).toEqual({ milkMl: 2000 });
  });
  it('старая запись: правка мл переписывает её целиком; таймер на паузе — breastSince не шлём (ревью M1б)', () => {
    expect(mlPatch(f({ legacy: true, milkMl: 40 }), 'formula', 15, t(10))).toEqual({
      milkMl: 40,
      formulaMl: 15,
      leftSec: 0,
      rightSec: 0,
      otherSec: 0
    });
  });
  it('старая идущая запись: правка мл ставит её таймер на паузу в otherSec', () => {
    expect(mlPatch(f({ legacy: true, otherSec: 60, breastSince: t(10, 5) }), 'milk', 20, t(10, 6))).toEqual({
      milkMl: 20,
      formulaMl: 0,
      leftSec: 0,
      rightSec: 0,
      otherSec: 120,
      breastSince: null
    });
  });
  it('правка стороны в записи, законченной с идущим таймером: отрезок сначала в накопленное (ревью L3)', () => {
    const e = f({ leftSec: 60, breastSide: 'left', breastSince: t(10, 0), endAt: t(10, 5) });
    expect(breastEditPatch(e, 'right', 300, t(12))).toEqual({ leftSec: 360, rightSec: 300, breastSince: null });
  });
  it('applyPatch — снимок после своей записи: вторая запись по нему не затирает первую (ревью M2)', () => {
    const old = f({ legacy: true, otherSec: 60, breastSince: t(10, 5) });
    const after = applyPatch(old, mlPatch(old, 'milk', 50, t(10, 6)));
    expect(after).toMatchObject({ legacy: false, milkMl: 50, otherSec: 120, breastSince: null });
    expect(finishPatch(after, t(10, 7))).toEqual({ endAt: t(10, 7) });
  });
  it('правка минут стороны в законченном кормлении', () => {
    expect(breastEditPatch(f({ endAt: t(11), leftSec: 60 }), 'right', 300, t(12))).toEqual({ rightSec: 300 });
    expect(breastEditPatch(f({ endAt: t(11) }), 'left', 90_000, t(12))).toEqual({ leftSec: 86400 });
  });
});

describe('вкладки и подсказка о прошлой стороне', () => {
  it('прошлое кормление: грудь — грудь; только смесь — бутылочка, смесь; ничего — грудь, молоко', () => {
    expect(defaultTab(null)).toEqual({ tab: 'breast', bottleKind: 'milk' });
    expect(defaultTab(f({ formulaMl: 60, endAt: t(11) }))).toEqual({ tab: 'bottle', bottleKind: 'formula' });
    expect(defaultTab(f({ leftSec: 600, milkMl: 30, endAt: t(11) }))).toEqual({ tab: 'breast', bottleKind: 'milk' });
    expect(defaultTab(f({ endAt: t(11) }))).toEqual({ tab: 'breast', bottleKind: 'milk' });
  });
  it('возврат к идущему: таймер идёт — грудь; только мл — бутылочка; пусто — как в прошлый раз', () => {
    const last = f({ formulaMl: 60, endAt: t(9) });
    expect(openTab(f({ breastSide: 'left', breastSince: t(10, 1), milkMl: 20 }), last)).toBe('breast');
    expect(openTab(f({ milkMl: 20 }), null)).toBe('bottle');
    expect(openTab(f({ rightSec: 40 }), last)).toBe('breast');
    expect(openTab(f(), last)).toBe('bottle');
  });
  it('«в прошлый раз последней была …» — сторона последнего законченного кормления грудью', () => {
    expect(lastSide(null)).toBeNull();
    expect(lastSide(f({ endAt: t(9), leftSec: 300, rightSec: 200, breastSide: 'right' }))).toBe('right');
    expect(lastSide(f({ endAt: t(9), formulaMl: 60 }))).toBeNull();
    expect(lastSide(f({ endAt: t(9), legacy: true, otherSec: 300 }))).toBeNull();
    // Засекли левую по ошибке, в итоге поправили: левая 0, правая 5 мин — последней была правая (ревью L1).
    expect(lastSide(f({ endAt: t(9), leftSec: 0, rightSec: 300, breastSide: 'left' }))).toBe('right');
  });
});

describe('подписи кормления', () => {
  it('мл бутылочки — сумма молока и смеси', () => {
    expect(bottleMl(f({ milkMl: 20, formulaMl: 15 }))).toBe(35);
  });
  it('идёт: «левая мм:сс · правая мм:сс · молоко N мл · смесь N мл», пусто — пустая строка', () => {
    expect(liveSummary(f(), t(11))).toBe('');
    expect(liveSummary(f({ leftSec: 252, rightSec: 60, milkMl: 20, formulaMl: 15 }), t(11))).toBe(
      'левая 04:12 · правая 01:00 · молоко 20 мл · смесь 15 мл'
    );
    expect(liveSummary(f({ legacy: true, otherSec: 252 }), t(11))).toBe('грудь 04:12');
  });
  it('в ленте и итоге: минуты сторон и мл', () => {
    const now = t(12);
    expect(feedingText(f({ leftSec: 7 * 60 + 40, rightSec: 300, formulaMl: 30 }), now)).toBe(
      'левая 7 мин · правая 5 мин · смесь 30 мл'
    );
    expect(feedingText(f({ rightSec: 20 }), now)).toBe('правая <1 мин');
    expect(feedingText(f({ legacy: true, otherSec: 720, milkMl: 45 }), now)).toBe('грудь 12 мин · молоко 45 мл');
    expect(feedingText(f(), now)).toBe('0 мл');
  });
});
