import { RECORDING_MARK_KIND, type RecordingMark } from "@repo/features/recording-wire";
import { describe, expect, it } from "vitest";
import {
  formatComparisonEvidenceBlock,
  formatRecordingEvidenceBlock,
  formatRecordingStepsDetails,
  slackMp4Filename,
} from "./recording-burn.js";

const SAMPLE_MARKS: readonly RecordingMark[] = [
  { kind: RECORDING_MARK_KIND.CHAPTER, timeMs: 0, text: "Sign in" },
  { kind: RECORDING_MARK_KIND.STEP, timeMs: 0, text: "Open login form" },
  { kind: RECORDING_MARK_KIND.STEP, timeMs: 2_000, text: "Submit credentials", note: "Redirected" },
  { kind: RECORDING_MARK_KIND.CHAPTER, timeMs: 5_000, text: "Settings" },
  { kind: RECORDING_MARK_KIND.STEP, timeMs: 5_500, text: "Toggle dark mode" },
];

describe("recording-burn formatting", () => {
  it("converts webm filenames to mp4 for Slack uploads", () => {
    expect(slackMp4Filename("recording.webm")).toBe("recording.mp4");
    expect(slackMp4Filename("flow.WEBM")).toBe("flow.mp4");
    expect(slackMp4Filename("demo.mp4")).toBe("demo.mp4");
  });

  it("formats PR evidence GIF block with Vespin link and collapsed steps details", () => {
    const block = formatRecordingEvidenceBlock({
      caption: "Ada's sign-in and theme toggle",
      mediaUrl: "https://github.com/Acme/Relay/blob/pr-12/1-sign-in-abc.gif?raw=true",
      vespinUrl: "https://vespin.dev/acme/agent/a1",
      marks: SAMPLE_MARKS,
      asGif: true,
    });

    expect(block).toContain("**Ada's sign-in and theme toggle**");
    expect(block).toContain(
      '<a href="https://vespin.dev/acme/agent/a1"><img src="https://github.com/Acme/Relay/blob/pr-12/1-sign-in-abc.gif?raw=true" alt="Ada&#39;s sign-in and theme toggle" width="920"></a>',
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
