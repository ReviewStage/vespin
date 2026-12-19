import { Option } from "effect";
import { describe, expect, it } from "vitest";
import {
  nextRoundAt,
  ROUNDS_MODE,
  type RoundsClock,
  roundsDayOf,
} from "./chief-of-staff-rounds.js";

const NEW_YORK = "America/New_York";

const at = (iso: string) => Date.parse(iso);

const clock = (now: string, patch: Partial<RoundsClock> = {}): RoundsClock => ({
  now: at(now),
  timeZone: NEW_YORK,
  mode: ROUNDS_MODE.DYNAMIC,
  pausedUntil: undefined,
  quietStreak: 0,
  roundsToday: 1,
  moving: true,
  ...patch,
});

const next = (read: RoundsClock) =>
  Option.map(nextRoundAt(read), (due) => new Date(due).toISOString());

describe("nextRoundAt", () => {
  it("books no round while rounds are off", () => {
    expect(next(clock("2026-12-14T15:00:00Z", { mode: ROUNDS_MODE.OFF }))).toEqual(Option.none());
  });

  it("comes back in 105 minutes while work moves, and in 3.5 hours once a round is quiet or nothing is in flight", () => {
    expect(next(clock("2026-12-14T15:00:00Z"))).toEqual(Option.some("2026-12-14T16:45:00.000Z"));
    expect(next(clock("2026-12-14T15:00:00Z", { quietStreak: 1 }))).toEqual(
      Option.some("2026-12-14T18:30:00.000Z"),
    );
    expect(next(clock("2026-12-14T15:00:00Z", { moving: false }))).toEqual(
      Option.some("2026-12-14T18:30:00.000Z"),
    );
  });

  it("waits for the next weekday's 8 AM after two quiet rounds in a row or eight rounds in a day", () => {
    expect(next(clock("2026-12-14T15:00:00Z", { quietStreak: 2 }))).toEqual(
      Option.some("2026-12-15T13:00:00.000Z"),
    );
    expect(next(clock("2026-12-14T15:00:00Z", { roundsToday: 8 }))).toEqual(
      Option.some("2026-12-15T13:00:00.000Z"),
    );
  });

  it("keeps rounds between 8 AM and 7 PM on weekdays, with the morning round first", () => {
    expect(next(clock("2026-12-14T22:15:00Z"))).toEqual(Option.some("2026-12-15T00:00:00.000Z"));
    expect(next(clock("2026-12-14T22:30:00Z"))).toEqual(Option.some("2026-12-15T13:00:00.000Z"));
    expect(next(clock("2026-12-14T22:15:30Z"))).toEqual(Option.some("2026-12-15T13:00:00.000Z"));
    expect(next(clock("2026-12-14T12:00:00Z"))).toEqual(Option.some("2026-12-14T13:00:00.000Z"));
    expect(next(clock("2026-12-14T13:00:00Z", { roundsToday: 0 }))).toEqual(
      Option.some("2026-12-14T13:00:00.000Z"),
    );
    expect(next(clock("2026-12-14T13:00:00Z", { moving: false }))).toEqual(
      Option.some("2026-12-14T16:30:00.000Z"),
    );
    expect(next(clock("2026-12-18T23:30:00Z"))).toEqual(Option.some("2026-12-21T13:00:00.000Z"));
    expect(next(clock("2026-12-19T15:00:00Z"))).toEqual(Option.some("2026-12-21T13:00:00.000Z"));
  });

  it("gives only the morning round in mornings mode", () => {
    expect(next(clock("2026-12-14T15:00:00Z", { mode: ROUNDS_MODE.MORNINGS }))).toEqual(
      Option.some("2026-12-15T13:00:00.000Z"),
    );
    expect(next(clock("2026-12-14T12:00:00Z", { mode: ROUNDS_MODE.MORNINGS }))).toEqual(
      Option.some("2026-12-14T13:00:00.000Z"),
    );
  });

  it("holds a paused member's rounds until the first morning at or after the pause ends", () => {
    expect(
      next(clock("2026-12-14T15:00:00Z", { pausedUntil: at("2026-12-15T05:00:00Z") })),
    ).toEqual(Option.some("2026-12-15T13:00:00.000Z"));
    expect(
      next(clock("2026-12-14T15:00:00Z", { pausedUntil: at("2026-12-15T13:00:00Z") })),
    ).toEqual(Option.some("2026-12-15T13:00:00.000Z"));
    expect(
      next(clock("2026-12-18T15:00:00Z", { pausedUntil: at("2026-12-19T01:00:00Z") })),
    ).toEqual(Option.some("2026-12-21T13:00:00.000Z"));
    expect(
      next(clock("2026-12-14T15:00:00Z", { pausedUntil: at("2026-12-14T14:00:00Z") })),
    ).toEqual(Option.some("2026-12-14T16:45:00.000Z"));
  });

  it("keeps the morning round at 8 AM local across a daylight saving change over the weekend", () => {
    const quiet = { quietStreak: 2 };

    expect(next(clock("2027-03-12T23:00:00Z", quiet))).toEqual(
      Option.some("2027-03-15T12:00:00.000Z"),
    );
    expect(next(clock("2027-11-05T22:00:00Z", quiet))).toEqual(
      Option.some("2027-11-08T13:00:00.000Z"),
    );
  });

  it("reads an unknown time zone as UTC", () => {
    expect(
      next(clock("2026-12-14T10:00:00Z", { timeZone: "Mars/Olympus", quietStreak: 2 })),
    ).toEqual(Option.some("2026-12-15T08:00:00.000Z"));
  });
});

describe("roundsDayOf", () => {
  it("names the member's own day, not UTC's", () => {
    expect(roundsDayOf(at("2026-12-15T03:00:00Z"), NEW_YORK)).toBe("2026-12-14");
    expect(roundsDayOf(at("2026-12-15T03:00:00Z"), "UTC")).toBe("2026-12-15");
  });
});
