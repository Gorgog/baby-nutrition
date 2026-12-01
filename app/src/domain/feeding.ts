// Одно кормление = грудь и бутылочка в одной записи (BN-feeding, дизайн Б2). Таймер груди хранится в базе:
// накоплено секунд + момент запуска идущего отрезка — переживает перезапуск и виден на втором телефоне.
import { stopwatch } from './format';
import type { BottleKind, FeedingEvent } from './types';

export type FeedTab = 'breast' | 'bottle';

/** Предел правил базы: сутки у груди. */
export const BREAST_MAX_SEC = 86_400;

/** Секунды у груди на момент `now`: накопленное + идущий отрезок (не в минус, если часы телефонов расходятся). */
export function breastSecs(f: FeedingEvent, now: Date): number {
  const run = f.breastSince ? Math.max(0, Math.floor((now.getTime() - f.breastSince.getTime()) / 1000)) : 0;
  return Math.min(BREAST_MAX_SEC, (f.breastSec ?? 0) + run);
}

export const breastRunning = (f: FeedingEvent) => !!f.breastSince;

/** Стоп / уход с вкладки «Грудь»: идущее время — в накопленное. */
export function pauseBreast(f: FeedingEvent, now: Date) {
  return { breastSec: breastSecs(f, now), breastSince: null };
}

/** «Засечь время» / «Продолжить»: счёт идёт дальше от накопленного. */
export function resumeBreast(now: Date) {
  return { breastSince: now };
}

export const bottleKindOf = (f: FeedingEvent): BottleKind => f.bottleKind ?? 'milk';

/** Вкладка по умолчанию — то, чем кормили в прошлый раз: была грудь → грудь, иначе бутылочка. */
export function defaultTab(last: FeedingEvent | null): { tab: FeedTab; bottleKind: BottleKind } {
  if (!last) return { tab: 'breast', bottleKind: 'milk' };
  const breast = (last.breastSec ?? 0) > 0 || !!last.breastSince;
  return { tab: breast || last.ml === 0 ? 'breast' : 'bottle', bottleKind: bottleKindOf(last) };
}

/** Вкладка при возврате к идущему кормлению: по тому, что в нём уже внесено; ничего — как в прошлый раз. */
export function openTab(running: FeedingEvent, last: FeedingEvent | null): FeedTab {
  if (running.breastSince) return 'breast';
  const breast = (running.breastSec ?? 0) > 0;
  if (running.ml > 0 && !breast) return 'bottle';
  if (breast) return 'breast';
  return defaultTab(last).tab;
}

const KIND = { milk: 'молоко', formula: 'смесь' } as const;

/** Пока идёт: «грудь 04:12 · смесь 30 мл»; пусто — ''. */
export function liveSummary(f: FeedingEvent, now: Date): string {
  const s = breastSecs(f, now);
  return [s ? `грудь ${stopwatch(s)}` : '', f.ml ? `${KIND[bottleKindOf(f)]} ${f.ml} мл` : ''].filter(Boolean).join(' · ');
}

/** Лента и итог: «грудь 12 мин · смесь 30 мл»; ничего — «0 мл». */
export function feedingText(f: FeedingEvent, now: Date): string {
  const s = breastSecs(f, now);
  const breast = s ? (s < 60 ? 'грудь <1 мин' : `грудь ${Math.floor(s / 60)} мин`) : '';
  const bottle = f.ml ? `${KIND[bottleKindOf(f)]} ${f.ml} мл` : '';
  return [breast, bottle].filter(Boolean).join(' · ') || '0 мл';
}

export const bottleKindName = (k: BottleKind) => KIND[k];
