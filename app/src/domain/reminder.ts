// Границы срока напоминания. Правила Firestore принимают dueAt не дальше чем через 2 суток (защита очереди
// функции при открытой регистрации) — экран проверяет сам и говорит об этом, с запасом в час на часы телефона.
export const REMINDER_MAX_AHEAD_MS = 47 * 3600_000;

export function reminderTooFar(at: Date, now: Date): boolean {
  return at.getTime() - now.getTime() > REMINDER_MAX_AHEAD_MS;
}
