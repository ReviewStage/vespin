import type { Agent } from "@repo/database/models/agent-store";
import { LINK_DESTINATION, type LinkDestination } from "@repo/features/link-grammar";
import { PRODUCT_NAME } from "@repo/features/product-name";
import {
  PAIRED_STEP_CELL_KIND,
  type PairedStepCell,
  pairedStepCell,
  pairRecordingMarks,
  RECORDING_COMPARISON_LABEL,
  RECORDING_COMPARISON_SIDE,
  RECORDING_MARK_KIND,
  type RecordingMark,
} from "@repo/features/recording-wire";
import { escapeHtml } from "@repo/features/text-escape";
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

export const RAIL_ROW_KIND = {
  CHAPTER: "chapter",
  COLLAPSED_CHAPTER: "collapsed-chapter",
  STEP: "step",
} as const;

type ChapterMark = Extract<RecordingMark, { readonly kind: typeof RECORDING_MARK_KIND.CHAPTER }>;

type StepMark = Extract<RecordingMark, { readonly kind: typeof RECORDING_MARK_KIND.STEP }>;

interface IndexedStep {
  readonly index: number;
  readonly step: StepMark;
}

interface BurnMarkGroup {
  readonly chapterIndex: number;
  readonly chapter: ChapterMark | undefined;
  readonly steps: readonly IndexedStep[];
}

interface BurnChapterSegment {
  readonly index: number;
  readonly label: string;
  readonly startMs: number;
  readonly endMs: number;
  readonly x: number;
  readonly width: number;
}

export type BurnRailRow =
  | {
      readonly kind: typeof RAIL_ROW_KIND.CHAPTER;
      readonly text: string;
      readonly active: boolean;
      readonly y: number;
      readonly height: number;
    }
  | {
      readonly kind: typeof RAIL_ROW_KIND.COLLAPSED_CHAPTER;
      readonly text: string;
      readonly timestamp: string;
      readonly y: number;
      readonly height: number;
    }
  | {
      readonly kind: typeof RAIL_ROW_KIND.STEP;
      readonly text: string;
      readonly note: string | undefined;
      readonly timestamp: string;
      readonly active: boolean;
      readonly y: number;
      readonly height: number;
    };

export interface BurnStateInterval {
  readonly index: number;
  readonly startMs: number;
  readonly endMs: number;
  readonly activeChapterIndex: number;
  readonly activeStepIndex: number;
  readonly rows: readonly BurnRailRow[];
}

export interface BurnLayout {
  readonly canvasWidth: number;
  readonly canvasHeight: number;
  readonly videoWidth: number;
  readonly videoHeight: number;
  readonly railX: number;
  readonly railWidth: number;
  readonly scrubberY: number;
  readonly scrubberHeight: number;
  readonly trackX: number;
  readonly trackY: number;
  readonly trackWidth: number;
  readonly trackHeight: number;
  readonly durationMs: number;
  readonly hasChapters: boolean;
  readonly segments: readonly BurnChapterSegment[];
  readonly intervals: readonly BurnStateInterval[];
}

const FONT_FAMILY = "Geist, 'Liberation Sans', 'DejaVu Sans', sans-serif";

function even(value: number): number {
  const rounded = Math.max(2, Math.round(value));

  return rounded % 2 === 0 ? rounded : rounded - 1;
}

function truncateLabel(text: string, maxChars: number): string {
  if (maxChars <= 1) return "";
  const clean = text.replace(/\s+/gu, " ").trim();

  if (clean.length <= maxChars) return clean;

  return `${clean.slice(0, maxChars - 1)}…`;
}

export function groupBurnMarks(marks: readonly RecordingMark[]): readonly BurnMarkGroup[] {
  const ordered = [...marks].toSorted((left, right) => left.timeMs - right.timeMs);
  const groups: BurnMarkGroup[] = [];

  let current:
    | {
        readonly chapterIndex: number;
        readonly chapter: ChapterMark | undefined;
        readonly steps: IndexedStep[];
      }
    | undefined;

  let chapterIndex = 0;
  let stepIndex = 0;

  for (const mark of ordered) {
    if (mark.kind === RECORDING_MARK_KIND.CHAPTER) {
      current = { chapterIndex, chapter: mark, steps: [] };
      groups.push(current);
      chapterIndex += 1;
      continue;
    }

    if (current === undefined) {
      current = { chapterIndex: -1, chapter: undefined, steps: [] };
      groups.push(current);
    }

    current.steps.push({ index: stepIndex, step: mark });
    stepIndex += 1;
  }

  return groups;
}

function activeChapterAt(chapters: readonly ChapterMark[], timeMs: number): number {
  let active = chapters.length > 0 ? 0 : -1;

  for (const [index, chapter] of chapters.entries()) {
    if (chapter.timeMs <= timeMs) active = index;
  }

  return active;
}

function activeStepAt(steps: readonly StepMark[], timeMs: number): number {
  let active = -1;

  for (const [index, step] of steps.entries()) {
    if (step.timeMs <= timeMs) active = index;
  }

  return active;
}

function stepHeightOf(step: StepMark): number {
  return step.note !== undefined && step.note.trim() !== ""
    ? BURN_LAYOUT.STEP_NOTE_ROW_HEIGHT
    : BURN_LAYOUT.STEP_ROW_HEIGHT;
}

function windowedSteps(
  steps: readonly IndexedStep[],
  activeStepIndex: number,
  maxHeight: number,
): readonly IndexedStep[] {
  if (steps.length === 0) return [];

  const totalHeight = steps.reduce(
    (sum, item, idx) => sum + stepHeightOf(item.step) + (idx > 0 ? BURN_LAYOUT.ROW_GAP : 0),
    0,
  );

  if (totalHeight <= maxHeight) return steps;

  const activePos = Math.max(
    0,
    steps.findIndex((item) => item.index === activeStepIndex),
  );

  const anchor = steps[activePos];

  if (anchor === undefined) return [];

  let start = activePos;
  let end = activePos;
  let used = stepHeightOf(anchor.step);

  while (start > 0 || end < steps.length - 1) {
    let grew = false;
    const nextItem = steps[end + 1];

    if (nextItem !== undefined) {
      const nextH = stepHeightOf(nextItem.step) + BURN_LAYOUT.ROW_GAP;

      if (used + nextH <= maxHeight) {
        end += 1;
        used += nextH;
        grew = true;
      }
    }

    const prevItem = steps[start - 1];

    if (prevItem !== undefined) {
      const prevH = stepHeightOf(prevItem.step) + BURN_LAYOUT.ROW_GAP;

      if (used + prevH <= maxHeight) {
        start -= 1;
        used += prevH;
        grew = true;
      }
    }

    if (!grew) break;
  }

  return steps.slice(start, end + 1);
}

export function layoutRailRows(
  groups: readonly BurnMarkGroup[],
  activeChapterIndex: number,
  activeStepIndex: number,
  railHeight: number,
): readonly BurnRailRow[] {
  const usableHeight = Math.max(
    BURN_LAYOUT.STEP_ROW_HEIGHT,
    railHeight - BURN_LAYOUT.RAIL_PAD_Y * 2,
  );

  const totalSteps = groups.reduce((sum, group) => sum + group.steps.length, 0);
  const hasChapters = groups.some((group) => group.chapter !== undefined);

  const allHeight = groups.reduce((sum, group, groupIdx) => {
    const chapterGap =
      groupIdx > 0 && group.chapter !== undefined ? BURN_LAYOUT.CHAPTER_TOP_GAP : 0;

    const chapterH =
      group.chapter !== undefined ? BURN_LAYOUT.CHAPTER_ROW_HEIGHT + BURN_LAYOUT.ROW_GAP : 0;

    const stepsH = group.steps.reduce(
      (acc, item) => acc + stepHeightOf(item.step) + BURN_LAYOUT.ROW_GAP,
      0,
    );

    return sum + chapterGap + chapterH + stepsH;
  }, 0);

  const foldOtherChapters =
    hasChapters && (totalSteps > BURN_LAYOUT.MAX_EXPANDED_STEPS || allHeight > usableHeight);

  const rows: BurnRailRow[] = [];
  let y = BURN_LAYOUT.RAIL_PAD_Y;

  if (!foldOtherChapters) {
    if (!hasChapters && allHeight > usableHeight) {
      const flat = groups.flatMap((group) => group.steps);
      const shown = windowedSteps(flat, activeStepIndex, usableHeight);

      for (const item of shown) {
        const height = stepHeightOf(item.step);
        rows.push({
          kind: RAIL_ROW_KIND.STEP,
          text: item.step.text,
          note: item.step.note,
          timestamp: playheadText(item.step.timeMs),
          active: item.index === activeStepIndex,
          y,
          height,
        });
        y += height + BURN_LAYOUT.ROW_GAP;
      }

      return rows;
    }

    for (const [groupIdx, group] of groups.entries()) {
      if (groupIdx > 0 && group.chapter !== undefined) y += BURN_LAYOUT.CHAPTER_TOP_GAP;

      if (group.chapter !== undefined) {
        if (y + BURN_LAYOUT.CHAPTER_ROW_HEIGHT > railHeight - BURN_LAYOUT.RAIL_PAD_Y) break;
        rows.push({
          kind: RAIL_ROW_KIND.CHAPTER,
          text: group.chapter.text,
          active: group.chapterIndex === activeChapterIndex,
          y,
          height: BURN_LAYOUT.CHAPTER_ROW_HEIGHT,
        });
        y += BURN_LAYOUT.CHAPTER_ROW_HEIGHT + BURN_LAYOUT.ROW_GAP;
      }

      for (const item of group.steps) {
        const height = stepHeightOf(item.step);

        if (y + height > railHeight - BURN_LAYOUT.RAIL_PAD_Y) break;
        rows.push({
          kind: RAIL_ROW_KIND.STEP,
          text: item.step.text,
          note: item.step.note,
          timestamp: playheadText(item.step.timeMs),
          active: item.index === activeStepIndex,
          y,
          height,
        });
        y += height + BURN_LAYOUT.ROW_GAP;
      }
    }

    return rows;
  }

  const effectiveActiveChapter =
    activeChapterIndex >= 0
      ? activeChapterIndex
      : (groups.find((group) => group.chapter !== undefined)?.chapterIndex ?? -1);

  const collapsedCount = groups.filter(
    (group) => group.chapter !== undefined && group.chapterIndex !== effectiveActiveChapter,
  ).length;

  const reservedForOtherChapters =
    collapsedCount * (BURN_LAYOUT.CHAPTER_ROW_HEIGHT + BURN_LAYOUT.ROW_GAP) +
    BURN_LAYOUT.CHAPTER_ROW_HEIGHT +
    BURN_LAYOUT.ROW_GAP +
    BURN_LAYOUT.CHAPTER_TOP_GAP * 2;

  const activeStepsBudget = Math.max(
    BURN_LAYOUT.STEP_ROW_HEIGHT,
    usableHeight - reservedForOtherChapters,
  );

  for (const [groupIdx, group] of groups.entries()) {
    if (group.chapter === undefined) continue;

    if (group.chapterIndex !== effectiveActiveChapter) {
      if (y + BURN_LAYOUT.CHAPTER_ROW_HEIGHT > railHeight - BURN_LAYOUT.RAIL_PAD_Y) break;
      rows.push({
        kind: RAIL_ROW_KIND.COLLAPSED_CHAPTER,
        text: group.chapter.text,
        timestamp: playheadText(group.chapter.timeMs),
        y,
        height: BURN_LAYOUT.CHAPTER_ROW_HEIGHT,
      });
      y += BURN_LAYOUT.CHAPTER_ROW_HEIGHT + BURN_LAYOUT.ROW_GAP;
      continue;
    }

    if (groupIdx > 0) y += BURN_LAYOUT.CHAPTER_TOP_GAP;

    if (y + BURN_LAYOUT.CHAPTER_ROW_HEIGHT > railHeight - BURN_LAYOUT.RAIL_PAD_Y) break;
    rows.push({
      kind: RAIL_ROW_KIND.CHAPTER,
      text: group.chapter.text,
      active: true,
      y,
      height: BURN_LAYOUT.CHAPTER_ROW_HEIGHT,
    });
    y += BURN_LAYOUT.CHAPTER_ROW_HEIGHT + BURN_LAYOUT.ROW_GAP;

    const shown = windowedSteps(group.steps, activeStepIndex, activeStepsBudget);

    for (const item of shown) {
      const height = stepHeightOf(item.step);

      if (y + height > railHeight - BURN_LAYOUT.RAIL_PAD_Y) break;
      rows.push({
        kind: RAIL_ROW_KIND.STEP,
        text: item.step.text,
        note: item.step.note,
        timestamp: playheadText(item.step.timeMs),
        active: item.index === activeStepIndex,
        y,
        height,
      });
      y += height + BURN_LAYOUT.ROW_GAP;
    }

    y += BURN_LAYOUT.CHAPTER_TOP_GAP;
  }

  return rows;
}

function buildSegments(
  chapters: readonly ChapterMark[],
  durationMs: number,
  trackX: number,
  trackWidth: number,
): readonly BurnChapterSegment[] {
  if (chapters.length === 0 || durationMs <= 0) {
    return [
      {
        index: 0,
        label: "",
        startMs: 0,
        endMs: Math.max(1, durationMs),
        x: trackX,
        width: trackWidth,
      },
    ];
  }

  const ordered = [...chapters].toSorted((left, right) => left.timeMs - right.timeMs);

  const spans: {
    readonly index: number;
    readonly label: string;
    readonly startMs: number;
    readonly endMs: number;
  }[] = [];

  for (const [index, chapter] of ordered.entries()) {
    const startMs = index === 0 ? 0 : Math.min(durationMs, Math.max(0, chapter.timeMs));
    const next = ordered[index + 1];

    const endMs =
      next === undefined ? durationMs : Math.min(durationMs, Math.max(startMs, next.timeMs));

    spans.push({ index, label: chapter.text, startMs, endMs });
  }

  return spans.map((span, spanIdx) => {
    const x = trackX + Math.round((span.startMs / durationMs) * trackWidth);

    const nextX =
      spanIdx === spans.length - 1
        ? trackX + trackWidth
        : trackX + Math.round((span.endMs / durationMs) * trackWidth) - BURN_LAYOUT.SCRUBBER_GAP;

    const width = Math.max(2, nextX - x);

    return {
      index: span.index,
      label: span.label,
      startMs: span.startMs,
      endMs: span.endMs,
      x,
      width,
    };
  });
}

export function computeBurnLayout(
  sourceWidth: number,
  sourceHeight: number,
  durationMs: number,
  marks: readonly RecordingMark[],
): BurnLayout {
  const safeW = Math.max(2, sourceWidth);
  const safeH = Math.max(2, sourceHeight);

  const scale = Math.min(
    1,
    BURN_LAYOUT.MAX_VIDEO_WIDTH / safeW,
    BURN_LAYOUT.MAX_VIDEO_HEIGHT / safeH,
  );

  const videoWidth = even(safeW * scale);
  const videoHeight = even(safeH * scale);
  const safeDurationMs = Math.max(100, Math.round(durationMs));

  const ordered = [...marks].toSorted((left, right) => left.timeMs - right.timeMs);

  const chapters = ordered.filter(
    (mark): mark is ChapterMark => mark.kind === RECORDING_MARK_KIND.CHAPTER,
  );

  const steps = ordered.filter((mark): mark is StepMark => mark.kind === RECORDING_MARK_KIND.STEP);
  const groups = groupBurnMarks(ordered);
  const hasChapters = chapters.length > 0;

  const scrubberHeight = hasChapters
    ? BURN_LAYOUT.SCRUBBER_HEIGHT_WITH_CHAPTERS
    : BURN_LAYOUT.SCRUBBER_HEIGHT_PLAIN;

  const canvasWidth = even(videoWidth + BURN_LAYOUT.RAIL_WIDTH);
  const canvasHeight = even(videoHeight + scrubberHeight);
  const trackX = BURN_LAYOUT.SCRUBBER_PAD_X;
  const trackY = videoHeight + BURN_LAYOUT.SCRUBBER_TRACK_Y_OFFSET;
  const trackWidth = Math.max(20, videoWidth - BURN_LAYOUT.SCRUBBER_PAD_X * 2);
  const segments = buildSegments(chapters, safeDurationMs, trackX, trackWidth);

  const boundaries = [
    ...new Set([
      0,
      ...ordered.map((mark) => Math.max(0, Math.min(safeDurationMs, Math.round(mark.timeMs)))),
      safeDurationMs,
    ]),
  ].toSorted((left, right) => left - right);

  const intervals: BurnStateInterval[] = [];

  for (let i = 0; i < boundaries.length - 1; i += 1) {
    const startMs = boundaries[i];
    const endMs = boundaries[i + 1];

    if (startMs === undefined || endMs === undefined || endMs <= startMs) continue;
    const activeChapterIndex = activeChapterAt(chapters, startMs);
    const activeStepIndex = activeStepAt(steps, startMs);
    const rows = layoutRailRows(groups, activeChapterIndex, activeStepIndex, canvasHeight);

    intervals.push({
      index: intervals.length,
      startMs,
      endMs,
      activeChapterIndex,
      activeStepIndex,
      rows,
    });
  }

  if (intervals.length === 0) {
    const activeChapterIndex = activeChapterAt(chapters, 0);
    const activeStepIndex = activeStepAt(steps, 0);
    intervals.push({
      index: 0,
      startMs: 0,
      endMs: safeDurationMs,
      activeChapterIndex,
      activeStepIndex,
      rows: layoutRailRows(groups, activeChapterIndex, activeStepIndex, canvasHeight),
    });
  }

  return {
    canvasWidth,
    canvasHeight,
    videoWidth,
    videoHeight,
    railX: videoWidth,
    railWidth: BURN_LAYOUT.RAIL_WIDTH,
    scrubberY: videoHeight,
    scrubberHeight,
    trackX,
    trackY,
    trackWidth,
    trackHeight: BURN_LAYOUT.SCRUBBER_TRACK_HEIGHT,
    durationMs: safeDurationMs,
    hasChapters,
    segments,
    intervals,
  };
}

export function renderBurnOverlaySvg(layout: BurnLayout, state: BurnStateInterval): string {
  const {
    canvasWidth,
    canvasHeight,
    videoWidth,
    videoHeight,
    railX,
    railWidth,
    scrubberY,
    trackY,
    trackHeight,
    hasChapters,
    segments,
  } = layout;

  const segmentCutouts = segments
    .map(
      (seg) =>
        `<rect x="${seg.x}" y="${trackY}" width="${seg.width}" height="${trackHeight}" rx="2" fill="#000000"/>`,
    )
    .join("");

  const chapterLabels = hasChapters
    ? segments
        .flatMap((seg) => {
          const maxChars = Math.floor((seg.width - 4) / 6.2);

          if (maxChars < 3) return [];
          const label = truncateLabel(seg.label, maxChars);

          if (label === "") return [];
          const active = seg.index === state.activeChapterIndex;

          return [
            `<text x="${seg.x}" y="${trackY + trackHeight + 16}" font-family="${FONT_FAMILY}" font-size="11" font-weight="${active ? "600" : "400"}" fill="${active ? BURN_PALETTE.INK : BURN_PALETTE.INK_SUBTLE}">${escapeHtml(label)}</text>`,
          ];
        })
        .join("")
    : "";

  const textLeft = railX + BURN_LAYOUT.RAIL_PAD_X;
  const pillX = railX + BURN_LAYOUT.RAIL_PAD_X - 6;
  const pillW = railWidth - (BURN_LAYOUT.RAIL_PAD_X - 6) * 2;
  const timeRight = railX + railWidth - BURN_LAYOUT.RAIL_PAD_X;

  const railElements = state.rows
    .map((row) => {
      if (row.kind === RAIL_ROW_KIND.CHAPTER) {
        const label = truncateLabel(row.text, 34);

        return `<text x="${textLeft}" y="${row.y + 16}" font-family="${FONT_FAMILY}" font-size="11.5" font-weight="600" fill="${row.active ? BURN_PALETTE.INK : BURN_PALETTE.INK_SUBTLE}">${escapeHtml(label)}</text>`;
      }

      if (row.kind === RAIL_ROW_KIND.COLLAPSED_CHAPTER) {
        const label = truncateLabel(row.text, 28);

        return [
          `<text x="${textLeft}" y="${row.y + 16}" font-family="${FONT_FAMILY}" font-size="11.5" font-weight="500" fill="${BURN_PALETTE.INK_SUBTLE}">${escapeHtml(label)}</text>`,
          `<text x="${timeRight}" y="${row.y + 16}" text-anchor="end" font-family="${FONT_FAMILY}" font-size="10.5" fill="${BURN_PALETTE.INK_SUBTLE}">${escapeHtml(row.timestamp)}</text>`,
        ].join("");
      }

      const title = truncateLabel(row.text, 27);

      const pill = row.active
        ? `<rect x="${pillX}" y="${row.y}" width="${pillW}" height="${row.height}" rx="6" fill="${BURN_PALETTE.TINT}"/>`
        : "";

      const titleEl = `<text x="${textLeft}" y="${row.y + 18}" font-family="${FONT_FAMILY}" font-size="12.5" font-weight="${row.active ? "500" : "400"}" fill="${row.active ? BURN_PALETTE.INK : BURN_PALETTE.INK_MUTED}">${escapeHtml(title)}</text>`;
      const timeEl = `<text x="${timeRight}" y="${row.y + 18}" text-anchor="end" font-family="${FONT_FAMILY}" font-size="11" fill="${BURN_PALETTE.INK_SUBTLE}">${escapeHtml(row.timestamp)}</text>`;

      const noteEl =
        row.note !== undefined && row.note.trim() !== ""
          ? `<text x="${textLeft}" y="${row.y + 33}" font-family="${FONT_FAMILY}" font-size="11" fill="${BURN_PALETTE.INK_SUBTLE}">${escapeHtml(truncateLabel(row.note, 34))}</text>`
          : "";

      return `${pill}${titleEl}${timeEl}${noteEl}`;
    })
    .join("");

  return [
    `<svg xmlns="http://www.w3.org/2000/svg" width="${canvasWidth}" height="${canvasHeight}" viewBox="0 0 ${canvasWidth} ${canvasHeight}">`,
    "<defs>",
    `<mask id="cutout">`,
    `<rect x="0" y="0" width="${canvasWidth}" height="${canvasHeight}" fill="#ffffff"/>`,
    `<rect x="0" y="0" width="${videoWidth}" height="${videoHeight}" fill="#000000"/>`,
    segmentCutouts,
    "</mask>",
    "</defs>",
    `<rect x="0" y="0" width="${canvasWidth}" height="${canvasHeight}" fill="${BURN_PALETTE.SURFACE}" mask="url(#cutout)"/>`,
    `<line x1="${videoWidth + 0.5}" y1="0" x2="${videoWidth + 0.5}" y2="${canvasHeight}" stroke="${BURN_PALETTE.BORDER}" stroke-width="1"/>`,
    `<line x1="0" y1="${scrubberY + 0.5}" x2="${videoWidth}" y2="${scrubberY + 0.5}" stroke="${BURN_PALETTE.BORDER}" stroke-width="1"/>`,
    chapterLabels,
    railElements,
    "</svg>",
  ].join("");
}

export function slackMp4Filename(name: string): string {
  const lower = name.toLowerCase();

  if (lower.endsWith(".mp4")) return name;

  if (lower.endsWith(".webm")) return `${name.slice(0, -5)}.mp4`;

  return `${name}.mp4`;
}

const MAX_DETAILS_CHARS = 4_000;

function escapeMarkdownText(text: string): string {
  return escapeHtml(text.replace(/[\r\n]+/gu, " ").trim())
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

    for (const { step } of group.steps) {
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

const COMPARISON_TABLE_ROW_KIND = {
  CHAPTER: "chapter",
  STEP: "step",
} as const;

type ComparisonBurnTableRow =
  | {
      readonly kind: typeof COMPARISON_TABLE_ROW_KIND.CHAPTER;
      readonly text: string;
      readonly active: boolean;
      readonly y: number;
      readonly height: number;
    }
  | {
      readonly kind: typeof COMPARISON_TABLE_ROW_KIND.STEP;
      readonly timestamp: string;
      readonly text: string;
      readonly beforeCell: PairedStepCell;
      readonly afterCell: PairedStepCell;
      readonly active: boolean;
      readonly y: number;
      readonly height: number;
    };

export interface ComparisonBurnStateInterval {
  readonly index: number;
  readonly startMs: number;
  readonly endMs: number;
  readonly activeChapterIndex: number;
  readonly activeStepIndex: number;
  readonly rows: readonly ComparisonBurnTableRow[];
}

interface ComparisonBurnPanel {
  readonly x: number;
  readonly labelY: number;
  readonly videoY: number;
}

export interface ComparisonBurnLayout {
  readonly canvasWidth: number;
  readonly canvasHeight: number;
  readonly headerHeight: number;
  readonly sideWidth: number;
  readonly sideHeight: number;
  readonly stacked: boolean;
  readonly before: ComparisonBurnPanel;
  readonly after: ComparisonBurnPanel;
  readonly scrubberY: number;
  readonly scrubberHeight: number;
  readonly trackX: number;
  readonly trackY: number;
  readonly trackWidth: number;
  readonly trackHeight: number;
  readonly tableY: number;
  readonly tableHeight: number;
  readonly beforeLabel: string;
  readonly afterLabel: string;
  readonly durationMs: number;
  readonly hasChapters: boolean;
  readonly segments: readonly BurnChapterSegment[];
  readonly intervals: readonly ComparisonBurnStateInterval[];
}

function comparisonSideHeading(prefix: string, label: string): string {
  return label.toLowerCase() === prefix.toLowerCase() ? prefix : `${prefix} · ${label}`;
}

export function computeComparisonBurnLayout(options: {
  readonly beforeWidth: number;
  readonly beforeHeight: number;
  readonly beforeDurationMs: number;
  readonly beforeMarks: readonly RecordingMark[];
  readonly afterWidth: number;
  readonly afterHeight: number;
  readonly afterDurationMs: number;
  readonly afterMarks: readonly RecordingMark[];
  readonly beforeLabel?: string | undefined;
  readonly afterLabel?: string | undefined;
}): ComparisonBurnLayout {
  const sideWidth = even(Math.max(2, options.afterWidth, options.beforeWidth));
  const sideHeight = even(Math.max(2, options.afterHeight, options.beforeHeight));
  const stacked = sideWidth > sideHeight;

  const durationMs = Math.max(
    100,
    Math.round(Math.max(options.beforeDurationMs, options.afterDurationMs)),
  );

  const beforeLabel = options.beforeLabel ?? RECORDING_COMPARISON_LABEL.BEFORE;
  const afterLabel = options.afterLabel ?? RECORDING_COMPARISON_LABEL.AFTER;

  const paired = pairRecordingMarks(options.beforeMarks, options.afterMarks);
  const hasChapters = paired.chapters.length > 0;
  const headerHeight = COMPARISON_BURN_LAYOUT.HEADER_HEIGHT;
  const before: ComparisonBurnPanel = { x: 0, labelY: 0, videoY: headerHeight };

  const after: ComparisonBurnPanel = stacked
    ? { x: 0, labelY: headerHeight + sideHeight, videoY: headerHeight * 2 + sideHeight }
    : { x: sideWidth, labelY: 0, videoY: headerHeight };

  const scrubberY = after.videoY + sideHeight;

  const scrubberHeight = hasChapters
    ? BURN_LAYOUT.SCRUBBER_HEIGHT_WITH_CHAPTERS
    : BURN_LAYOUT.SCRUBBER_HEIGHT_PLAIN;

  const canvasWidth = stacked ? sideWidth : sideWidth * 2;
  const trackX = BURN_LAYOUT.SCRUBBER_PAD_X;
  const trackY = scrubberY + BURN_LAYOUT.SCRUBBER_TRACK_Y_OFFSET;
  const trackWidth = Math.max(20, canvasWidth - BURN_LAYOUT.SCRUBBER_PAD_X * 2);

  const chapterMarks: ChapterMark[] = paired.chapters.map((chapter) => ({
    kind: RECORDING_MARK_KIND.CHAPTER,
    timeMs: chapter.timeMs,
    text: chapter.text,
  }));

  const segments = buildSegments(chapterMarks, durationMs, trackX, trackWidth);
  const tableY = scrubberY + scrubberHeight;

  const visibleStepCount = Math.min(paired.steps.length, COMPARISON_BURN_LAYOUT.MAX_TABLE_STEPS);
  let remainingSteps = visibleStepCount;

  const staticRows: (
    | {
        readonly kind: typeof COMPARISON_TABLE_ROW_KIND.CHAPTER;
        readonly chapterIndex: number;
        readonly text: string;
        readonly y: number;
        readonly height: number;
      }
    | {
        readonly kind: typeof COMPARISON_TABLE_ROW_KIND.STEP;
        readonly stepIndex: number;
        readonly timestamp: string;
        readonly text: string;
        readonly beforeCell: PairedStepCell;
        readonly afterCell: PairedStepCell;
        readonly y: number;
        readonly height: number;
      }
  )[] = [];

  let cursorY =
    tableY + COMPARISON_BURN_LAYOUT.TABLE_HEADER_HEIGHT + COMPARISON_BURN_LAYOUT.TABLE_PAD_Y;

  for (const group of paired.groups) {
    if (remainingSteps <= 0 && group.steps.length > 0) break;

    if (group.chapter !== undefined) {
      staticRows.push({
        kind: COMPARISON_TABLE_ROW_KIND.CHAPTER,
        chapterIndex: group.chapter.index,
        text: group.chapter.text,
        y: cursorY,
        height: COMPARISON_BURN_LAYOUT.TABLE_CHAPTER_HEIGHT,
      });
      cursorY += COMPARISON_BURN_LAYOUT.TABLE_CHAPTER_HEIGHT + BURN_LAYOUT.ROW_GAP;
    }

    for (const step of group.steps) {
      if (remainingSteps <= 0) break;
      staticRows.push({
        kind: COMPARISON_TABLE_ROW_KIND.STEP,
        stepIndex: step.index,
        timestamp: playheadText(step.timeMs),
        text: step.text,
        beforeCell: pairedStepCell(step, RECORDING_COMPARISON_SIDE.BEFORE),
        afterCell: pairedStepCell(step, RECORDING_COMPARISON_SIDE.AFTER),
        y: cursorY,
        height: COMPARISON_BURN_LAYOUT.TABLE_STEP_HEIGHT,
      });
      cursorY += COMPARISON_BURN_LAYOUT.TABLE_STEP_HEIGHT + BURN_LAYOUT.ROW_GAP;
      remainingSteps -= 1;
    }
  }

  const tableHeight =
    staticRows.length === 0 ? 0 : cursorY - tableY + COMPARISON_BURN_LAYOUT.TABLE_PAD_Y;

  const canvasHeight = even(tableY + tableHeight);

  const boundaries = [
    ...new Set([
      0,
      ...paired.chapters.map((chapter) =>
        Math.max(0, Math.min(durationMs, Math.round(chapter.timeMs))),
      ),
      ...paired.steps.map((step) => Math.max(0, Math.min(durationMs, Math.round(step.timeMs)))),
      durationMs,
    ]),
  ].toSorted((left, right) => left - right);

  const activeChapterAtMs = (ms: number): number => {
    let active = paired.chapters[0]?.index ?? -1;

    for (const chapter of paired.chapters) {
      if (chapter.timeMs <= ms) active = chapter.index;
    }

    return active;
  };

  const activeStepAtMs = (ms: number): number => {
    let active = -1;
    let bestTimeMs = -1;

    for (const step of paired.steps) {
      if (step.timeMs <= ms && step.timeMs >= bestTimeMs) {
        active = step.index;
        bestTimeMs = step.timeMs;
      }
    }

    return active;
  };

  const buildRows = (
    activeChapterIndex: number,
    activeStepIndex: number,
  ): ComparisonBurnTableRow[] =>
    staticRows.map((row) =>
      row.kind === COMPARISON_TABLE_ROW_KIND.CHAPTER
        ? {
            kind: COMPARISON_TABLE_ROW_KIND.CHAPTER,
            text: row.text,
            active: row.chapterIndex === activeChapterIndex,
            y: row.y,
            height: row.height,
          }
        : {
            kind: COMPARISON_TABLE_ROW_KIND.STEP,
            timestamp: row.timestamp,
            text: row.text,
            beforeCell: row.beforeCell,
            afterCell: row.afterCell,
            active: row.stepIndex === activeStepIndex,
            y: row.y,
            height: row.height,
          },
    );

  const intervals: ComparisonBurnStateInterval[] = [];

  for (let i = 0; i < boundaries.length - 1; i += 1) {
    const startMs = boundaries[i];
    const endMs = boundaries[i + 1];

    if (startMs === undefined || endMs === undefined || endMs <= startMs) continue;
    const activeChapterIndex = activeChapterAtMs(startMs);
    const activeStepIndex = activeStepAtMs(startMs);

    intervals.push({
      index: intervals.length,
      startMs,
      endMs,
      activeChapterIndex,
      activeStepIndex,
      rows: buildRows(activeChapterIndex, activeStepIndex),
    });
  }

  if (intervals.length === 0) {
    const activeChapterIndex = activeChapterAtMs(0);
    const activeStepIndex = activeStepAtMs(0);

    intervals.push({
      index: 0,
      startMs: 0,
      endMs: durationMs,
      activeChapterIndex,
      activeStepIndex,
      rows: buildRows(activeChapterIndex, activeStepIndex),
    });
  }

  return {
    canvasWidth,
    canvasHeight,
    headerHeight,
    sideWidth,
    sideHeight,
    stacked,
    before,
    after,
    scrubberY,
    scrubberHeight,
    trackX,
    trackY,
    trackWidth,
    trackHeight: BURN_LAYOUT.SCRUBBER_TRACK_HEIGHT,
    tableY,
    tableHeight,
    beforeLabel,
    afterLabel,
    durationMs,
    hasChapters,
    segments,
    intervals,
  };
}

function comparisonNoteSvg(
  cell: PairedStepCell,
  x: number,
  y: number,
  active: boolean,
  maxChars: number,
): string {
  const absent = cell.kind === PAIRED_STEP_CELL_KIND.ABSENT;
  const fill = active && !absent ? BURN_PALETTE.INK : BURN_PALETTE.INK_SUBTLE;
  const style = absent ? ' font-style="italic"' : "";

  return `<text x="${x}" y="${y}" font-family="${FONT_FAMILY}" font-size="11.5"${style} fill="${fill}">${escapeHtml(truncateLabel(cell.text, maxChars))}</text>`;
}

export function renderComparisonBurnOverlaySvg(
  layout: ComparisonBurnLayout,
  state: ComparisonBurnStateInterval,
): string {
  const {
    canvasWidth,
    canvasHeight,
    headerHeight,
    sideWidth,
    sideHeight,
    stacked,
    before,
    after,
    scrubberY,
    trackY,
    trackHeight,
    tableY,
    tableHeight,
    beforeLabel,
    afterLabel,
    hasChapters,
    segments,
  } = layout;

  const beforeHeading = comparisonSideHeading("Before", beforeLabel);
  const afterHeading = comparisonSideHeading("After", afterLabel);

  const segmentCutouts = segments
    .map(
      (seg) =>
        `<rect x="${seg.x}" y="${trackY}" width="${seg.width}" height="${trackHeight}" rx="2" fill="#000000"/>`,
    )
    .join("");

  const chapterLabels = hasChapters
    ? segments
        .flatMap((seg) => {
          const maxChars = Math.floor((seg.width - 4) / 6.2);

          if (maxChars < 3) return [];
          const label = truncateLabel(seg.label, maxChars);

          if (label === "") return [];
          const active = seg.index === state.activeChapterIndex;

          return [
            `<text x="${seg.x}" y="${trackY + trackHeight + 16}" font-family="${FONT_FAMILY}" font-size="11" font-weight="${active ? "600" : "400"}" fill="${active ? BURN_PALETTE.INK : BURN_PALETTE.INK_SUBTLE}">${escapeHtml(label)}</text>`,
          ];
        })
        .join("")
    : "";

  const padX = COMPARISON_BURN_LAYOUT.TABLE_PAD_X;
  const usableW = Math.max(200, canvasWidth - padX * 2);
  const timeX = padX;
  const stepX = padX + 54;
  const colSpan = Math.floor((usableW - 54) / 3);
  const beforeX = stepX + colSpan + 12;
  const afterXCol = beforeX + colSpan;
  const stepMaxChars = Math.max(12, Math.floor((colSpan - 8) / 6.6));
  const noteMaxChars = Math.max(12, Math.floor((colSpan - 12) / 6.4));

  const tableHeader =
    tableHeight > 0
      ? [
          `<line x1="0" y1="${tableY + 0.5}" x2="${canvasWidth}" y2="${tableY + 0.5}" stroke="${BURN_PALETTE.BORDER}" stroke-width="1"/>`,
          `<rect x="0" y="${tableY + 1}" width="${canvasWidth}" height="${COMPARISON_BURN_LAYOUT.TABLE_HEADER_HEIGHT - 1}" fill="${BURN_PALETTE.TINT}"/>`,
          `<text x="${timeX}" y="${tableY + 17}" font-family="${FONT_FAMILY}" font-size="11" font-weight="500" fill="${BURN_PALETTE.INK_SUBTLE}">Time</text>`,
          `<text x="${stepX}" y="${tableY + 17}" font-family="${FONT_FAMILY}" font-size="11" font-weight="500" fill="${BURN_PALETTE.INK_SUBTLE}">Step</text>`,
          `<text x="${beforeX}" y="${tableY + 17}" font-family="${FONT_FAMILY}" font-size="11" font-weight="500" fill="${BURN_PALETTE.INK_SUBTLE}">${escapeHtml(truncateLabel(beforeHeading, noteMaxChars))}</text>`,
          `<text x="${afterXCol}" y="${tableY + 17}" font-family="${FONT_FAMILY}" font-size="11" font-weight="500" fill="${BURN_PALETTE.INK_SUBTLE}">${escapeHtml(truncateLabel(afterHeading, noteMaxChars))}</text>`,
          `<line x1="0" y1="${tableY + COMPARISON_BURN_LAYOUT.TABLE_HEADER_HEIGHT + 0.5}" x2="${canvasWidth}" y2="${tableY + COMPARISON_BURN_LAYOUT.TABLE_HEADER_HEIGHT + 0.5}" stroke="${BURN_PALETTE.BORDER}" stroke-width="1"/>`,
        ].join("")
      : "";

  const pillX = padX - 6;
  const pillW = canvasWidth - (padX - 6) * 2;

  const tableRows = state.rows
    .map((row) => {
      if (row.kind === COMPARISON_TABLE_ROW_KIND.CHAPTER) {
        return `<text x="${timeX}" y="${row.y + 16}" font-family="${FONT_FAMILY}" font-size="11.5" font-weight="600" fill="${row.active ? BURN_PALETTE.INK : BURN_PALETTE.INK_SUBTLE}">${escapeHtml(truncateLabel(row.text, 60))}</text>`;
      }

      const pill = row.active
        ? `<rect x="${pillX}" y="${row.y}" width="${pillW}" height="${row.height}" rx="6" fill="${BURN_PALETTE.TINT}"/>`
        : "";

      const textY = row.y + 18;
      const timeEl = `<text x="${timeX}" y="${textY}" font-family="${FONT_FAMILY}" font-size="11" fill="${BURN_PALETTE.INK_SUBTLE}">${escapeHtml(row.timestamp)}</text>`;
      const stepEl = `<text x="${stepX}" y="${textY}" font-family="${FONT_FAMILY}" font-size="12" font-weight="${row.active ? "500" : "400"}" fill="${row.active ? BURN_PALETTE.INK : BURN_PALETTE.INK_MUTED}">${escapeHtml(truncateLabel(row.text, stepMaxChars))}</text>`;
      const beforeEl = comparisonNoteSvg(row.beforeCell, beforeX, textY, row.active, noteMaxChars);
      const afterEl = comparisonNoteSvg(row.afterCell, afterXCol, textY, row.active, noteMaxChars);

      return `${pill}${timeEl}${stepEl}${beforeEl}${afterEl}`;
    })
    .join("");

  return [
    `<svg xmlns="http://www.w3.org/2000/svg" width="${canvasWidth}" height="${canvasHeight}" viewBox="0 0 ${canvasWidth} ${canvasHeight}">`,
    "<defs>",
    `<mask id="cutout">`,
    `<rect x="0" y="0" width="${canvasWidth}" height="${canvasHeight}" fill="#ffffff"/>`,
    `<rect x="${before.x}" y="${before.videoY}" width="${sideWidth}" height="${sideHeight}" fill="#000000"/>`,
    `<rect x="${after.x}" y="${after.videoY}" width="${sideWidth}" height="${sideHeight}" fill="#000000"/>`,
    segmentCutouts,
    "</mask>",
    "</defs>",
    `<rect x="0" y="0" width="${canvasWidth}" height="${canvasHeight}" fill="${BURN_PALETTE.SURFACE}" mask="url(#cutout)"/>`,
    `<text x="${before.x + padX}" y="${before.labelY + 19}" font-family="${FONT_FAMILY}" font-size="12" font-weight="600" fill="${BURN_PALETTE.INK}">${escapeHtml(beforeHeading)}</text>`,
    `<text x="${after.x + padX}" y="${after.labelY + 19}" font-family="${FONT_FAMILY}" font-size="12" font-weight="600" fill="${BURN_PALETTE.INK}">${escapeHtml(afterHeading)}</text>`,
    `<line x1="0" y1="${headerHeight + 0.5}" x2="${canvasWidth}" y2="${headerHeight + 0.5}" stroke="${BURN_PALETTE.BORDER}" stroke-width="1"/>`,
    stacked
      ? `<line x1="0" y1="${after.labelY + 0.5}" x2="${canvasWidth}" y2="${after.labelY + 0.5}" stroke="${BURN_PALETTE.BORDER}" stroke-width="1"/><line x1="0" y1="${after.videoY + 0.5}" x2="${canvasWidth}" y2="${after.videoY + 0.5}" stroke="${BURN_PALETTE.BORDER}" stroke-width="1"/>`
      : `<line x1="${after.x + 0.5}" y1="0" x2="${after.x + 0.5}" y2="${scrubberY}" stroke="${BURN_PALETTE.BORDER}" stroke-width="1"/>`,
    `<line x1="0" y1="${scrubberY + 0.5}" x2="${canvasWidth}" y2="${scrubberY + 0.5}" stroke="${BURN_PALETTE.BORDER}" stroke-width="1"/>`,
    chapterLabels,
    tableHeader,
    tableRows,
    "</svg>",
  ].join("");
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
