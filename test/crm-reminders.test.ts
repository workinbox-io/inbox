import { describe, expect, it } from "vitest";
import { dateDue, docsOverdue, followUp, nextOccurrence, reminderKey } from "../src/lib/crm/reminders";

const DAY = 86_400_000;
const at = (d: string) => Date.parse(`${d}T12:00:00Z`);

describe("crm reminders", () => {
  it("is due after N days without contact, counted from the last contact or the start", () => {
    expect(followUp(at("2026-01-01"), 0, 30, at("2026-01-31"))).toMatchObject({ days: 30, due: true });
    expect(followUp(at("2026-01-10"), 0, 30, at("2026-01-31")).due).toBe(false);
    expect(followUp(null, at("2026-01-01"), 30, at("2026-01-15")).due).toBe(false);
    expect(followUp(null, 0, 0, at("2026-01-15")).due).toBe(false);
  });
  it("moves yearly dates to their next occurrence", () => {
    expect(nextOccurrence("1990-05-04", true, "2026-03-01")).toBe("2026-05-04");
    expect(nextOccurrence("1990-01-04", true, "2026-03-01")).toBe("2027-01-04");
    expect(nextOccurrence("2024-02-29", true, "2026-01-01")).toBe("2026-02-28");
    expect(nextOccurrence("2026-01-04", false, "2026-03-01")).toBe("2026-01-04");
  });
  it("reminds about a date from N days before until the day", () => {
    expect(dateDue("2026-12-10", false, 7, "2026-12-03")).toEqual({ occurs: "2026-12-10", daysLeft: 7, due: true });
    expect(dateDue("2026-12-10", false, 7, "2026-12-02").due).toBe(false);
    expect(dateDue("2026-12-10", false, 7, "2026-12-11").due).toBe(false);
  });
  it("flags documents still missing after M days", () => {
    expect(docsOverdue(0, null, 7, 7 * DAY)).toBe(true);
    expect(docsOverdue(0, 5, 7, 9 * DAY)).toBe(false);
    expect(docsOverdue(0, null, 7, 6 * DAY)).toBe(false);
  });
  it("keys a follow-up by its due day, so a new contact starts a new one", () => {
    expect(reminderKey.quiet("c1", at("2026-01-31"))).toBe("c1:quiet:2026-01-31");
    expect(reminderKey.docs("c1", 0)).toBe(reminderKey.docs("c1", 6 * DAY));
  });
});
