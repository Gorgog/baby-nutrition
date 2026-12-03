import { describe, expect, it } from 'vitest';
import { REMINDER_MAX_AHEAD_MS, reminderTooFar, shiftReminder } from './reminder';

// Правила Firestore принимают напоминание не дальше чем через 2 суток — экран должен сказать это сам,
// а не молча терять запись (2-й круг ревью BN-signup, MEDIUM-2).
describe('reminderTooFar', () => {
  const now = new Date(2026, 11, 1, 12, 0);
  it('через 3 ч и через 47 ч — можно', () => {
    expect(reminderTooFar(new Date(now.getTime() + 3 * 3600_000), now)).toBe(false);
    expect(reminderTooFar(new Date(now.getTime() + 47 * 3600_000), now)).toBe(false);
  });
  it('дальше запаса до границы правил — нельзя', () => {
    expect(reminderTooFar(new Date(now.getTime() + REMINDER_MAX_AHEAD_MS + 60_000), now)).toBe(true);
    expect(reminderTooFar(new Date(now.getTime() + 49 * 3600_000), now)).toBe(true);
  });
  it('запас меньше двух суток правил', () => {
    expect(REMINDER_MAX_AHEAD_MS).toBeLessThan(48 * 3600_000);
  });
});

// «+30 мин» / «+1 ч» на главной (BN-edits): сдвиг от срока, а прошедший срок — от «сейчас».
describe('shiftReminder', () => {
  const now = new Date(2026, 11, 1, 12, 0);
  const at = (h: number, m = 0) => new Date(2026, 11, 1, h, m);
  it('срок впереди — сдвиг от срока', () => {
    expect(shiftReminder(at(14), 30, now)).toEqual(at(14, 30));
    expect(shiftReminder(at(14), 60, now)).toEqual(at(15));
  });
  it('срок прошёл («пора кормить») — от «сейчас»', () => {
    expect(shiftReminder(at(11), 30, now)).toEqual(at(12, 30));
  });
  it('дальше границы правил — null, экран кнопку не даёт', () => {
    expect(shiftReminder(new Date(now.getTime() + REMINDER_MAX_AHEAD_MS - 10 * 60_000), 30, now)).toBeNull();
  });
});
