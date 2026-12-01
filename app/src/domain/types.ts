// Записи дневника. Время — Date в локальном поясе телефона; в Firestore хранится как Timestamp.

export type MedicineUnit = 'капли' | 'мл' | 'шт.';
export type DiaperKind = 'poop' | 'pee' | 'both';

interface EventBase {
  id: string;
}

export interface FeedingEvent extends EventBase {
  type: 'feeding';
  startAt: Date;
  /** null — кормление ещё идёт (видно на всех телефонах аккаунта). */
  endAt: Date | null;
  /** Мл из бутылочки. */
  ml: number;
  /** Что в бутылочке; нет поля (старые записи) — молоко. */
  bottleKind?: BottleKind;
  /** Накоплено секунд у груди (без идущего отрезка). */
  breastSec?: number;
  /** Таймер груди идёт с этого момента (часы телефона); null/нет — на паузе. */
  breastSince?: Date | null;
}

export type BottleKind = 'milk' | 'formula';

export interface MedicineEvent extends EventBase {
  type: 'medicine';
  startAt: Date;
  name: string;
  amount: number;
  unit: MedicineUnit;
}

export interface DiaperEvent extends EventBase {
  type: 'diaper';
  startAt: Date;
  kind: DiaperKind;
}

export type DiaryEvent = FeedingEvent | MedicineEvent | DiaperEvent;

export interface Medicine {
  id: string;
  name: string;
  usualAmount: number;
  unit: MedicineUnit;
}
