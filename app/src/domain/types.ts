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
  /** Мл молока и смеси из бутылочки — каждое своё число (BN-edits). */
  milkMl: number;
  formulaMl: number;
  /** Накоплено секунд у левой и правой груди (без идущего отрезка). */
  leftSec: number;
  rightSec: number;
  /** «Грудь без стороны» — время из записей до BN-edits. */
  otherSec: number;
  /** Сторона идущего отрезка, а на паузе — последняя запущенная; null — не запускали (или старая запись). */
  breastSide: BreastSide | null;
  /** Таймер груди идёт с этого момента (часы телефона); null — на паузе. */
  breastSince: Date | null;
  /** Запись в старом формате (поле ml): любая правка переписывает её целиком в новый. */
  legacy?: boolean;
}

export type BottleKind = 'milk' | 'formula';
export type BreastSide = 'left' | 'right';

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
