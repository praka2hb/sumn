/**
 * US equity market clock (NYSE regular session, 09:30-16:00 New York time).
 * Holidays and early closes are listed for 2026-2027; extend the tables each year.
 */

const HOLIDAYS = new Set([
  // 2026
  "2026-01-01", "2026-01-19", "2026-02-16", "2026-04-03", "2026-05-25", "2026-06-19",
  "2026-07-03", "2026-09-07", "2026-11-26", "2026-12-25",
  // 2027
  "2027-01-01", "2027-01-18", "2027-02-15", "2027-03-26", "2027-05-31", "2027-06-18",
  "2027-07-05", "2027-09-06", "2027-11-25", "2027-12-24",
]);

/** Days the market closes at 13:00 New York time. */
const EARLY_CLOSE = new Set(["2026-11-27", "2026-12-24", "2027-11-26"]);

const OPEN_MIN = 9 * 60 + 30;
const CLOSE_MIN = 16 * 60;
const EARLY_CLOSE_MIN = 13 * 60;

export function newYorkParts(d: Date): { date: string; minutes: number; weekday: number } {
  const f = new Intl.DateTimeFormat("en-US", {
    timeZone: "America/New_York",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    weekday: "short",
    hourCycle: "h23",
  });
  const p = Object.fromEntries(f.formatToParts(d).map((x) => [x.type, x.value]));
  const weekday = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"].indexOf(p.weekday);
  return { date: `${p.year}-${p.month}-${p.day}`, minutes: Number(p.hour) * 60 + Number(p.minute), weekday };
}

export function isTradingDay(d: Date): boolean {
  const { date, weekday } = newYorkParts(d);
  return weekday >= 1 && weekday <= 5 && !HOLIDAYS.has(date);
}

export function isUsMarketOpen(d: Date): boolean {
  if (!isTradingDay(d)) return false;
  const { date, minutes } = newYorkParts(d);
  const close = EARLY_CLOSE.has(date) ? EARLY_CLOSE_MIN : CLOSE_MIN;
  return minutes >= OPEN_MIN && minutes < close;
}

export type MarketState = "open" | "pre" | "post" | "closed";

export function marketState(d: Date): MarketState {
  if (!isTradingDay(d)) return "closed";
  const { date, minutes } = newYorkParts(d);
  const close = EARLY_CLOSE.has(date) ? EARLY_CLOSE_MIN : CLOSE_MIN;
  if (minutes < 4 * 60) return "closed";
  if (minutes < OPEN_MIN) return "pre";
  if (minutes < close) return "open";
  if (minutes < 20 * 60) return "post";
  return "closed";
}

/** UTC ms for a New York wall-clock time (date YYYY-MM-DD, minutes after midnight). Handles DST. */
export function nyToUtc(date: string, minutes: number): number {
  const guess = Date.parse(`${date}T00:00:00Z`) + minutes * 60_000 + 5 * 3600_000; // EST guess
  for (const offsetH of [5, 4]) {
    const t = Date.parse(`${date}T00:00:00Z`) + minutes * 60_000 + offsetH * 3600_000;
    const p = newYorkParts(new Date(t));
    if (p.date === date && p.minutes === minutes) return t;
  }
  return guess;
}

/** The trading day before `date` (YYYY-MM-DD). */
export function prevTradingDate(date: string): string {
  let t = Date.parse(`${date}T17:00:00Z`);
  for (let i = 0; i < 10; i++) {
    t -= 86400_000;
    if (isTradingDay(new Date(t))) return newYorkParts(new Date(t)).date;
  }
  return date;
}
