import { expect, it } from "vitest"
import { dayKey, MONTH_BUFFER_WEEKS, rangeOf } from "@/components/calendar/shared"

it("keeps adjacent months' weeks lined up across a daylight saving change", () => {
  const tz = "Europe/Warsaw"
  const march = rangeOf(Date.parse("2026-03-15T12:00:00Z"), "month", tz, 1)
  const april = rangeOf(Date.parse("2026-04-15T12:00:00Z"), "month", tz, 1)
  expect(dayKey(march.days[MONTH_BUFFER_WEEKS * 7]!, tz)).toBe("2026-02-23")
  const aprilFirstWeek = april.days[MONTH_BUFFER_WEEKS * 7]!
  expect(dayKey(aprilFirstWeek, tz)).toBe("2026-03-30")
  expect(march.days.indexOf(aprilFirstWeek)).toBe((MONTH_BUFFER_WEEKS + 5) * 7)
  expect(dayKey(march.to, tz)).toBe("2026-05-18")
})
