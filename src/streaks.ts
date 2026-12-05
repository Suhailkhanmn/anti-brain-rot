export type StreakLedger = { version: 1; days: string[] };
export type StreakSummary = { current: number; best: number; completedToday: boolean };

export function localDay(date: Date): string {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
}

function ordinal(day: string): number {
  const parts: RegExpMatchArray | null = /^(\d{4})-(\d{2})-(\d{2})$/.exec(day);
  if (!parts) throw new Error("A saved streak date is invalid.");
  const year: number = Number(parts[1]);
  const month: number = Number(parts[2]);
  const date: number = Number(parts[3]);
  const parsed: Date = new Date(Date.UTC(year, month - 1, date));
  if (year < 2000 || year > 2200 || parsed.getUTCFullYear() !== year || parsed.getUTCMonth() !== month - 1 || parsed.getUTCDate() !== date) throw new Error("A saved streak date is invalid.");
  return Math.floor(parsed.getTime() / 86400000);
}

export function parseStreak(raw: string | null): StreakLedger {
  if (raw === null) return { version: 1, days: [] };
  const value: unknown = JSON.parse(raw);
  if (!value || typeof value !== "object") throw new Error("Your saved streak couldn’t be read.");
  const ledger: Partial<StreakLedger> = value;
  if (ledger.version !== 1 || !Array.isArray(ledger.days) || ledger.days.some((day: unknown): boolean => typeof day !== "string")) throw new Error("Your saved streak has an unsupported format.");
  const days: string[] = ledger.days;
  days.forEach(ordinal);
  if (new Set(days).size !== days.length || days.some((day: string, index: number): boolean => index > 0 && day <= days[index - 1]!)) throw new Error("Your saved streak dates are out of order.");
  return { version: 1, days: [...days] };
}

export function recordDay(ledger: StreakLedger, day: string): StreakLedger {
  ordinal(day);
  return ledger.days.includes(day) ? ledger : { version: 1, days: [...ledger.days, day].sort() };
}

export function streakSummary(ledger: StreakLedger, today: string): StreakSummary {
  const todayIndex: number = ordinal(today);
  const dates: number[] = ledger.days.map(ordinal).filter((day: number): boolean => day <= todayIndex);
  let best: number = 0;
  let run: number = 0;
  let previous: number | null = null;
  for (const day of dates) {
    run = previous !== null && day === previous + 1 ? run + 1 : 1;
    best = Math.max(best, run);
    previous = day;
  }
  const completedToday: boolean = dates.includes(todayIndex);
  const current: number = previous !== null && previous >= todayIndex - 1 ? run : 0;
  return { current, best, completedToday };
}

export function recentDays(today: string): string[] {
  const end: number = ordinal(today);
  return Array.from({ length: 7 }, (_, index: number): string => new Date((end - 6 + index) * 86400000).toISOString().slice(0, 10));
}
