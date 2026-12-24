import type { Agent } from "@repo/database/models/agent-store";
import { LINK_DESTINATION, type LinkDestination } from "@repo/features/link-grammar";
import { PRODUCT_NAME } from "@repo/features/product-name";
import {
  type ChapterMark,
  PAIRED_STEP_CELL_KIND,
  type PairedStepCell,
  pairedStepCell,
  pairRecordingMarks,
  RECORDING_COMPARISON_LABEL,
  RECORDING_COMPARISON_SIDE,
  RECORDING_MARK_KIND,
  type RecordingMark,
  type StepMark,
} from "@repo/features/recording-wire";
import { escapeHtml, escapeHtmlText } from "@repo/features/text-escape";
import { playheadText } from "@repo/features/time-format";

export const BURN_PALETTE = {
  SURFACE: "#ffffff",
  TINT: "#f2f2f2",
  BORDER: "#ebebeb",
  TRACK: "#e6e6e6",
  INK: "#171717",
  INK_MUTED: "#4d4d4d",
  INK_SUBTLE: "#8f8f8f",
} as const;

export const BURN_LAYOUT = {
  MAX_VIDEO_WIDTH: 960,
  MAX_VIDEO_HEIGHT: 660,
  RAIL_WIDTH: 320,
  RAIL_PAD_X: 14,
  RAIL_PAD_Y: 14,
  SCRUBBER_HEIGHT_WITH_CHAPTERS: 44,
  SCRUBBER_HEIGHT_PLAIN: 24,
  SCRUBBER_PAD_X: 14,
  SCRUBBER_TRACK_Y_OFFSET: 10,
  SCRUBBER_TRACK_HEIGHT: 4,
  SCRUBBER_GAP: 4,
  CHAPTER_ROW_HEIGHT: 24,
  CHAPTER_TOP_GAP: 8,
  STEP_ROW_HEIGHT: 28,
  STEP_NOTE_ROW_HEIGHT: 42,
  ROW_GAP: 2,
  MAX_EXPANDED_STEPS: 14,
  GIF_WIDTH: 920,
  GIF_FPS: 8,
  GIF_MAX_BYTES: 8 * 1024 * 1024,
} as const;

interface BurnMarkGroup {
  readonly chapter: ChapterMark | undefined;
  readonly steps: readonly StepMark[];
}

function groupBurnMarks(marks: readonly RecordingMark[]): readonly BurnMarkGroup[] {
  const ordered = [...marks].toSorted((left, right) => left.timeMs - right.timeMs);
  const groups: BurnMarkGroup[] = [];

  let current:
    | { readonly chapter: ChapterMark | undefined; readonly steps: StepMark[] }
    | undefined;

  for (const mark of ordered) {
    if (mark.kind === RECORDING_MARK_KIND.CHAPTER) {
      current = { chapter: mark, steps: [] };
      groups.push(current);
      continue;
    }

    if (current === undefined) {
      current = { chapter: undefined, steps: [] };
      groups.push(current);
    }

    current.steps.push(mark);
  }

  return groups;
}

export function slackMp4Filename(name: string): string {
  const lower = name.toLowerCase();

  if (lower.endsWith(".mp4")) return name;

  if (lower.endsWith(".webm")) return `${name.slice(0, -5)}.mp4`;

  return `${name}.mp4`;
}

const MAX_DETAILS_CHARS = 4_000;

function escapeMarkdownText(text: string): string {
  return escapeHtmlText(text.replace(/[\r\n]+/gu, " ").trim())
    .replaceAll("@", "@\u200b")
    .replace(/[\\`*_{}[\]()#]/gu, (each) => `\\${each}`);
}

export function formatRecordingStepsDetails(
  marks: readonly RecordingMark[],
  vespinUrl: string | undefined,
): string | undefined {
  if (marks.length === 0) return undefined;
  const groups = groupBurnMarks(marks);
  const stepCount = groups.reduce((sum, group) => sum + group.steps.length, 0);
  const itemCount = stepCount > 0 ? stepCount : marks.length;

  const unit =
    stepCount > 0 ? (itemCount === 1 ? "step" : "steps") : itemCount === 1 ? "chapter" : "chapters";

  const summary = `${itemCount} ${unit} · open in ${PRODUCT_NAME}`;
  const footer = vespinUrl === undefined ? "" : `\n\n[Open in ${PRODUCT_NAME}](${vespinUrl})`;
  const lines: string[] = [];
  let usedChars = summary.length + footer.length + 64;
  let omittedSteps = 0;

  for (const group of groups) {
    if (group.chapter !== undefined) {
      const line = `- **${escapeMarkdownText(group.chapter.text)}** (\`${playheadText(group.chapter.timeMs)}\`)`;

      if (usedChars + line.length + 1 <= MAX_DETAILS_CHARS) {
        lines.push(line);
        usedChars += line.length + 1;
      }
    }

    for (const step of group.steps) {
      const note =
        step.note !== undefined && step.note.trim() !== ""
          ? ` — ${escapeMarkdownText(step.note.trim())}`
          : "";

      const prefix = group.chapter !== undefined ? "  - " : "- ";
      const line = `${prefix}\`${playheadText(step.timeMs)}\` ${escapeMarkdownText(step.text)}${note}`;

      if (usedChars + line.length + 1 > MAX_DETAILS_CHARS) {
        omittedSteps += 1;
        continue;
      }

      lines.push(line);
      usedChars += line.length + 1;
    }
  }

  if (omittedSteps > 0) {
    lines.push(`- … and ${omittedSteps} more ${omittedSteps === 1 ? "step" : "steps"}`);
  }

  return `<details>\n<summary>${summary}</summary>\n\n${lines.join("\n")}${footer}\n</details>`;
}

export function formatRecordingEvidenceBlock(options: {
  readonly caption: string;
  readonly mediaUrl: string;
  readonly vespinUrl: string | undefined;
  readonly marks: readonly RecordingMark[] | undefined;
  readonly asGif: boolean;
}): string {
  const { caption, mediaUrl, vespinUrl, marks, asGif } = options;
  const targetUrl = vespinUrl ?? mediaUrl;

  const details =
    marks !== undefined && marks.length > 0
      ? formatRecordingStepsDetails(marks, vespinUrl)
      : undefined;

  if (!asGif) {
    const link = `▶ [Recording: ${escapeMarkdownText(caption)}](${mediaUrl})`;

    return details === undefined ? link : `${link}\n\n${details}`;
  }

  const header = `**${escapeMarkdownText(caption)}**`;
  const gifImg = `<a href="${escapeHtml(targetUrl)}"><img src="${escapeHtml(mediaUrl)}" alt="${escapeHtml(caption)}" width="${BURN_LAYOUT.GIF_WIDTH}"></a>`;

  return details === undefined ? `${header}\n\n${gifImg}` : `${header}\n\n${gifImg}\n\n${details}`;
}

export const COMPARISON_BURN_LAYOUT = {
  HEADER_HEIGHT: 30,
  TABLE_HEADER_HEIGHT: 26,
  TABLE_CHAPTER_HEIGHT: 24,
  TABLE_STEP_HEIGHT: 28,
  TABLE_PAD_X: 14,
  TABLE_PAD_Y: 8,
  MAX_TABLE_STEPS: 16,
} as const;

function comparisonSideHeading(prefix: string, label: string): string {
  return label.toLowerCase() === prefix.toLowerCase() ? prefix : `${prefix} · ${label}`;
}

function escapeTableCell(text: string): string {
  return escapeMarkdownText(text).replaceAll("|", "\\|");
}

function comparisonNoteCell(cell: PairedStepCell): string {
  const text = escapeTableCell(cell.text);

  return cell.kind === PAIRED_STEP_CELL_KIND.ABSENT ? `_${text}_` : text;
}

function formatComparisonStepsDetails(options: {
  readonly beforeMarks: readonly RecordingMark[];
  readonly afterMarks: readonly RecordingMark[];
  readonly beforeLabel?: string | undefined;
  readonly afterLabel?: string | undefined;
  readonly vespinUrl: string | undefined;
}): string | undefined {
  const paired = pairRecordingMarks(options.beforeMarks, options.afterMarks);

  if (paired.steps.length === 0) return undefined;

  const beforeHeading = comparisonSideHeading(
    "Before",
    options.beforeLabel ?? RECORDING_COMPARISON_LABEL.BEFORE,
  );

  const afterHeading = comparisonSideHeading(
    "After",
    options.afterLabel ?? RECORDING_COMPARISON_LABEL.AFTER,
  );

  const count = paired.steps.length;
  const summary = `${count} ${count === 1 ? "step" : "steps"} · before vs after · open in ${PRODUCT_NAME}`;

  const footer =
    options.vespinUrl === undefined ? "" : `\n\n[Open in ${PRODUCT_NAME}](${options.vespinUrl})`;

  const lines: string[] = [
    `| Time | Step | ${escapeTableCell(beforeHeading)} | ${escapeTableCell(afterHeading)} |`,
    "| --- | --- | --- | --- |",
  ];

  let usedChars = summary.length + footer.length + lines.join("\n").length + 64;
  let omitted = 0;

  for (const step of paired.steps) {
    const row = `| \`${playheadText(step.timeMs)}\` | ${escapeTableCell(step.text)} | ${comparisonNoteCell(pairedStepCell(step, RECORDING_COMPARISON_SIDE.BEFORE))} | ${comparisonNoteCell(pairedStepCell(step, RECORDING_COMPARISON_SIDE.AFTER))} |`;

    if (usedChars + row.length + 1 > MAX_DETAILS_CHARS) {
      omitted += 1;
      continue;
    }

    lines.push(row);
    usedChars += row.length + 1;
  }

  if (omitted > 0) {
    lines.push(`| — | … and ${omitted} more ${omitted === 1 ? "step" : "steps"} | — | — |`);
  }

  return `<details>\n<summary>${summary}</summary>\n\n${lines.join("\n")}${footer}\n</details>`;
}

export function formatComparisonEvidenceBlock(options: {
  readonly caption: string;
  readonly videoUrl: string;
  readonly previewUrl: string | undefined;
  readonly vespinUrl: string | undefined;
  readonly beforeMarks: readonly RecordingMark[];
  readonly afterMarks: readonly RecordingMark[];
  readonly beforeLabel?: string | undefined;
  readonly afterLabel?: string | undefined;
}): string {
  const {
    caption,
    videoUrl,
    previewUrl,
    vespinUrl,
    beforeMarks,
    afterMarks,
    beforeLabel,
    afterLabel,
  } = options;

  const details = formatComparisonStepsDetails({
    beforeMarks,
    afterMarks,
    beforeLabel,
    afterLabel,
    vespinUrl,
  });

  const shown =
    previewUrl === undefined
      ? `▶ [Recording: ${escapeMarkdownText(caption)}](${videoUrl})`
      : `**${escapeMarkdownText(caption)}**\n\n<a href="${escapeHtml(videoUrl)}"><img src="${escapeHtml(previewUrl)}" alt="${escapeHtml(caption)}"></a>`;

  return details === undefined ? shown : `${shown}\n\n${details}`;
}

export function recordingPlaceOf(
  agent: Pick<Agent, "id" | "taskId">,
  messageId: string | undefined,
): LinkDestination {
  const task = agent.taskId === null ? undefined : { taskId: agent.taskId };

  if (messageId !== undefined) {
    return { kind: LINK_DESTINATION.MESSAGE, ...task, agentId: agent.id, messageId };
  }

  return task === undefined
    ? { kind: LINK_DESTINATION.AGENT, agentId: agent.id }
    : { kind: LINK_DESTINATION.TASK, ...task };
}
