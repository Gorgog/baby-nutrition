// Записи дневника. Время — Date в локальном поясе телефона; в Firestore хранится как Timestamp.

export type MedicineUnit = 'капли' | 'мл' | 'шт.';
export type DiaperKind = 'poop' | 'pee' | 'both';

interface EventBase {
  id: string;
  createdBy: string;
}

export interface FeedingEvent extends EventBase {
  type: 'feeding';
  startAt: Date;
  /** null — кормление ещё идёт (видно обоим телефонам). */
  endAt: Date | null;
  ml: number;
}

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
