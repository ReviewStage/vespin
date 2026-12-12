import type { RecordingMark } from "@repo/features/recording-wire";
import type { RecordingNavigation } from "./recording-marks.js";

export const RECORDING_COMPRESSION = {
  LEAD_MS: 500,
  TRAIL_MS: 1_300,
  IDLE_THRESHOLD_MS: 1_000,
  FAST_IDLE_THRESHOLD_MS: 20_000,
  NORMAL_SPEED: 1,
  FAST_SPEED: 4,
  TURBO_SPEED: 8,
} as const;

export type RecordingSpeed =
  | typeof RECORDING_COMPRESSION.NORMAL_SPEED
  | typeof RECORDING_COMPRESSION.FAST_SPEED
  | typeof RECORDING_COMPRESSION.TURBO_SPEED;

export interface RecordingTimelineSegment {
  readonly sourceStartMs: number;
  readonly sourceEndMs: number;
  readonly compressedStartMs: number;
  readonly compressedEndMs: number;
  readonly speed: RecordingSpeed;
}

export interface CompressedRecordingTimeline {
  readonly sourceDurationMs: number;
  readonly compressedDurationMs: number;
  readonly segments: readonly RecordingTimelineSegment[];
}

interface TimeWindow {
  start: number;
  end: number;
}

interface MutableSegment {
  sourceStartMs: number;
  sourceEndMs: number;
  compressedStartMs: number;
  compressedEndMs: number;
  speed: RecordingSpeed;
}

function idleSpeed(gapMs: number): RecordingSpeed {
  if (gapMs > RECORDING_COMPRESSION.FAST_IDLE_THRESHOLD_MS) {
    return RECORDING_COMPRESSION.TURBO_SPEED;
  }

  if (gapMs > RECORDING_COMPRESSION.IDLE_THRESHOLD_MS) {
    return RECORDING_COMPRESSION.FAST_SPEED;
  }

  return RECORDING_COMPRESSION.NORMAL_SPEED;
}

function activeWindows(
  sourceDurationMs: number,
  activityTimesMs: readonly number[],
): readonly TimeWindow[] {
  const raw: TimeWindow[] = [];

  for (const atMs of activityTimesMs) {
    if (!Number.isFinite(atMs)) continue;
    const start = Math.max(0, atMs - RECORDING_COMPRESSION.LEAD_MS);
    const end = Math.min(sourceDurationMs, atMs + RECORDING_COMPRESSION.TRAIL_MS);

    if (end > start) raw.push({ start, end });
  }

  if (raw.length === 0) return [];
  raw.sort((left, right) => left.start - right.start || left.end - right.end);

  const merged: TimeWindow[] = [];

  for (const window of raw) {
    const previous = merged.at(-1);

    if (previous !== undefined && window.start <= previous.end) {
      if (window.end > previous.end) previous.end = window.end;
    } else {
      merged.push({ start: window.start, end: window.end });
    }
  }

  return merged;
}

function appendSegment(
  segments: MutableSegment[],
  sourceStartMs: number,
  sourceEndMs: number,
  speed: RecordingSpeed,
): void {
  if (sourceEndMs <= sourceStartMs) return;
  const previous = segments.at(-1);

  if (
    previous !== undefined &&
    previous.speed === speed &&
    previous.sourceEndMs === sourceStartMs
  ) {
    previous.sourceEndMs = sourceEndMs;
    previous.compressedEndMs =
      previous.compressedStartMs + (sourceEndMs - previous.sourceStartMs) / speed;

    return;
  }

  const compressedStartMs = previous === undefined ? 0 : previous.compressedEndMs;
  const compressedEndMs = compressedStartMs + (sourceEndMs - sourceStartMs) / speed;

  segments.push({ sourceStartMs, sourceEndMs, compressedStartMs, compressedEndMs, speed });
}

export function compressRecordingTimeline(
  sourceDurationMs: number,
  activityTimesMs: readonly number[],
): CompressedRecordingTimeline {
  if (!Number.isFinite(sourceDurationMs) || sourceDurationMs <= 0) {
    return { sourceDurationMs: 0, compressedDurationMs: 0, segments: [] };
  }

  const windows = activeWindows(sourceDurationMs, activityTimesMs);
  const segments: MutableSegment[] = [];
  let cursor = 0;

  for (const window of windows) {
    if (window.start > cursor) {
      appendSegment(segments, cursor, window.start, idleSpeed(window.start - cursor));
    }

    appendSegment(segments, window.start, window.end, RECORDING_COMPRESSION.NORMAL_SPEED);
    cursor = window.end;
  }

  if (cursor < sourceDurationMs) {
    appendSegment(segments, cursor, sourceDurationMs, idleSpeed(sourceDurationMs - cursor));
  }

  const compressedDurationMs = segments.at(-1)?.compressedEndMs ?? 0;

  return { sourceDurationMs, compressedDurationMs, segments };
}

export function mapSourceTimeMs(
  timeline: CompressedRecordingTimeline,
  sourceTimeMs: number,
): number {
  if (timeline.segments.length === 0 || timeline.sourceDurationMs <= 0) return 0;
  const clamped = Math.max(0, Math.min(timeline.sourceDurationMs, sourceTimeMs));

  if (clamped === 0) return 0;

  if (clamped >= timeline.sourceDurationMs) return timeline.compressedDurationMs;

  let low = 0;
  let high = timeline.segments.length - 1;

  while (low <= high) {
    const mid = (low + high) >>> 1;
    const segment = timeline.segments[mid];

    if (segment === undefined) break;

    if (clamped < segment.sourceStartMs) {
      high = mid - 1;
    } else if (clamped > segment.sourceEndMs) {
      low = mid + 1;
    } else {
      return segment.compressedStartMs + (clamped - segment.sourceStartMs) / segment.speed;
    }
  }

  return timeline.compressedDurationMs;
}

export function mapCompressedTimeMs(
  timeline: CompressedRecordingTimeline,
  compressedTimeMs: number,
): number {
  if (timeline.segments.length === 0 || timeline.compressedDurationMs <= 0) return 0;
  const clamped = Math.max(0, Math.min(timeline.compressedDurationMs, compressedTimeMs));

  if (clamped === 0) return 0;

  if (clamped >= timeline.compressedDurationMs) return timeline.sourceDurationMs;

  let low = 0;
  let high = timeline.segments.length - 1;

  while (low <= high) {
    const mid = (low + high) >>> 1;
    const segment = timeline.segments[mid];

    if (segment === undefined) break;

    if (clamped < segment.compressedStartMs) {
      high = mid - 1;
    } else if (clamped > segment.compressedEndMs) {
      low = mid + 1;
    } else {
      return segment.sourceStartMs + (clamped - segment.compressedStartMs) * segment.speed;
    }
  }

  return timeline.sourceDurationMs;
}

function clampCompressedMs(timeline: CompressedRecordingTimeline, sourceTimeMs: number): number {
  const maxMs = Math.max(0, Math.round(timeline.compressedDurationMs));

  return Math.max(0, Math.min(maxMs, Math.round(mapSourceTimeMs(timeline, sourceTimeMs))));
}

export function remapRecordingMarks(
  marks: readonly RecordingMark[],
  timeline: CompressedRecordingTimeline,
): readonly RecordingMark[] {
  return marks
    .map((mark) => ({ ...mark, timeMs: clampCompressedMs(timeline, mark.timeMs) }))
    .toSorted((left, right) => left.timeMs - right.timeMs);
}

export function remapRecordingNavigations(
  navigations: readonly RecordingNavigation[],
  timeline: CompressedRecordingTimeline,
): readonly RecordingNavigation[] {
  return navigations
    .map((nav) => ({ ...nav, timeMs: clampCompressedMs(timeline, nav.timeMs) }))
    .toSorted((left, right) => left.timeMs - right.timeMs);
}

export const RECORDING_TIMELINE_SOURCE = `
const COMPRESSION = ${JSON.stringify(RECORDING_COMPRESSION)};
const idleSpeed = (gapMs) =>
  gapMs > COMPRESSION.FAST_IDLE_THRESHOLD_MS
    ? COMPRESSION.TURBO_SPEED
    : gapMs > COMPRESSION.IDLE_THRESHOLD_MS
      ? COMPRESSION.FAST_SPEED
      : COMPRESSION.NORMAL_SPEED;
const buildTimeline = (sourceDurationMs, activityTimesMs) => {
  if (!Number.isFinite(sourceDurationMs) || sourceDurationMs <= 0) {
    return { sourceDurationMs: 0, compressedDurationMs: 0, segments: [] };
  }
  const raw = [];
  for (const atMs of activityTimesMs) {
    if (!Number.isFinite(atMs)) continue;
    const start = Math.max(0, atMs - COMPRESSION.LEAD_MS);
    const end = Math.min(sourceDurationMs, atMs + COMPRESSION.TRAIL_MS);
    if (end > start) raw.push({ start, end });
  }
  raw.sort((a, b) => a.start - b.start || a.end - b.end);
  const windows = [];
  for (const w of raw) {
    const prev = windows[windows.length - 1];
    if (prev && w.start <= prev.end) {
      if (w.end > prev.end) prev.end = w.end;
    } else {
      windows.push({ start: w.start, end: w.end });
    }
  }
  const segments = [];
  const pushSeg = (sourceStartMs, sourceEndMs, speed) => {
    if (sourceEndMs <= sourceStartMs) return;
    const prev = segments[segments.length - 1];
    if (prev && prev.speed === speed && prev.sourceEndMs === sourceStartMs) {
      prev.sourceEndMs = sourceEndMs;
      prev.compressedEndMs = prev.compressedStartMs + (sourceEndMs - prev.sourceStartMs) / speed;
      return;
    }
    const compressedStartMs = prev ? prev.compressedEndMs : 0;
    segments.push({
      sourceStartMs,
      sourceEndMs,
      compressedStartMs,
      compressedEndMs: compressedStartMs + (sourceEndMs - sourceStartMs) / speed,
      speed,
    });
  };
  let cursor = 0;
  for (const w of windows) {
    if (w.start > cursor) pushSeg(cursor, w.start, idleSpeed(w.start - cursor));
    pushSeg(w.start, w.end, COMPRESSION.NORMAL_SPEED);
    cursor = w.end;
  }
  if (cursor < sourceDurationMs) pushSeg(cursor, sourceDurationMs, idleSpeed(sourceDurationMs - cursor));
  const last = segments[segments.length - 1];
  return { sourceDurationMs, compressedDurationMs: last ? last.compressedEndMs : 0, segments };
};
const mapSourceMs = (timeline, sourceTimeMs) => {
  const segs = timeline.segments;
  if (segs.length === 0 || timeline.sourceDurationMs <= 0) return 0;
  const clamped = Math.max(0, Math.min(timeline.sourceDurationMs, sourceTimeMs));
  if (clamped === 0) return 0;
  if (clamped >= timeline.sourceDurationMs) return timeline.compressedDurationMs;
  let low = 0;
  let high = segs.length - 1;
  while (low <= high) {
    const mid = (low + high) >>> 1;
    const seg = segs[mid];
    if (clamped < seg.sourceStartMs) high = mid - 1;
    else if (clamped > seg.sourceEndMs) low = mid + 1;
    else return seg.compressedStartMs + (clamped - seg.sourceStartMs) / seg.speed;
  }
  return timeline.compressedDurationMs;
};
const mapCompressedMs = (timeline, compressedTimeMs) => {
  const segs = timeline.segments;
  if (segs.length === 0 || timeline.compressedDurationMs <= 0) return 0;
  const clamped = Math.max(0, Math.min(timeline.compressedDurationMs, compressedTimeMs));
  if (clamped === 0) return 0;
  if (clamped >= timeline.compressedDurationMs) return timeline.sourceDurationMs;
  let low = 0;
  let high = segs.length - 1;
  while (low <= high) {
    const mid = (low + high) >>> 1;
    const seg = segs[mid];
    if (clamped < seg.compressedStartMs) high = mid - 1;
    else if (clamped > seg.compressedEndMs) low = mid + 1;
    else return seg.sourceStartMs + (clamped - seg.compressedStartMs) * seg.speed;
  }
  return timeline.sourceDurationMs;
};
`;
