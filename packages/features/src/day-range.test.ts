import { expect, test } from "vitest";
import { cappedRange, dayIn, dayStartIn, namedZoneOrUtc } from "./day-range.js";

test("a range longer than its most days keeps its last day and starts later", () => {
  expect(cappedRange({ from: "2026-11-12", to: "2026-12-05" }, 10)).toEqual({
    from: "2026-11-26",
    to: "2026-12-05",
  });
});

test("a day starts at its zone's first instant, where a clock change skips or repeats midnight too", () => {
  const startsAt = (day: string, zone: string) =>
    dayStartIn(day, namedZoneOrUtc(zone)).toISOString();

  expect(startsAt("2026-11-01", "America/New_York")).toBe("2026-11-01T04:00:00.000Z");
  expect(startsAt("2026-11-02", "America/New_York")).toBe("2026-11-02T05:00:00.000Z");
  expect(startsAt("2026-12-05", "Asia/Kolkata")).toBe("2026-12-04T18:30:00.000Z");
  expect(startsAt("2026-09-06", "America/Santiago")).toBe("2026-09-06T04:00:00.000Z");
  expect(startsAt("2026-11-01", "America/Havana")).toBe("2026-11-01T04:00:00.000Z");
});

test("an instant's day is its zone's, and UTC's where the zone is missing or not a named one", () => {
  const instant = new Date("2026-12-05T02:00:00Z");
  const dayOfZone = (zone: string | undefined) => dayIn(instant, namedZoneOrUtc(zone));

  expect(dayOfZone("America/New_York")).toBe("2026-12-04");

  for (const zone of [undefined, "", "Mars/Olympus", "-05:00"]) {
    expect(dayOfZone(zone)).toBe("2026-12-05");
  }
});
