// Одно кормление = грудь и бутылочка в одной записи. Молоко и смесь — свои мл, у левой и правой груди своё время
// (BN-edits). Таймер хранится в базе: накоплено секунд по сторонам + сторона и момент запуска идущего отрезка —
// переживает перезапуск и виден на втором телефоне. Патчи ниже — по снимку телефона; устаревший снимок отклоняет база.
import { stopwatch } from './format';
import type { BottleKind, BreastSide, FeedingEvent } from './types';

export type FeedTab = 'breast' | 'bottle';
/** Сторона для счёта: 'other' — «грудь без стороны» из записей до BN-edits. */
export type Bank = BreastSide | 'other';

/** Предел правил базы: сутки у груди, 2 литра в бутылочке. */
export const BREAST_MAX_SEC = 86_400;
export const ML_MAX = 2000;

const FIELD = { left: 'leftSec', right: 'rightSec', other: 'otherSec' } as const;
const BANKS: Bank[] = ['left', 'right', 'other'];

/** Какая сторона сейчас идёт; старая идущая запись без стороны — 'other'. */
export function runningSide(f: FeedingEvent): Bank | null {
  return f.breastSince ? (f.breastSide ?? 'other') : null;
}

const banked = (f: FeedingEvent, s: Bank) => f[FIELD[s]];

/**
 * Секунды стороны на момент `now`: накопленное + идущий отрезок (не в минус, если часы телефонов расходятся).
 * Отрезок не идёт дальше конца кормления: запись могли закончить по старому снимку, не остановив таймер.
 */
export function sideSecs(f: FeedingEvent, side: Bank, now: Date): number {
  const until = f.endAt && f.endAt.getTime() < now.getTime() ? f.endAt : now;
  const run =
    f.breastSince && runningSide(f) === side ? Math.max(0, Math.floor((until.getTime() - f.breastSince.getTime()) / 1000)) : 0;
  return Math.min(BREAST_MAX_SEC, banked(f, side) + run);
}

/** Всего у груди — сумма сторон. */
export function breastSecs(f: FeedingEvent, now: Date): number {
  return BANKS.reduce((sum, s) => sum + sideSecs(f, s, now), 0);
}

export const breastRunning = (f: FeedingEvent) => !!f.breastSince;
export const bottleMl = (f: FeedingEvent) => f.milkMl + f.formulaMl;

/**
 * Старая запись целиком в новом формате; её идущий таймер встаёт на паузу в «грудь без стороны». На паузе
 * breastSince не шлём: запись по устаревшему снимку тогда не остановит таймер, запущенный вторым телефоном
 * (ревью BN-edits M1б).
 */
function legacyRewrite(f: FeedingEvent, now: Date): Record<string, unknown> {
  return {
    milkMl: f.milkMl,
    formulaMl: f.formulaMl,
    leftSec: f.leftSec,
    rightSec: f.rightSec,
    otherSec: sideSecs(f, 'other', now),
    ...(f.breastSince ? { breastSince: null } : {})
  };
}

/**
 * Снимок записи после своей записи — для следующей записи того же нажатия: две записи подряд по одному снимку
 * старой записи переписывали бы её целиком и затирали друг друга (ревью BN-edits M2).
 */
export function applyPatch(f: FeedingEvent, patch: Record<string, unknown> | null): FeedingEvent {
  if (!patch) return f;
  const next = { ...f, ...patch } as FeedingEvent;
  if ('milkMl' in patch) next.legacy = false;
  return next;
}
const rewritten = (f: FeedingEvent, now: Date): FeedingEvent => applyPatch(f, legacyRewrite(f, now));

/** Накопленное, как его видит телефон: база сверит его со своим и отклонит запись по чужому снимку. */
function banks(f: FeedingEvent, now: Date, stop: Bank | null) {
  const b: Record<string, number> = {
    leftSec: stop === 'left' ? sideSecs(f, 'left', now) : f.leftSec,
    rightSec: stop === 'right' ? sideSecs(f, 'right', now) : f.rightSec
  };
  if (f.otherSec || stop === 'other') b.otherSec = stop === 'other' ? sideSecs(f, 'other', now) : f.otherSec;
  return b;
}

/**
 * Нажатие стороны («Засечь» / «Продолжить» / смена на ходу) или «Стоп» по снимку телефона. null — писать нечего:
 * уже идёт эта сторона, уже пауза или кормление закончено. `endAt: null` — «кормление идёт»: по уже законченной
 * записи база такую запись отклонит (снять конец нельзя).
 */
export function breastIntent(f: FeedingEvent, cmd: BreastSide | 'stop', now: Date): Record<string, unknown> | null {
  if (f.endAt) return null;
  if (f.legacy) {
    const act = breastIntent(rewritten(f, now), cmd, now);
    if (!act && !f.breastSince) return null;
    return { ...legacyRewrite(f, now), ...act, endAt: null };
  }
  const run = runningSide(f);
  if (cmd === 'stop') return run ? { ...banks(f, now, run), breastSince: null, endAt: null } : null;
  if (run === cmd) return null;
  return { ...banks(f, now, run), breastSide: cmd, breastSince: now, endAt: null };
}

/** «Закончить»: конец кормления; идущая сторона останавливается этим же моментом. */
export function finishPatch(f: FeedingEvent, at: Date): Record<string, unknown> {
  if (f.legacy) return { ...legacyRewrite(f, at), endAt: at };
  const run = runningSide(f);
  return run ? { endAt: at, [FIELD[run]]: sideSecs(f, run, at), breastSince: null } : { endAt: at };
}

/** Мл молока или смеси — каждое своё поле. */
export function mlPatch(f: FeedingEvent, kind: BottleKind, ml: number, now: Date): Record<string, unknown> {
  const v = Math.max(0, Math.min(ML_MAX, Math.round(ml)));
  const field = kind === 'milk' ? 'milkMl' : 'formulaMl';
  return f.legacy ? { ...legacyRewrite(f, now), [field]: v } : { [field]: v };
}

/**
 * Правка минут стороны в законченном кормлении. Таймер, если ещё шёл (конец по устаревшему снимку), сначала
 * кладёт свой отрезок в накопленное своей стороны — правка другой стороны его не срезает (ревью BN-edits L3).
 */
export function breastEditPatch(f: FeedingEvent, side: Bank, sec: number, now: Date): Record<string, unknown> {
  const v = Math.max(0, Math.min(BREAST_MAX_SEC, Math.round(sec)));
  if (f.legacy) return { ...legacyRewrite(f, now), [FIELD[side]]: v };
  const run = runningSide(f);
  return run ? { [FIELD[run]]: sideSecs(f, run, now), [FIELD[side]]: v, breastSince: null } : { [FIELD[side]]: v };
}

const hadBreast = (f: FeedingEvent) => !!f.breastSince || f.leftSec + f.rightSec + f.otherSec > 0;

/** Вкладка по умолчанию — то, чем кормили в прошлый раз: была грудь → грудь, иначе бутылочка (больше чего — то и выбрано). */
export function defaultTab(last: FeedingEvent | null): { tab: FeedTab; bottleKind: BottleKind } {
  if (!last) return { tab: 'breast', bottleKind: 'milk' };
  const bottleKind: BottleKind = last.formulaMl > last.milkMl ? 'formula' : 'milk';
  return { tab: hadBreast(last) || bottleMl(last) === 0 ? 'breast' : 'bottle', bottleKind };
}

/** Вкладка при возврате к идущему кормлению: по тому, что в нём уже внесено; ничего — как в прошлый раз. */
export function openTab(running: FeedingEvent, last: FeedingEvent | null): FeedTab {
  if (hadBreast(running)) return 'breast';
  if (bottleMl(running) > 0) return 'bottle';
  return defaultTab(last).tab;
}

/** «В прошлый раз последней была …» — только факт, без совета (советы — со ссылкой на источник). */
export function lastSide(last: FeedingEvent | null): BreastSide | null {
  if (!last || last.leftSec + last.rightSec === 0) return null;
  // Сторону поправили до нуля (засекли по ошибке) — последней была другая (ревью BN-edits L1).
  if (last.breastSide && last[FIELD[last.breastSide]] > 0) return last.breastSide;
  if (last.leftSec > 0 && last.rightSec === 0) return 'left';
  if (last.rightSec > 0 && last.leftSec === 0) return 'right';
  return null;
}

const SIDE = { left: 'левая', right: 'правая', other: 'грудь' } as const;
const KIND = { milk: 'молоко', formula: 'смесь' } as const;

function parts(f: FeedingEvent, now: Date, time: (s: number) => string): string[] {
  const breast = (['left', 'right', 'other'] as Bank[])
    .map((s) => [s, sideSecs(f, s, now)] as const)
    .filter(([, sec]) => sec > 0)
    .map(([s, sec]) => `${SIDE[s]} ${time(sec)}`);
  const bottle = [f.milkMl ? `${KIND.milk} ${f.milkMl} мл` : '', f.formulaMl ? `${KIND.formula} ${f.formulaMl} мл` : ''];
  return [...breast, ...bottle].filter(Boolean);
}

/** Пока идёт: «левая 04:12 · правая 01:00 · смесь 30 мл»; пусто — ''. */
export function liveSummary(f: FeedingEvent, now: Date): string {
  return parts(f, now, stopwatch).join(' · ');
}

/** Лента и итог: «левая 7 мин · смесь 30 мл»; ничего — «0 мл». */
export function feedingText(f: FeedingEvent, now: Date): string {
  const min = (s: number) => (s < 60 ? '<1 мин' : `${Math.floor(s / 60)} мин`);
  return parts(f, now, min).join(' · ') || '0 мл';
}

export const bottleKindName = (k: BottleKind) => KIND[k];
export const sideName = (s: Bank) => SIDE[s];
