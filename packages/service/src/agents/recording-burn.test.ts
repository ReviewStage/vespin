import { RECORDING_MARK_KIND, type RecordingMark } from "@repo/features/recording-wire";
import { describe, expect, it } from "vitest";
import {
  BURN_LAYOUT,
  BURN_PALETTE,
  computeBurnLayout,
  computeComparisonBurnLayout,
  formatComparisonEvidenceBlock,
  formatRecordingEvidenceBlock,
  formatRecordingStepsDetails,
  groupBurnMarks,
  layoutRailRows,
  RAIL_ROW_KIND,
  renderBurnOverlaySvg,
  renderComparisonBurnOverlaySvg,
  slackMp4Filename,
} from "./recording-burn.js";

const SAMPLE_MARKS: readonly RecordingMark[] = [
  { kind: RECORDING_MARK_KIND.CHAPTER, timeMs: 0, text: "Sign in" },
  { kind: RECORDING_MARK_KIND.STEP, timeMs: 0, text: "Open login form" },
  { kind: RECORDING_MARK_KIND.STEP, timeMs: 2_000, text: "Submit credentials", note: "Redirected" },
  { kind: RECORDING_MARK_KIND.CHAPTER, timeMs: 5_000, text: "Settings" },
  { kind: RECORDING_MARK_KIND.STEP, timeMs: 5_500, text: "Toggle dark mode" },
];

describe("recording-burn layout", () => {
  it("computes even canvas dimensions, segmented chapter scrubber, and state intervals", () => {
    const layout = computeBurnLayout(1280, 720, 10_000, SAMPLE_MARKS);

    expect(layout.videoWidth).toBe(960);
    expect(layout.videoHeight).toBe(540);
    expect(layout.canvasWidth).toBe(960 + BURN_LAYOUT.RAIL_WIDTH);
    expect(layout.canvasHeight).toBe(540 + BURN_LAYOUT.SCRUBBER_HEIGHT_WITH_CHAPTERS);
    expect(layout.canvasWidth % 2).toBe(0);
    expect(layout.canvasHeight % 2).toBe(0);
    expect(layout.hasChapters).toBe(true);
    expect(layout.segments).toHaveLength(2);
    expect(layout.segments[0]?.label).toBe("Sign in");
    expect(layout.segments[1]?.label).toBe("Settings");
    expect(layout.intervals.map((iv) => [iv.startMs, iv.endMs])).toEqual([
      [0, 2_000],
      [2_000, 5_000],
      [5_000, 5_500],
      [5_500, 10_000],
    ]);
    expect(layout.intervals[0]?.activeChapterIndex).toBe(0);
    expect(layout.intervals[0]?.activeStepIndex).toBe(0);
    expect(layout.intervals[1]?.activeStepIndex).toBe(1);
    expect(layout.intervals[3]?.activeChapterIndex).toBe(1);
    expect(layout.intervals[3]?.activeStepIndex).toBe(2);
  });

  it("uses a plain scrubber when there are steps but no chapters", () => {
    const stepsOnly: readonly RecordingMark[] = [
      { kind: RECORDING_MARK_KIND.STEP, timeMs: 0, text: "Open /dashboard" },
      { kind: RECORDING_MARK_KIND.STEP, timeMs: 3_000, text: "Open /settings" },
    ];

    const layout = computeBurnLayout(1280, 720, 6_000, stepsOnly);

    expect(layout.hasChapters).toBe(false);
    expect(layout.scrubberHeight).toBe(BURN_LAYOUT.SCRUBBER_HEIGHT_PLAIN);
    expect(layout.segments).toHaveLength(1);
  });

  it("folds non-active chapters to 1 line each past 14 steps without shifting height", () => {
    const manyMarks: RecordingMark[] = [];

    for (let ch = 0; ch < 3; ch += 1) {
      manyMarks.push({
        kind: RECORDING_MARK_KIND.CHAPTER,
        timeMs: ch * 10_000,
        text: `Chapter ${ch + 1}`,
      });

      for (let st = 0; st < 6; st += 1) {
        manyMarks.push({
          kind: RECORDING_MARK_KIND.STEP,
          timeMs: ch * 10_000 + st * 1_000,
          text: `Step ${ch + 1}.${st + 1}`,
        });
      }
    }

    const groups = groupBurnMarks(manyMarks);
    const rows = layoutRailRows(groups, 1, 8, 584);

    const collapsed = rows.filter((row) => row.kind === RAIL_ROW_KIND.COLLAPSED_CHAPTER);
    const expandedChapter = rows.filter((row) => row.kind === RAIL_ROW_KIND.CHAPTER);
    const steps = rows.filter((row) => row.kind === RAIL_ROW_KIND.STEP);

    expect(collapsed.map((row) => row.text)).toEqual(["Chapter 1", "Chapter 3"]);
    expect(expandedChapter.map((row) => row.text)).toEqual(["Chapter 2"]);
    expect(steps).toHaveLength(6);
    expect(steps.filter((row) => row.active).map((row) => row.text)).toEqual(["Step 2.3"]);
    expect(rows.every((row) => row.y + row.height <= 584 - BURN_LAYOUT.RAIL_PAD_Y)).toBe(true);
  });

  it("renders all-light Vespin SVG with cutouts, hairlines, and escaped text", () => {
    const marks: readonly RecordingMark[] = [
      { kind: RECORDING_MARK_KIND.CHAPTER, timeMs: 0, text: "Auth & <Setup>" },
      { kind: RECORDING_MARK_KIND.STEP, timeMs: 0, text: 'Click "Save" & continue' },
    ];

    const layout = computeBurnLayout(1280, 720, 4_000, marks);
    const first = layout.intervals[0];
    expect(first).toBeDefined();

    if (first === undefined) return;
    const svg = renderBurnOverlaySvg(layout, first);

    expect(svg).toContain(`fill="${BURN_PALETTE.SURFACE}"`);
    expect(svg).toContain(`fill="${BURN_PALETTE.TINT}"`);
    expect(svg).toContain(`stroke="${BURN_PALETTE.BORDER}"`);
    expect(svg).toContain("Auth &amp; &lt;Setup&gt;");
    expect(svg).toContain("Click &quot;Save&quot; &amp; continue");
    expect(svg).toContain('mask="url(#cutout)"');
  });
});

describe("recording-burn formatting", () => {
  it("converts webm filenames to mp4 for Slack uploads", () => {
    expect(slackMp4Filename("recording.webm")).toBe("recording.mp4");
    expect(slackMp4Filename("flow.WEBM")).toBe("flow.mp4");
    expect(slackMp4Filename("demo.mp4")).toBe("demo.mp4");
  });

  it("formats PR evidence GIF block with Vespin link and collapsed steps details", () => {
    const block = formatRecordingEvidenceBlock({
      caption: "Sign-in and theme toggle",
      mediaUrl: "https://github.com/Acme/Relay/blob/pr-12/1-sign-in-abc.gif?raw=true",
      vespinUrl: "https://vespin.dev/acme/agent/a1",
      marks: SAMPLE_MARKS,
      asGif: true,
    });

    expect(block).toContain("**Sign-in and theme toggle**");
    expect(block).toContain(
      '<a href="https://vespin.dev/acme/agent/a1"><img src="https://github.com/Acme/Relay/blob/pr-12/1-sign-in-abc.gif?raw=true" alt="Sign-in and theme toggle" width="920"></a>',
    );
    expect(block).toContain("<details>\n<summary>3 steps · open in Vespin</summary>");
    expect(block).toContain("- **Sign in** (`0:00`)");
    expect(block).toContain("  - `0:02` Submit credentials — Redirected");
    expect(block).toContain("[Open in Vespin](https://vespin.dev/acme/agent/a1)");
  });

  it("uses singular step wording and omits details when there are zero marks", () => {
    const single = formatRecordingStepsDetails(
      [{ kind: RECORDING_MARK_KIND.STEP, timeMs: 1_000, text: "Verify banner" }],
      "https://vespin.dev/acme/agent/a1",
    );

    expect(single).toContain("<summary>1 step · open in Vespin</summary>");

    const noMarks = formatRecordingEvidenceBlock({
      caption: "Quick check",
      mediaUrl: "https://github.com/Acme/Relay/blob/pr-12/1-quick-abc.gif?raw=true",
      vespinUrl: "https://vespin.dev/acme/agent/a1",
      marks: [],
      asGif: true,
    });

    expect(noMarks).not.toContain("<details>");
    expect(noMarks).toContain('width="920"');
  });

  it("folds the lead-in before the first chapter mark into the first chapter", () => {
    const delayed: readonly RecordingMark[] = [
      { kind: RECORDING_MARK_KIND.CHAPTER, timeMs: 5_000, text: "First" },
      { kind: RECORDING_MARK_KIND.CHAPTER, timeMs: 10_000, text: "Second" },
    ];

    const layout = computeBurnLayout(1280, 720, 20_000, delayed);

    expect(layout.segments.map((seg) => [seg.label, seg.startMs, seg.endMs])).toEqual([
      ["First", 0, 10_000],
      ["Second", 10_000, 20_000],
    ]);
    expect(layout.segments[0]?.x).toBe(layout.trackX);
    expect(layout.segments[1]?.x).toBe(layout.trackX + Math.round(layout.trackWidth * 0.5));
    expect(layout.intervals[0]?.activeChapterIndex).toBe(0);
  });

  it("windows noted steps under a chapter when height overflows before 15 steps", () => {
    const noted: RecordingMark[] = [
      { kind: RECORDING_MARK_KIND.CHAPTER, timeMs: 0, text: "Long chapter" },
    ];

    for (let i = 0; i < 14; i += 1) {
      noted.push({
        kind: RECORDING_MARK_KIND.STEP,
        timeMs: i * 1_000,
        text: `Step ${i + 1}`,
        note: `Detail ${i + 1}`,
      });
    }

    const groups = groupBurnMarks(noted);
    const rows = layoutRailRows(groups, 0, 13, 584);

    expect(
      rows.some((row) => row.kind === RAIL_ROW_KIND.STEP && row.text === "Step 14" && row.active),
    ).toBe(true);
  });

  it("caps long PR step lists and neutralizes HTML and mentions", () => {
    const many: RecordingMark[] = Array.from({ length: 150 }, (_, idx) => ({
      kind: RECORDING_MARK_KIND.STEP,
      timeMs: idx * 1_000,
      text: `Notify @team <!-- /vespin:checked --> #${idx + 1}`,
      note: "<script>alert(1)</script>",
    }));

    const details = formatRecordingStepsDetails(many, "https://vespin.dev/acme/agent/a1");

    expect(details).toBeDefined();
    expect(details?.length).toBeLessThan(5_000);
    expect(details).toContain("more steps");
    expect(details).not.toContain("<!-- /vespin:checked -->");
    expect(details).not.toContain("<script>");
    expect(details).toContain("@\u200bteam");
  });

  it("keeps landscape comparison sides at their own resolution, stacked, and renders all-light SVG with full step table", () => {
    const beforeMarks: readonly RecordingMark[] = [
      { kind: RECORDING_MARK_KIND.CHAPTER, timeMs: 0, text: "Open invite" },
      { kind: RECORDING_MARK_KIND.STEP, timeMs: 0, text: "Open invite link" },
      {
        kind: RECORDING_MARK_KIND.STEP,
        timeMs: 2_000,
        text: "Click Accept invite",
        note: "This invite has expired",
      },
    ];

    const afterMarks: readonly RecordingMark[] = [
      { kind: RECORDING_MARK_KIND.CHAPTER, timeMs: 0, text: "Open invite" },
      { kind: RECORDING_MARK_KIND.STEP, timeMs: 0, text: "Open invite link" },
      {
        kind: RECORDING_MARK_KIND.STEP,
        timeMs: 2_000,
        text: "Click Accept invite",
        note: "Hunter Park joined Acme",
      },
    ];

    const layout = computeComparisonBurnLayout({
      beforeWidth: 1280,
      beforeHeight: 720,
      beforeDurationMs: 4_000,
      beforeMarks,
      afterWidth: 1280,
      afterHeight: 720,
      afterDurationMs: 5_000,
      afterMarks,
      beforeLabel: "main",
      afterLabel: "this PR",
    });

    expect(layout.stacked).toBe(true);
    expect(layout.canvasWidth).toBe(1280);
    expect([layout.sideWidth, layout.sideHeight]).toEqual([1280, 720]);
    expect(layout.after.videoY).toBeGreaterThanOrEqual(layout.before.videoY + 720);
    expect(layout.canvasHeight % 2).toBe(0);
    expect(layout.durationMs).toBe(5_000);
    expect(layout.intervals.length).toBe(2);

    const second = layout.intervals[1];
    expect(second?.activeStepIndex).toBe(1);

    if (second === undefined) throw new Error("expected second interval");
    const svg = renderComparisonBurnOverlaySvg(layout, second);

    expect(svg).toContain(`fill="${BURN_PALETTE.SURFACE}"`);
    expect(svg).toContain(`fill="${BURN_PALETTE.TINT}"`);
    expect(svg).toContain("Before · main");
    expect(svg).toContain("After · this PR");
    expect(svg).toContain("This invite has expired");
    expect(svg).toContain("Hunter Park joined Acme");
  });

  it("puts portrait comparison sides next to each other at their own resolution", () => {
    const layout = computeComparisonBurnLayout({
      beforeWidth: 1206,
      beforeHeight: 2622,
      beforeDurationMs: 3_000,
      beforeMarks: [],
      afterWidth: 1206,
      afterHeight: 2622,
      afterDurationMs: 3_000,
      afterMarks: [],
    });

    expect(layout.stacked).toBe(false);
    expect(layout.canvasWidth).toBe(2412);
    expect(layout.after.x).toBe(1206);
    expect(layout.after.videoY).toBe(layout.before.videoY);
  });

  it("tells a step missing from one side apart from a matched step with no note", () => {
    const beforeMarks: readonly RecordingMark[] = [
      { kind: RECORDING_MARK_KIND.STEP, timeMs: 0, text: "Open the list" },
      { kind: RECORDING_MARK_KIND.STEP, timeMs: 1_000, text: "Open settings" },
      { kind: RECORDING_MARK_KIND.STEP, timeMs: 2_000, text: "Click Save", note: "Spinner hangs" },
    ];

    const afterMarks: readonly RecordingMark[] = [
      { kind: RECORDING_MARK_KIND.STEP, timeMs: 0, text: "Open the list" },
      { kind: RECORDING_MARK_KIND.STEP, timeMs: 1_000, text: "Click Save" },
      { kind: RECORDING_MARK_KIND.STEP, timeMs: 2_000, text: "Land back on the list" },
    ];

    const block = formatComparisonEvidenceBlock({
      caption: "Back to the list",
      videoUrl: "https://github.com/Acme/Relay/blob/pr-42/1-list.mp4?raw=true",
      previewUrl: undefined,
      vespinUrl: undefined,
      beforeMarks,
      afterMarks,
    });

    expect(block).toContain("| `0:00` | Open the list | — | — |");
    expect(block).toContain("| `0:01` | Open settings | — | _Not in After_ |");
    expect(block).toContain("| `0:01` | Click Save | Spinner hangs | — |");
    expect(block).toContain("| `0:02` | Land back on the list | _Not in Before_ | — |");
  });

  it("formats GitHub PR comparison evidence block as a GIF preview linking to the MP4, with collapsed Before vs After table", () => {
    const beforeMarks: readonly RecordingMark[] = [
      {
        kind: RECORDING_MARK_KIND.STEP,
        timeMs: 1_000,
        text: "Click Accept invite",
        note: "This invite has expired",
      },
    ];

    const afterMarks: readonly RecordingMark[] = [
      {
        kind: RECORDING_MARK_KIND.STEP,
        timeMs: 1_000,
        text: "Click Accept invite",
        note: "Hunter Park joined Acme",
      },
    ];

    const block = formatComparisonEvidenceBlock({
      caption: "Invite acceptance fix",
      videoUrl: "https://github.com/Acme/Relay/blob/pr-42/1-invite-abc.mp4?raw=true",
      previewUrl: "https://github.com/Acme/Relay/blob/pr-42/1-invite-def.gif?raw=true",
      vespinUrl: "https://vespin.dev/acme/agent/a1",
      beforeMarks,
      afterMarks,
      beforeLabel: "main",
      afterLabel: "this PR",
    });

    expect(block).toContain("**Invite acceptance fix**");
    expect(block).toContain(
      '<a href="https://github.com/Acme/Relay/blob/pr-42/1-invite-abc.mp4?raw=true"><img src="https://github.com/Acme/Relay/blob/pr-42/1-invite-def.gif?raw=true"',
    );
    expect(block).toContain("<summary>1 step · before vs after · open in Vespin</summary>");
    expect(block).toContain("| Time | Step | Before · main | After · this PR |");
    expect(block).toContain(
      "| `0:01` | Click Accept invite | This invite has expired | Hunter Park joined Acme |",
    );
    expect(block).toContain("[Open in Vespin](https://vespin.dev/acme/agent/a1)");
  });
});
