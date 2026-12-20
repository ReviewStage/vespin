import { RECORDING_MARK_KIND } from "@repo/features/recording-wire";
import { playheadText } from "@repo/features/time-format";
import { countWords, type Noun } from "@repo/features/words";
import type { SliderSegment } from "../slider/slider.js";

const MS_PER_SECOND = 1_000;

const NOUN = {
  COMMENT: { one: "comment", many: "comments" },
} as const satisfies Record<string, Noun>;

export const RECORDING_COMMENT_NOUN = NOUN.COMMENT;

export { recordingSteps } from "@repo/features/recording-marks";

export { RECORDING_MARK_KIND } from "@repo/features/recording-wire";

export interface RecordingChapterMark {
  readonly kind: typeof RECORDING_MARK_KIND.CHAPTER;
  readonly title: string;
  readonly timeMs: number;
}

export interface RecordingStepMark {
  readonly kind: typeof RECORDING_MARK_KIND.STEP;
  readonly text: string;
  readonly timeMs: number;
  readonly note?: string | undefined;
}

export type RecordingMark = RecordingChapterMark | RecordingStepMark;

export function recordingChapters(
  marks: readonly RecordingMark[],
): readonly RecordingChapterMark[] {
  return marks.filter(
    (mark): mark is RecordingChapterMark => mark.kind === RECORDING_MARK_KIND.CHAPTER,
  );
}

export function chapterCommentCounts(
  chapters: readonly RecordingChapterMark[],
  commentTimesMs: readonly number[],
): ReadonlyMap<RecordingChapterMark, number> {
  const ordered = [...chapters].sort((left, right) => left.timeMs - right.timeMs);
  const counts = new Map<RecordingChapterMark, number>();

  for (const [index, chapter] of ordered.entries()) {
    const startMs = index === 0 ? Number.NEGATIVE_INFINITY : chapter.timeMs;
    const endMs = ordered[index + 1]?.timeMs ?? Number.POSITIVE_INFINITY;

    counts.set(
      chapter,
      commentTimesMs.filter((timeMs) => timeMs >= startMs && timeMs < endMs).length,
    );
  }

  return counts;
}

export function chapterSegments(
  chapters: readonly RecordingChapterMark[],
  durationMs: number,
  commentTimesMs: readonly number[] = [],
): readonly SliderSegment[] {
  if (chapters.length === 0 || durationMs <= 0) return [];

  const ordered = [...chapters].sort((left, right) => left.timeMs - right.timeMs);
  const comments = chapterCommentCounts(ordered, commentTimesMs);

  return ordered.map((chapter, index) => {
    const startMs = index === 0 ? 0 : Math.min(durationMs, Math.max(0, chapter.timeMs));
    const next = ordered[index + 1];

    const endMs =
      next === undefined ? durationMs : Math.min(durationMs, Math.max(startMs, next.timeMs));

    const commented = comments.get(chapter) ?? 0;

    return {
      label: chapter.title,
      start: startMs / MS_PER_SECOND,
      end: endMs / MS_PER_SECOND,
      valueText: playheadText(startMs),
      note: commented > 0 ? countWords(commented, NOUN.COMMENT) : undefined,
    };
  });
}
