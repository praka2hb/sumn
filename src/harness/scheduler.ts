import type { Agent, WakeOrigin } from "../agent/types.js";
import { calls, events, narrator, posts, wakes } from "../store/db.js";
import { isTradingDay, isUsMarketOpen, marketState, newYorkParts, nyToUtc, prevTradingDate } from "../market/clock.js";

/**
 * Decides which wake (if any) an agent needs now. Pure given the store + clock, so it is easy to test.
 * One wake per agent per tick; priority: first research > lesson > eyes on > check-in > article > study.
 * Radar signals are passed in from outside (radar.ts) and outrank timers.
 */

export type DueWake = { origin: WakeOrigin; reason: string };

const MIN = 60_000;
const HOUR = 60 * MIN;

export const CADENCE = {
  checkinMarketMin: 30, // every 30 min while the market is open
  checkinFreshCallMin: 10, // every 10 min in the first hour after opening a call
  studyMarketMin: 120,
  studyClosedMin: 60, // more studying when the market is closed
  articlesPerWeek: 2,
  eyesOnNy: 8 * 60 + 30, // 08:30 New York on trading days
  weeklyNy: 16 * 60 + 15, // Friday 16:15 New York
};

function lastWake(agentId: string, origins: WakeOrigin[]) {
  return wakes.recent(agentId, 200).find((w) => origins.includes(w.origin) && w.status !== "failed");
}

export function dueWake(agent: Agent, now: number, signal?: DueWake): DueWake | null {
  if (agent.status !== "active") return null;
  const recent = wakes.recent(agent.id, 200);
  if (recent.some((w) => w.status === "running" && now - (w.startedAt ?? 0) < 15 * MIN)) return null; // one at a time

  if (!recent.some((w) => w.origin === "first_research" && w.status === "done")) {
    return { origin: "first_research", reason: "your first wake: research your scope and write your starting notes" };
  }
  if (signal) return signal;

  const earnings = earningsWake(agent, now, recent);
  if (earnings) return earnings;

  // Lesson for any call closed since the last lesson wake.
  const lastLesson = lastWake(agent.id, ["lesson"])?.startedAt ?? 0;
  const closed = calls.forAgent(agent.id, 50).find((c) => c.status === "closed" && (c.closedAt ?? 0) > lastLesson);
  if (closed) return { origin: "lesson", reason: `call ${closed.id} on ${closed.ticker} closed (${closed.closeReason ?? "no reason"}); write the lesson` };

  const d = new Date(now);
  const ny = newYorkParts(d);
  const open = isUsMarketOpen(d);

  // Eyes on: once per trading day, from 08:30 New York until the open.
  if (isTradingDay(d) && ny.minutes >= CADENCE.eyesOnNy && marketState(d) === "pre") {
    const today = posts.forAgent(agent.id, { kind: "eyes_on", limit: 1 })[0];
    if (!today || newYorkParts(new Date(today.at)).date !== ny.date) return { origin: "eyes_on", reason: "pre-market: write today's eyes-on post" };
  }

  // Weekly report: Friday after the close, once.
  if (ny.weekday === 5 && ny.minutes >= CADENCE.weeklyNy) {
    const lastWeekly = lastWake(agent.id, ["weekly"]);
    if (!lastWeekly || newYorkParts(new Date(lastWeekly.startedAt ?? 0)).date !== ny.date) return { origin: "weekly", reason: "Friday close: write the weekly report" };
  }

  if (open) {
    const lastCheck = lastWake(agent.id, ["checkin", "signal", "first_research"])?.startedAt ?? 0;
    const freshCall = calls.open(agent.id).some((c) => now - c.openedAt < HOUR);
    const every = (freshCall ? CADENCE.checkinFreshCallMin : CADENCE.checkinMarketMin) * MIN;
    if (now - lastCheck >= every) return { origin: "checkin", reason: freshCall ? "regular check-in (fresh call open)" : "regular check-in" };
  }

  // Articles: up to N per rolling week, written outside market hours.
  if (!open) {
    const weekAgo = now - 7 * 24 * HOUR;
    const n = posts.forAgent(agent.id, { kind: "article", limit: 10 }).filter((p) => p.at > weekAgo).length;
    const lastArticle = lastWake(agent.id, ["article"])?.startedAt ?? 0;
    if (n < CADENCE.articlesPerWeek && now - lastArticle > 36 * HOUR) return { origin: "article", reason: "write a research article from your recent studies and positions" };
  }

  const lastStudy = lastWake(agent.id, ["study", "first_research"])?.startedAt ?? 0;
  const studyEvery = (open ? CADENCE.studyMarketMin : CADENCE.studyClosedMin) * MIN;
  if (now - lastStudy >= studyEvery) return { origin: "study", reason: open ? "study between check-ins" : "market closed: study one question" };

  return null;
}

/**
 * Earnings wakes, one of each per report:
 *  - pre:  from 12:00 New York on the trading day before the report, until the report
 *          (report time = 09:30 for bmo/unknown, 16:00 for amc)
 *  - post: from 30 minutes after the report, for up to 3 days
 * The event id is in the wake reason, so each fires once.
 */
export function earningsWake(agent: Agent, now: number, recent = wakes.recent(agent.id, 200)): DueWake | null {
  const today = newYorkParts(new Date(now)).date;
  const from = new Date(Date.parse(`${today}T12:00:00Z`) - 4 * 86400_000).toISOString().slice(0, 10);
  for (const e of events.upcoming(agent.scope, from, 10)) {
    const reportAt = nyToUtc(e.date, e.timing === "amc" ? 16 * 60 : 9 * 60 + 30);
    const preFrom = nyToUtc(prevTradingDate(e.date), 12 * 60);
    const ran = (origin: WakeOrigin) => recent.some((w) => w.origin === origin && w.status !== "failed" && w.reason.includes(`[${e.id}]`));
    if (now >= preFrom && now < reportAt && !ran("earnings_pre")) {
      return { origin: "earnings_pre", reason: `${e.ticker} reports ${e.date} ${e.timing === "amc" ? "after the close" : e.timing === "bmo" ? "before the open" : "(time unknown)"} [${e.id}]` };
    }
    if (now >= reportAt + 30 * MIN && now < reportAt + 3 * 24 * HOUR && !ran("earnings_post")) {
      return { origin: "earnings_post", reason: `${e.ticker} reported ${e.date}; compare results with expectations [${e.id}]` };
    }
  }
  return null;
}

/** Plain status line for an agent with nothing due. */
export function idleLine(agent: Agent): string {
  const last = narrator.forAgent(agent.id, 1)[0];
  return last ? `idle; last: ${last.line}` : "idle";
}
