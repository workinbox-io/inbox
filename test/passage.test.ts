import { describe, expect, it } from "vitest"
import { findPassage } from "../src/lib/passage"

const text = "# Terms\n\nEither party may **terminate** this agreement with thirty (30) days\nwritten notice.\n\nPayment: 14 days."
const at = (r: [number, number] | null) => (r ? text.slice(r[0], r[1]) : null)

describe("findPassage", () => {
  it("matches across line breaks and markdown", () => {
    expect(at(findPassage(text, "Either party may terminate this agreement with thirty (30) days written notice."))).toBe(
      "Either party may **terminate** this agreement with thirty (30) days\nwritten notice.",
    )
  })
  it("is case-insensitive and treats the passage as text, not a pattern", () => {
    expect(at(findPassage(text, "PAYMENT: 14 days."))).toBe("Payment: 14 days.")
    expect(findPassage(text, "(30) days.*")).toBeNull()
  })
  it("falls back to the first words when the rest differs", () => {
    const r = findPassage(text, "Either party may terminate this agreement with sixty days notice")
    expect(r?.[0]).toBe(text.indexOf("Either"))
  })
  it("returns null when nothing matches", () => {
    expect(findPassage(text, "nothing like this here")).toBeNull()
    expect(findPassage("", "Either")).toBeNull()
  })
})
