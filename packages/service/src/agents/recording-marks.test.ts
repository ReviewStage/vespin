import {
  RECORDING_FAILURE,
  RECORDING_LIMITS,
  RECORDING_MARK_KIND,
  type RecordingMark,
} from "@repo/features/recording-wire";
import { describe, expect, it } from "vitest";
import { recordingMarkOf, recordingStopOf } from "./browser/sandbox-recorder.js";
import {
  navigationFallbackMarks,
  navigationStepText,
  resolveRecordingMarks,
} from "./recording-marks.js";

describe("recording marks and navigation fallback", () => {
  it("formats http(s) navigation URLs into <=40 char step labels and skips non-http URLs", () => {
    expect(navigationStepText("http://localhost:3000/")).toBe("Open /");
    expect(navigationStepText("http://localhost:3000/settings/billing?tab=plan")).toBe(
      "Open /settings/billing",
    );
    expect(navigationStepText("https://example.com/reset/eyJhbGciOiJIUzI1NiJ9.payload")).toBe(
      "Open /reset/:id",
    );
    expect(navigationStepText("https://example.com/")).toBe("Open example.com");
    expect(navigationStepText("about:blank")).toBeUndefined();
    expect(navigationStepText("chrome://extensions")).toBeUndefined();

    const long = navigationStepText(
      "http://localhost:3000/a/very/deep/nested/route/that/exceeds/forty/characters",
    );

    expect(long).toBeDefined();
    expect(long?.length).toBe(RECORDING_LIMITS.MARK_TEXT_MAX_CHARS);
    expect(long?.endsWith("…")).toBe(true);
  });

  it("emits deduplicated step marks from navigations when no explicit marks exist", () => {
    const marks = resolveRecordingMarks(
      [],
      [
        { timeMs: 0, url: "http://localhost:3000/" },
        { timeMs: 400, url: "http://localhost:3000/" },
        { timeMs: 1200, url: "http://localhost:3000/login" },
        { timeMs: 2500, url: "about:blank" },
        { timeMs: 99_000, url: "http://localhost:3000/dashboard" },
      ],
      10_000,
    );

    expect(marks).toEqual([
      { kind: RECORDING_MARK_KIND.STEP, timeMs: 0, text: "Open /" },
      { kind: RECORDING_MARK_KIND.STEP, timeMs: 1200, text: "Open /login" },
      { kind: RECORDING_MARK_KIND.STEP, timeMs: 10_000, text: "Open /dashboard" },
    ]);
  });

  it("keeps explicit marks and suppresses navigation fallback when explicit marks exist", () => {
    const explicit: readonly RecordingMark[] = [
      { kind: RECORDING_MARK_KIND.CHAPTER, timeMs: 0, text: "Checkout" },
      {
        kind: RECORDING_MARK_KIND.STEP,
        timeMs: 3200,
        text: "Confirm order",
        note: "Receipt shown",
      },
    ];

    const marks = resolveRecordingMarks(
      explicit,
      [{ timeMs: 500, url: "http://localhost:3000/cart" }],
      5_000,
    );

    expect(marks).toEqual(explicit);
  });

  it("caps fallback marks at RECORDING_LIMITS.MAX_MARKS", () => {
    const navs = Array.from({ length: RECORDING_LIMITS.MAX_MARKS + 20 }, (_, index) => ({
      timeMs: index * 100,
      url: `http://localhost:3000/page-${index}`,
    }));

    expect(navigationFallbackMarks(navs, 600_000)).toHaveLength(RECORDING_LIMITS.MAX_MARKS);
  });

  it("decodes sandbox recordingStopOf with navigation fallback and recordingMarkOf", () => {
    const stopped = recordingStopOf({
      exitCode: 0,
      stdout: JSON.stringify({
        ok: true,
        seconds: 4.2,
        bytes: 12_345,
        marks: [],
        navigations: [
          { timeMs: 0, url: "http://localhost:3000/start" },
          { timeMs: 2100, url: "http://localhost:3000/done" },
        ],
      }),
      stderr: "",
    });

    expect(stopped).toEqual({
      ok: true,
      seconds: 4.2,
      bytes: 12_345,
      marks: [
        { kind: RECORDING_MARK_KIND.STEP, timeMs: 0, text: "Open /start" },
        { kind: RECORDING_MARK_KIND.STEP, timeMs: 2100, text: "Open /done" },
      ],
    });

    const marked = recordingMarkOf({
      exitCode: 0,
      stdout: JSON.stringify({
        ok: true,
        mark: { kind: RECORDING_MARK_KIND.CHAPTER, timeMs: 1200, text: "Setup" },
      }),
      stderr: "",
    });

    expect(marked).toEqual({
      ok: true,
      mark: { kind: RECORDING_MARK_KIND.CHAPTER, timeMs: 1200, text: "Setup" },
    });

    const none = recordingMarkOf({
      exitCode: 0,
      stdout: JSON.stringify({ ok: false, reason: RECORDING_FAILURE.NONE }),
      stderr: "",
    });

    expect(none).toEqual({ ok: false, reason: RECORDING_FAILURE.NONE });
  });
});
