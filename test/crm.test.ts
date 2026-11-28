import { describe, expect, it } from "vitest";
import {
  cleanDomain,
  clientQuiet,
  columnSum,
  companyDomain,
  forecast,
  nameFromDomain,
  parseMoney,
  staleness,
  taskBucket,
  timeInStage,
  winRate,
  type StageLike,
} from "../src/lib/crm/rules";
import { leadTitle, readLead } from "../src/lib/crm/forms";
import { guessColumns, toImportRows } from "../src/lib/crm/import";

const DAY = 86_400_000;
const stages = new Map<string, StageLike>([
  ["lead", { id: "lead", kind: "open", probability: 10, rotDays: 14 }],
  ["prop", { id: "prop", kind: "open", probability: 50, rotDays: 0 }],
  ["won", { id: "won", kind: "won", probability: 100, rotDays: 0 }],
  ["lost", { id: "lost", kind: "lost", probability: 0, rotDays: 0 }],
]);

describe("crm money", () => {
  it("parses what people type", () => {
    expect(parseMoney("12 500,50")).toBe(1_250_050);
    expect(parseMoney("12,500.50")).toBe(1_250_050);
    expect(parseMoney("12.500")).toBe(1_250_000);
    expect(parseMoney("€ 900")).toBe(90_000);
    expect(parseMoney("abc")).toBeNull();
  });
  it("sums a column with its weight", () => {
    expect(columnSum([{ value: 1000 }, { value: 3000 }], { probability: 25 })).toEqual({ count: 2, total: 4000, weighted: 1000 });
  });
});

describe("crm deals", () => {
  const base = { stageId: "lead", value: 0, stageChangedAt: 0 };
  it("marks open deals stale past the stage's limit", () => {
    expect(staleness(base, stages.get("lead")!, 14 * DAY)).toEqual({ days: 14, stale: true });
    expect(staleness({ ...base, updatedAt: 5 * DAY }, stages.get("lead")!, 14 * DAY).stale).toBe(false);
    expect(staleness(base, stages.get("won")!, 99 * DAY).stale).toBe(false);
  });
  it("forecasts open deals by month", () => {
    const f = forecast(
      [
        { ...base, value: 1000, expectedClose: "2026-12-10" },
        { ...base, stageId: "prop", value: 2000, expectedClose: "2026-12-20" },
        { ...base, stageId: "won", value: 5000, expectedClose: "2026-12-01" },
        { ...base, value: 300 },
      ],
      stages,
    );
    expect(f).toEqual([
      { month: "2026-12", total: 3000, weighted: 1100, count: 2 },
      { month: "", total: 300, weighted: 30, count: 1 },
    ]);
  });
  it("counts the win rate of closed deals", () => {
    const r = winRate(
      [
        { ...base, stageId: "won", value: 500, closedAt: 10 },
        { ...base, stageId: "lost", closedAt: 10 },
        { ...base, stageId: "lost", closedAt: 1 },
      ],
      stages,
      5,
    );
    expect(r).toEqual({ won: 1, lost: 1, wonValue: 500, rate: 0.5 });
    expect(winRate([], stages).rate).toBeNull();
  });
  it("averages days in each stage", () => {
    const t = timeInStage(
      [
        { dealId: "a", from: null, to: "lead", at: 0 },
        { dealId: "a", from: "lead", to: "prop", at: 4 * DAY },
        { dealId: "b", from: null, to: "lead", at: 0 },
        { dealId: "b", from: "lead", to: "prop", at: 2 * DAY },
      ],
      6 * DAY,
    );
    expect(t.get("lead")).toBe(3);
    expect(t.get("prop")).toBe(3);
  });
  it("tells when a client went quiet", () => {
    expect(clientQuiet(0, 10 * DAY)).toBe(true);
    expect(clientQuiet(null, 99 * DAY)).toBe(false);
  });
});

describe("crm companies", () => {
  it("reads a company's domain from an address", () => {
    expect(companyDomain("Anna@Brightloop.io")).toBe("brightloop.io");
    expect(companyDomain("x@gmail.com")).toBeNull();
    expect(companyDomain("nope")).toBeNull();
  });
  it("guesses names and cleans domains", () => {
    expect(nameFromDomain("acme-studio.co.uk")).toBe("Acme Studio");
    expect(nameFromDomain("brightloop.io")).toBe("Brightloop");
    expect(cleanDomain("https://www.Acme.com/about")).toBe("acme.com");
  });
});

describe("crm tasks", () => {
  it("buckets tasks by due date", () => {
    const now = 10 * DAY + 3_600_000;
    expect(taskBucket(9 * DAY, now)).toBe("overdue");
    expect(taskBucket(10 * DAY + 5, now)).toBe("today");
    expect(taskBucket(13 * DAY, now)).toBe("week");
    expect(taskBucket(30 * DAY, now)).toBe("later");
    expect(taskBucket(null, now)).toBe("none");
  });
});

describe("crm lead forms", () => {
  const fd = (o: Record<string, string>) => {
    const f = new FormData();
    for (const [k, v] of Object.entries(o)) f.set(k, v);
    return f;
  };
  it("reads a lead and refuses bad ones", () => {
    expect(readLead(fd({ email: " Ann@Acme.io ", company: "Acme" }))).toEqual({ lead: { name: "", email: "ann@acme.io", company: "Acme", phone: "", message: "" } });
    expect(readLead(fd({ email: "nope" }))).toEqual({ error: "email" });
    expect(readLead(fd({ email: "a@b.io", website: "spam.biz" }))).toEqual({ error: "bot" });
  });
  it("names the deal after the company, then the person", () => {
    expect(leadTitle({ name: "Ann", email: "a@b.io", company: "", phone: "", message: "" })).toBe("Ann");
  });
});

describe("crm csv import", () => {
  it("guesses columns and reads rows", () => {
    const cols = guessColumns(["Deal Title", "Value", "Organization", "Person - Email", "Expected close date", "Stage"]);
    expect(cols).toMatchObject({ title: 0, value: 1, company: 2, email: 3, expectedClose: 4, stage: 5 });
    expect(toImportRows([["Big one", "1 200,50", "Acme", "a@acme.io", "31.12.2026", "Proposal"], ["", "", "", "", "", ""]], cols)).toEqual([
      { title: "Big one", value: 120050, stage: "Proposal", owner: undefined, company: "Acme", email: "a@acme.io", name: undefined, expectedClose: "2026-12-31", note: undefined },
    ]);
  });
});
