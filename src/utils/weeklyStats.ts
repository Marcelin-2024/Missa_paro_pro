export interface WeekDayBucket {
  dateKey: string;
  shortDay: 'Lun' | 'Mar' | 'Mer' | 'Jeu' | 'Ven' | 'Sam' | 'Dim';
  fullDay: string;
  count: number;
  amount: number;
  sharePct: number;
  barHeightBucket: number;
}

export interface CurrentWeekSummary {
  weekStartIso: string;
  weekEndIso: string;
  totalCount: number;
  totalAmount: number;
  days: WeekDayBucket[];
}

const WEEK_DAYS: Array<{ shortDay: WeekDayBucket['shortDay']; fullDay: string }> = [
  { shortDay: 'Lun', fullDay: 'Lundi' },
  { shortDay: 'Mar', fullDay: 'Mardi' },
  { shortDay: 'Mer', fullDay: 'Mercredi' },
  { shortDay: 'Jeu', fullDay: 'Jeudi' },
  { shortDay: 'Ven', fullDay: 'Vendredi' },
  { shortDay: 'Sam', fullDay: 'Samedi' },
  { shortDay: 'Dim', fullDay: 'Dimanche' },
];

export function toHeightBucket5(value: number, maxVal: number): number {
  if (maxVal <= 0 || value <= 0) return 0;
  const pct = Math.round((value / maxVal) * 100);
  return Math.max(10, Math.min(100, Math.round(pct / 5) * 5));
}

export function getCurrentWeekDateRange(referenceDate: Date = new Date()): {
  weekStartIso: string;
  weekEndIso: string;
  dayKeys: string[];
} {
  // Côte d'Ivoire runs on UTC+0 (Africa/Abidjan)
  const utcDay = referenceDate.getUTCDay(); // 0=Sun, 1=Mon, ... 6=Sat
  const offsetFromMonday = utcDay === 0 ? -6 : 1 - utcDay;
  const monday = new Date(
    Date.UTC(
      referenceDate.getUTCFullYear(),
      referenceDate.getUTCMonth(),
      referenceDate.getUTCDate() + offsetFromMonday
    )
  );

  const dayKeys: string[] = [];
  for (let i = 0; i < 7; i += 1) {
    const dt = new Date(monday.getTime() + i * 86_400_000);
    dayKeys.push(dt.toISOString().slice(0, 10));
  }

  return {
    weekStartIso: dayKeys[0],
    weekEndIso: dayKeys[6],
    dayKeys,
  };
}

export function buildCurrentWeekBuckets<T>(
  items: T[],
  getDateIso: (item: T) => string | null | undefined,
  getAmount?: (item: T) => number
): CurrentWeekSummary {
  const { weekStartIso, weekEndIso, dayKeys } = getCurrentWeekDateRange();
  const counts = new Map<string, { count: number; amount: number }>();
  for (const key of dayKeys) {
    counts.set(key, { count: 0, amount: 0 });
  }

  for (const item of items) {
    const raw = getDateIso(item);
    if (!raw) continue;
    const key = String(raw).slice(0, 10);
    const bucket = counts.get(key);
    if (!bucket) continue;
    bucket.count += 1;
    if (getAmount) {
      bucket.amount += getAmount(item) || 0;
    }
  }

  const totalCount = Array.from(counts.values()).reduce((sum, b) => sum + b.count, 0);
  const totalAmount = Array.from(counts.values()).reduce((sum, b) => sum + b.amount, 0);
  const maxDayCount = Array.from(counts.values()).reduce((max, b) => Math.max(max, b.count), 0);

  const days: WeekDayBucket[] = dayKeys.map((dateKey, idx) => {
    const bucket = counts.get(dateKey) ?? { count: 0, amount: 0 };
    const meta = WEEK_DAYS[idx];
    return {
      dateKey,
      shortDay: meta.shortDay,
      fullDay: meta.fullDay,
      count: bucket.count,
      amount: bucket.amount,
      sharePct: totalCount > 0 ? Math.round((bucket.count / totalCount) * 100) : 0,
      barHeightBucket: toHeightBucket5(bucket.count, maxDayCount),
    };
  });

  return {
    weekStartIso,
    weekEndIso,
    totalCount,
    totalAmount,
    days,
  };
}

export function getShortWeekdayFr(dateKey: string): string {
  const dt = new Date(`${dateKey}T12:00:00Z`);
  if (Number.isNaN(dt.getTime())) return dateKey.slice(5);
  const idx = dt.getUTCDay() === 0 ? 6 : dt.getUTCDay() - 1;
  return WEEK_DAYS[idx]?.shortDay ?? dateKey.slice(5);
}
