// Возраст малыша от даты и времени рождения. Период новорождённости — первые 28 дней жизни (ВОЗ:
// https://www.who.int/health-topics/newborn-health — «the first 28 days of life»).

export interface BabyAge {
  /** Полных суток и остаток часов. */
  days: number;
  hours: number;
  totalHours: number;
  totalMinutes: number;
  /** Полных недель и остаток дней. */
  weeks: number;
  weekDays: number;
  /** Полных календарных месяцев и остаток дней. */
  months: number;
  monthDays: number;
  years: number;
  /** Какой по счёту день жизни идёт (первый день — 1). */
  dayOfLife: number;
  neonatal: boolean;
}

const MIN = 60_000;
const DAY = 24 * 60 * MIN;
export const NEONATAL_DAYS = 28;

function addMonths(d: Date, n: number): Date {
  const r = new Date(d);
  const day = r.getDate();
  r.setDate(1);
  r.setMonth(r.getMonth() + n);
  const last = new Date(r.getFullYear(), r.getMonth() + 1, 0).getDate();
  r.setDate(Math.min(day, last));
  return r;
}

export function babyAge(birth: Date, now: Date): BabyAge {
  const ms = Math.max(0, now.getTime() - birth.getTime());
  const totalMinutes = Math.floor(ms / MIN);
  const totalHours = Math.floor(totalMinutes / 60);
  const days = Math.floor(ms / DAY);

  let months = (now.getFullYear() - birth.getFullYear()) * 12 + (now.getMonth() - birth.getMonth());
  if (months < 0 || ms === 0) months = 0;
  while (months > 0 && addMonths(birth, months).getTime() > now.getTime()) months--;
  const monthStart = addMonths(birth, months);
  const monthDays = Math.max(0, Math.floor((now.getTime() - monthStart.getTime()) / DAY));

  const dayOfLife = days + 1;
  return {
    days,
    hours: totalHours - days * 24,
    totalHours,
    totalMinutes,
    weeks: Math.floor(days / 7),
    weekDays: days % 7,
    months,
    monthDays,
    years: Math.floor(months / 12),
    dayOfLife,
    neonatal: dayOfLife <= NEONATAL_DAYS
  };
}

/** Русское склонение: plural(23, ['день', 'дня', 'дней']) → 'дня'. */
export function plural(n: number, forms: readonly [string, string, string]): string {
  const a = Math.abs(n) % 100;
  const b = a % 10;
  if (a > 10 && a < 20) return forms[2];
  if (b === 1) return forms[0];
  if (b >= 2 && b <= 4) return forms[1];
  return forms[2];
}

/** Подпись периода на экране возраста: первые 28 дней, до года, старше года (ревью L3 — не «грудной» после года). */
export function agePeriod(a: BabyAge): string {
  if (a.neonatal) return 'Новорождённый';
  return a.years < 1 ? 'Грудной возраст' : 'Старше года';
}
