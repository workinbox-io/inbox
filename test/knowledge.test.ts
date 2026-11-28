import { describe, expect, it } from "vitest";
import { chunkText, cleanText, excerpt, joinHyphenated, NO_ANSWER, parseAnswer, parseClassification } from "@/lib/knowledge/rules";

describe("chunkText", () => {
  it("returns nothing for empty text", () => {
    expect(chunkText("  \n\n ")).toEqual([]);
  });

  it("keeps short text in one chunk", () => {
    expect(chunkText("First paragraph.\n\nSecond one.")).toEqual(["First paragraph.\n\nSecond one."]);
  });

  it("splits at paragraphs, stays near the size and overlaps", () => {
    const paras = Array.from({ length: 20 }, (_, i) => `Paragraph ${i} ` + "x".repeat(200));
    const chunks = chunkText(paras.join("\n\n"), 1000, 100);
    expect(chunks.length).toBeGreaterThan(3);
    for (const c of chunks) expect(c.length).toBeLessThanOrEqual(1000);
    // Each chunk starts with the end of the one before.
    expect(chunks[1]!.startsWith(chunks[0]!.slice(-100))).toBe(true);
    // Nothing is lost.
    for (const p of paras) expect(chunks.some((c) => c.includes(p))).toBe(true);
  });

  it("cuts a paragraph longer than a chunk into windows", () => {
    const chunks = chunkText("y".repeat(5000), 1000, 200);
    expect(chunks.length).toBeGreaterThanOrEqual(5);
    expect(chunks.every((c) => c.length <= 1000)).toBe(true);
  });
});

describe("cleanText", () => {
  it("drops control characters and half surrogate pairs, keeps whole ones", () => {
    expect(cleanText("a\u0000b\uDC67c\uD835d 𝑧 ł")).toBe("abcd 𝑧 ł");
  });

  it("never leaves a split surrogate pair at a chunk edge", () => {
    const chunks = chunkText("𝑧".repeat(3000), 1000, 200);
    for (const c of chunks) expect(cleanText(c)).toBe(c);
    expect(chunks.length).toBeGreaterThan(1);
  });
});

describe("joinHyphenated and excerpt", () => {
  it("joins words split across lines, keeps real dashes", () => {
    expect(joinHyphenated("nie mniej- szą niż\nbiało-czerwony, ZL I - ZL V, zabie-\n gowe")).toBe("nie mniejszą niż\nbiało-czerwony, ZL I - ZL V, zabiegowe");
  });

  it("starts at a whole word and drops markdown", () => {
    expect(excerpt("ona między największą ## **) Wymagania")).toBe("między największą ) Wymagania");
    expect(excerpt("Wysokość pokoi")).toBe("Wysokość pokoi");
    expect(excerpt("słowo ".repeat(100), 30)).toBe("słowo słowo słowo słowo słowo…");
  });
});

describe("parseAnswer", () => {
  it("treats the marker, an empty reply and an answer without citations as no answer", () => {
    expect(parseAnswer(NO_ANSWER, 3)).toBeNull();
    expect(parseAnswer(`${NO_ANSWER}.`, 3)).toBeNull();
    expect(parseAnswer("", 3)).toBeNull();
    expect(parseAnswer(undefined, 3)).toBeNull();
    expect(parseAnswer("Paris is the capital of France.", 3)).toBeNull();
  });

  it("returns the cited fragments in order, once, within range", () => {
    expect(parseAnswer("Leave is 26 days [2], see also [1] and [2] and [9].", 3)).toEqual({ text: "Leave is 26 days [2], see also [1] and [2] and [9].", cited: [2, 1] });
  });
});

describe("parseClassification", () => {
  it("reads JSON inside prose or a code fence", () => {
    const raw = 'Here:\n```json\n{"category":"HR","summary":" Leave policy. ","tags":["Leave","leave","holidays"]}\n```';
    expect(parseClassification(raw)).toEqual({ category: "hr", summary: "Leave policy.", tags: ["leave", "holidays"] });
  });

  it("falls back to other on unknown or broken output", () => {
    expect(parseClassification("not json")).toEqual({ category: "other", summary: "", tags: [] });
    expect(parseClassification({ category: "cooking", tags: [1, "a", "b", "c", "d", "e", "f"] })).toEqual({ category: "other", summary: "", tags: ["a", "b", "c", "d", "e"] });
  });
});
