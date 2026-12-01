import { describe, expect, it } from 'vitest';
import { REMINDER_MAX_AHEAD_MS, reminderTooFar } from './reminder';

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
