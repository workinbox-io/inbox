/**
 * When to remind a client's owner (pure; lib/server/crm/reminders.ts sends them): no contact for N days, a date on the
 * card coming up (once a year for yearly ones), documents still missing M days after they were asked for. Each
 * reminder has a key that names its period, so it goes out once and comes back only when a new period starts.
 */
const DAY = 86_400_000;
const iso = (ms: number) => new Date(ms).toISOString().slice(0, 10);
const dayMs = (d: string) => Date.parse(`${d}T00:00:00Z`);

export type ReminderReason = "quiet" | "date" | "docs" | "task";
export interface Reminder {
  key: string;
  reason: ReminderReason;
  contactId: string | null;
  /** Client or deal name. */
  title: string;
  /** Plain detail: "No contact for 34 days", "Contract ends on 2026-12-01". */
  detail: string;
  href: string;
  email?: string;
}

/** Days since the last contact (or since the client was added) and when the next follow-up falls due. */
export function followUp(lastContactAt: number | null, createdAt: number, everyDays: number, now: number) {
  const since = lastContactAt ?? createdAt;
  const dueAt = since + everyDays * DAY;
  return { days: Math.floor((now - since) / DAY), dueAt, due: everyDays > 0 && now >= dueAt };
}

/** The date's next occurrence on or after `today` (a yearly date moves to this or next year; Feb 29 → Feb 28). */
export function nextOccurrence(date: string, yearly: boolean, today: string) {
  if (!yearly) return date;
  const [, m, d] = date.split("-");
  const year = Number(today.slice(0, 4));
  const on = (y: number) => {
    const day = m === "02" && d === "29" && new Date(Date.UTC(y, 1, 29)).getUTCMonth() !== 1 ? "28" : d;
    return `${y}-${m}-${day}`;
  };
  return on(year) >= today ? on(year) : on(year + 1);
}

/** A card date is due from `remindDays` before it until the day itself. */
export function dateDue(date: string, yearly: boolean, remindDays: number, today: string) {
  const occurs = nextOccurrence(date, yearly, today);
  const daysLeft = Math.round((dayMs(occurs) - dayMs(today)) / DAY);
  return { occurs, daysLeft, due: daysLeft >= 0 && daysLeft <= remindDays };
}

export const docsOverdue = (requestedAt: number, receivedAt: number | null, days: number, now: number) => receivedAt == null && days > 0 && now - requestedAt >= days * DAY;

/** Keys: a follow-up's period is its due day (a new contact moves it), a date's is its occurrence, documents' the week. */
export const reminderKey = {
  quiet: (contactId: string, dueAt: number) => `${contactId}:quiet:${iso(dueAt)}`,
  date: (dateId: string, occurs: string) => `${dateId}:date:${occurs}`,
  docs: (contactId: string, now: number) => `${contactId}:docs:${Math.floor(now / (7 * DAY))}`,
  task: (taskId: string, dueAt: number) => `${taskId}:task:${dueAt}`,
};

export const todayIso = (now: number) => iso(now);
