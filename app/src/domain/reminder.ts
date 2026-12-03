// Границы срока напоминания. Правила Firestore принимают dueAt не дальше чем через 2 суток (защита очереди
// функции при открытой регистрации) — экран проверяет сам и говорит об этом, с запасом в час на часы телефона.
export const REMINDER_MAX_AHEAD_MS = 47 * 3600_000;

export function reminderTooFar(at: Date, now: Date): boolean {
  return at.getTime() - now.getTime() > REMINDER_MAX_AHEAD_MS;
}

/** «+30 мин» / «+1 ч» на главной (BN-edits): сдвиг от срока, прошедший срок — от «сейчас»; дальше границы — null. */
export function shiftReminder(dueAt: Date, minutes: number, now: Date): Date | null {
  const at = new Date(Math.max(dueAt.getTime(), now.getTime()) + minutes * 60_000);
  return reminderTooFar(at, now) ? null : at;
}
