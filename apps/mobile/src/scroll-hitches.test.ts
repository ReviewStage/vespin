import { PRODUCT_SCROLL_LIST } from "@repo/features/analytics";
import type { EndedScroll } from "@repo/ui-native";
import { describe, expect, it, vi } from "vitest";
import { countScroll, scrollHitches } from "./scroll-hitches.js";
import { noteScreen } from "./shown-screen.js";

const HZ_120 = 1000 / 120;

const HZ_60 = 1000 / 60;

const scroll = (ended: Partial<EndedScroll> = {}): EndedScroll => ({
  list: PRODUCT_SCROLL_LIST.TRANSCRIPT,
  frames: 120,
  durationMs: 1000,
  late: [],
  ...ended,
});

describe("a scroll's hitches", () => {
  it("are none when every frame came when due", () => {
    expect(scrollHitches(scroll())).toEqual({ hitchMsPerSecond: 0, slowPercent: 0, longestMs: 0 });
  });

  it.each([
    { hz: 120, frameMs: HZ_120 },
    { hz: 60, frameMs: HZ_60 },
  ])("at $hz Hz count one missed frame by that rate's own length", ({ hz, frameMs }) => {
    const hitches = scrollHitches(
      scroll({ frames: hz * 2, durationMs: 2000, late: [{ lateMs: frameMs, frameMs }] }),
    );

    expect(hitches.hitchMsPerSecond).toBeCloseTo(frameMs / 2);
    expect(hitches.slowPercent).toBeCloseTo(100 / (hz * 2));
    expect(hitches.longestMs).toBe(frameMs);
  });

  it("leave out a frame the system moved by changing its rate", () => {
    expect(scrollHitches(scroll({ late: [{ lateMs: HZ_120 / 2, frameMs: HZ_120 }] }))).toEqual({
      hitchMsPerSecond: 0,
      slowPercent: 0,
      longestMs: 0,
    });
  });

  it("add up across rates within one scroll", () => {
    const late = [
      { lateMs: HZ_120 * 3, frameMs: HZ_120 },
      { lateMs: HZ_60 * 2, frameMs: HZ_60 },
    ];

    const hitches = scrollHitches(scroll({ frames: 100, durationMs: 500, late }));

    expect(hitches.hitchMsPerSecond).toBeCloseTo((HZ_120 * 3 + HZ_60 * 2) * 2);
    expect(hitches.slowPercent).toBe(2);
    expect(hitches.longestMs).toBe(HZ_60 * 2);
  });

  it("are zero, never infinite, for a scroll of no length", () => {
    expect(
      scrollHitches(
        scroll({ frames: 0, durationMs: 0, late: [{ lateMs: HZ_60, frameMs: HZ_60 }] }),
      ),
    ).toMatchObject({ hitchMsPerSecond: 0, slowPercent: 0 });
  });
});

it("counts a scroll on rungs, on the screen it began on", () => {
  const count = vi.fn();
  noteScreen("/agents/[id]", 1000);
  noteScreen("/inbox", 2900);

  countScroll(scroll({ durationMs: 1000, late: [{ lateMs: 40, frameMs: HZ_120 }] }), 3000, count, {
    app_build: "80",
  });

  expect(count.mock.calls).toEqual([
    [
      "scroll:hitch",
      {
        scroll_list: "transcript",
        hitch_ms_per_second: 20,
        slow_frame_percent: 0,
        longest_hitch_ms: 33,
        frames: 120,
        scroll_ms: 1000,
        screen: "/agents/[id]",
        surface: "agent",
        app_build: "80",
      },
    ],
  ]);
});
