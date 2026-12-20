import {
  SENTRY_CALL_SPAN,
  SENTRY_LOOP_STALL_ATTRIBUTE,
  SENTRY_SURFACE_SPAN,
  SENTRY_WINDOW_SPAN,
} from "@repo/features/sentry-tracing";
import type { SurfaceOpenAttributes } from "@repo/features/surface-open";
import type { LiveSealError } from "@repo/host/app-state";
import { listenRowPresses } from "@repo/ui/list-row-presses";
import { useCallback, useRef } from "react";

export const PANEL_SPAN = {
  TASK_OPEN: "task.open",
  TRANSCRIPT_FIRST_PAINT: "transcript.first_paint",
  TRANSCRIPT_CAUGHT_UP: "transcript.caught_up",
  WINDOW_FIRST_PAINT: SENTRY_WINDOW_SPAN.FIRST_PAINT,
  WINDOW_FIRST_USABLE: SENTRY_WINDOW_SPAN.FIRST_USABLE,
  KEYSTROKE_COMPOSER: "keystroke.composer",
  KEYSTROKE_COMMAND_PALETTE: "keystroke.command_palette",
  KEYSTROKE_INBOX_ANSWER: "keystroke.inbox_answer",
  ROW_PRESS: "press.row",
  SURFACE_OPEN: SENTRY_SURFACE_SPAN.OPEN,
  VOICE_CALL_ENDED: SENTRY_CALL_SPAN.ENDED,
} as const;

type PanelSpanName = (typeof PANEL_SPAN)[keyof typeof PANEL_SPAN];

type WindowSpanName = typeof PANEL_SPAN.WINDOW_FIRST_PAINT | typeof PANEL_SPAN.WINDOW_FIRST_USABLE;

export type KeystrokeSpanName =
  | typeof PANEL_SPAN.KEYSTROKE_COMPOSER
  | typeof PANEL_SPAN.KEYSTROKE_COMMAND_PALETTE
  | typeof PANEL_SPAN.KEYSTROKE_INBOX_ANSWER;

export const PANEL_SPAN_ATTRIBUTE = {
  MESSAGE_COUNT: "transcript.message_count",
  HELD_BYTES: "transcript.held_bytes",
  CACHE_HIT: "transcript.cache_hit",
  HOST_WAIT: "transcript.host_wait_ms",
  REQUEST: "transcript.request_ms",
  LAY: "transcript.lay_ms",
  WINDOW: "transcript.window_ms",
  HOST_STALL: SENTRY_LOOP_STALL_ATTRIBUTE,
  NEWEST: "transcript.newest_ms",
  FIRST_ROWS: "transcript.first_rows_ms",
  LIVE_SEAL: "transcript.live_seal_ms",
  LIVE_ROWS: "transcript.live_rows_ms",
  LIVE_SEAL_ATTEMPTS: "transcript.live_seal_attempts",
  DESCRIPTION_CHARS: "task.description_chars",
  TASK_COUNT: "window.task_count",
  ITEM_COUNT: "inbox.item_count",
  HELD: "inbox.held",
  INPUT_DELAY: "keystroke.input_delay_ms",
  PROCESSING: "keystroke.processing_ms",
  FRAME_WAIT: "keystroke.frame_wait_ms",
  FRAME_MAIN: "keystroke.frame_main_ms",
  PRESENT: "keystroke.present_ms",
  REFRESH_INTERVAL: "keystroke.refresh_interval_ms",
  PRESS_INPUT_DELAY: "press.input_delay_ms",
  PRESS_PROCESSING: "press.processing_ms",
  PRESS_PRESENTATION: "press.presentation_ms",
  PRESS_PAGE_WAIT: "press.page_wait_ms",
} as const;

type PanelSpanAttribute = (typeof PANEL_SPAN_ATTRIBUTE)[keyof typeof PANEL_SPAN_ATTRIBUTE];

export const TRANSCRIPT_PATH_ATTRIBUTE = "transcript.path";

export const TRANSCRIPT_PATH = {
  HELD: "held",
  SYNC: "sync",
} as const;

export type TranscriptPath = (typeof TRANSCRIPT_PATH)[keyof typeof TRANSCRIPT_PATH];

export const LIVE_SEAL_ERROR_ATTRIBUTE = "transcript.live_seal_error";

export const VOICE_CALL_SPAN_ATTRIBUTE = {
  AGENT: "voice_call.agent_id",
  CALL: "voice_call.call_id",
  REACHED: "voice_call.reached",
  END: "voice_call.end",
  FAILURE: "voice_call.failure",
  MICROPHONE_HEARD: "voice_call.microphone_heard",
  VOICE_HEARD: "voice_call.voice_heard",
  SILENT: "voice_call.silent",
  METERING: "voice_call.metering",
  SENT_BYTES: "voice_call.sent_bytes",
  SENT_PACKETS: "voice_call.sent_packets",
  SENT_SOUND: "voice_call.sent_sound",
  SENDER_TRACK: "voice_call.sender_track",
  SENDER_ENABLED: "voice_call.sender_enabled",
  SENDER_MUTED: "voice_call.sender_muted",
  SENDER_METERED: "voice_call.sender_metered",
  AUDIO_DIRECTION: "voice_call.audio_direction",
  ECHO_CANCELLATION: "voice_call.echo_cancellation",
  AUTO_GAIN_CONTROL: "voice_call.auto_gain_control",
  NOISE_SUPPRESSION: "voice_call.noise_suppression",
  SAMPLE_RATE: "voice_call.sample_rate",
  CHANNEL_COUNT: "voice_call.channel_count",
  DEFAULT_DEVICE: "voice_call.default_device",
} as const;

export type VoiceCallSpanAttribute =
  (typeof VOICE_CALL_SPAN_ATTRIBUTE)[keyof typeof VOICE_CALL_SPAN_ATTRIBUTE];

export type PanelSpanAttributes = Partial<Readonly<Record<PanelSpanAttribute, number>>> &
  Partial<SurfaceOpenAttributes> &
  Partial<Readonly<Record<typeof TRANSCRIPT_PATH_ATTRIBUTE, TranscriptPath>>> &
  Partial<Readonly<Record<typeof LIVE_SEAL_ERROR_ATTRIBUTE, LiveSealError>>> &
  Partial<Readonly<Record<VoiceCallSpanAttribute, string | boolean | number>>>;

export interface PanelSpan {
  readonly name: PanelSpanName;
  readonly startedAt: number;
  readonly endedAt: number;
  readonly attributes: () => PanelSpanAttributes;
}

export type PanelSpanRecorder = (span: PanelSpan) => void;

const EVENT_REPORTED_MS = 16;

const EVENTS_OBSERVED: PerformanceObserverInit & { readonly durationThreshold: number } = {
  type: "event",
  durationThreshold: EVENT_REPORTED_MS,
};

const KEYS_AWAITED = 8;

const REFRESH_FRAMES = 3;

const PRESSES_AWAITED = 8;

let recorder: PanelSpanRecorder | undefined;

let windowStart: { readonly at: number; readonly ended: Set<WindowSpanName> } | undefined;

const timedBoxes = new Map<Element, KeystrokeSpanName>();

let keystrokeObserver: PerformanceObserver | undefined;

interface KeyFrame {
  frameAt?: number;
  drawnAt?: number;
}

const keyFrames = new Map<number, KeyFrame>();

const afterFrame: (() => void)[] = [];
let afterFrameChannel: MessageChannel | undefined;

const awaitedPresses: number[] = [];

interface PlaceDraw {
  readonly askedAt: number;
  drawnAt?: number;
  paintedAt?: number;
}

interface PressTimed {
  readonly startTime: number;
  readonly duration: number;
  readonly processingStart: number;
  readonly processingEnd: number;
}

const placeDraws: PlaceDraw[] = [];

const pressesAwaitingPage: { readonly press: PressTimed; readonly draw: PlaceDraw }[] = [];

function epochOf(pageTime: number): number {
  return Date.now() - performance.now() + pageTime;
}

function inNextTask(work: () => void): void {
  if (afterFrameChannel === undefined) {
    afterFrameChannel = new MessageChannel();
    afterFrameChannel.port1.onmessage = () => afterFrame.shift()?.();
  }

  afterFrame.push(work);
  afterFrameChannel.port2.postMessage(undefined);
}

function noteKeyFrame(event: Event): void {
  const frame: KeyFrame = {};
  keyFrames.set(event.timeStamp, frame);

  for (const oldest of keyFrames.keys()) {
    if (keyFrames.size <= KEYS_AWAITED) break;
    keyFrames.delete(oldest);
  }

  requestAnimationFrame(() => {
    frame.frameAt = performance.now();
    inNextTask(() => {
      frame.drawnAt = performance.now();
    });
  });
}

interface RefreshInterval {
  interval?: number;
}

function refreshInterval(): RefreshInterval {
  const read: RefreshInterval = {};
  const frames: number[] = [];

  const next = (at: number) => {
    frames.push(at);

    if (frames.length < REFRESH_FRAMES) {
      requestAnimationFrame(next);

      return;
    }

    const gaps = frames.slice(1).map((each, index) => each - (frames[index] ?? each));
    read.interval = Math.round(Math.min(...gaps) * 10) / 10;
  };

  requestAnimationFrame(next);

  return read;
}

function frameSplit(
  entry: PerformanceEventTiming,
  frame: KeyFrame | undefined,
): Partial<Record<PanelSpanAttribute, number>> {
  if (frame?.frameAt === undefined || frame.drawnAt === undefined) return {};

  return {
    [PANEL_SPAN_ATTRIBUTE.FRAME_WAIT]: Math.max(0, frame.frameAt - entry.processingEnd),
    [PANEL_SPAN_ATTRIBUTE.FRAME_MAIN]: frame.drawnAt - frame.frameAt,
    [PANEL_SPAN_ATTRIBUTE.PRESENT]: Math.max(0, entry.startTime + entry.duration - frame.drawnAt),
  };
}

function timedBoxOf(target: Node | null): KeystrokeSpanName | undefined {
  if (target === null) return undefined;

  for (const [box, name] of timedBoxes) if (box.contains(target)) return name;

  return undefined;
}

function isEventTiming(entry: PerformanceEntry): entry is PerformanceEventTiming {
  return "processingStart" in entry;
}

function recordKeystrokes(list: PerformanceObserverEntryList): void {
  for (const entry of list.getEntriesByName("keydown")) {
    if (!isEventTiming(entry)) continue;
    const name = timedBoxOf(entry.target);

    if (name === undefined) continue;
    const startedAt = epochOf(entry.startTime);
    const delay = entry.processingStart - entry.startTime;
    const processing = entry.processingEnd - entry.processingStart;
    const split = frameSplit(entry, keyFrames.get(entry.startTime));
    keyFrames.delete(entry.startTime);
    const refresh: RefreshInterval = Object.keys(split).length === 0 ? {} : refreshInterval();
    recordPanelSpan({
      name,
      startedAt,
      endedAt: startedAt + entry.duration,
      attributes: () => ({
        [PANEL_SPAN_ATTRIBUTE.INPUT_DELAY]: delay,
        [PANEL_SPAN_ATTRIBUTE.PROCESSING]: processing,
        ...split,
        ...(refresh.interval === undefined
          ? undefined
          : { [PANEL_SPAN_ATTRIBUTE.REFRESH_INTERVAL]: refresh.interval }),
      }),
    });
  }
}

function reportsEventTiming(): boolean {
  return (
    typeof PerformanceObserver !== "undefined" &&
    PerformanceObserver.supportedEntryTypes.includes("event")
  );
}

function timeKeystrokes(box: Element, name: KeystrokeSpanName): () => void {
  if (recorder === undefined || !reportsEventTiming()) return () => undefined;
  timedBoxes.set(box, name);
  box.addEventListener("keydown", noteKeyFrame, { capture: true, passive: true });

  if (keystrokeObserver === undefined) {
    keystrokeObserver = new PerformanceObserver(recordKeystrokes);
    keystrokeObserver.observe(EVENTS_OBSERVED);
  }

  return () => {
    timedBoxes.delete(box);
    box.removeEventListener("keydown", noteKeyFrame, { capture: true });
  };
}

function notePress(timeStamp: number): void {
  awaitedPresses.push(timeStamp);

  if (awaitedPresses.length > PRESSES_AWAITED) awaitedPresses.shift();
}

function recordRowPress(press: PressTimed, pagePaintedAt: number): void {
  const startedAt = epochOf(press.startTime);
  const nextPaint = press.startTime + press.duration;
  const pageWait = Math.max(0, pagePaintedAt - nextPaint);
  const delay = press.processingStart - press.startTime;
  const processing = press.processingEnd - press.processingStart;
  const presentation = Math.max(0, nextPaint - press.processingEnd);
  recordPanelSpan({
    name: PANEL_SPAN.ROW_PRESS,
    startedAt,
    endedAt: startedAt + press.duration + pageWait,
    attributes: () => ({
      [PANEL_SPAN_ATTRIBUTE.PRESS_INPUT_DELAY]: delay,
      [PANEL_SPAN_ATTRIBUTE.PRESS_PROCESSING]: processing,
      [PANEL_SPAN_ATTRIBUTE.PRESS_PRESENTATION]: presentation,
      [PANEL_SPAN_ATTRIBUTE.PRESS_PAGE_WAIT]: pageWait,
    }),
  });
}

function placeAskedBy(press: PressTimed): PlaceDraw | undefined {
  return placeDraws.findLast(
    (draw) => draw.askedAt >= press.startTime && draw.askedAt <= press.processingEnd,
  );
}

function settleRowPress(press: PressTimed): void {
  const draw = placeAskedBy(press);
  const nextPaint = press.startTime + press.duration;

  if (draw === undefined || (draw.drawnAt !== undefined && draw.drawnAt <= press.processingEnd)) {
    recordRowPress(press, nextPaint);

    return;
  }

  if (draw.paintedAt !== undefined) {
    recordRowPress(press, draw.paintedAt);

    return;
  }

  pressesAwaitingPage.push({ press, draw });

  if (pressesAwaitingPage.length > PRESSES_AWAITED) pressesAwaitingPage.shift();
}

function settlePagePresses(draw: PlaceDraw, paintedAt: number): void {
  for (const awaiting of pressesAwaitingPage.filter((each) => each.draw === draw)) {
    pressesAwaitingPage.splice(pressesAwaitingPage.indexOf(awaiting), 1);
    recordRowPress(awaiting.press, paintedAt);
  }
}

function recordRowPresses(list: PerformanceObserverEntryList): void {
  for (const entry of list.getEntriesByName("click")) {
    if (!isEventTiming(entry)) continue;
    const awaited = awaitedPresses.indexOf(entry.startTime);

    if (awaited === -1) continue;
    awaitedPresses.splice(awaited, 1);
    settleRowPress(entry);
  }
}

function timeRowPresses(): () => void {
  if (!reportsEventTiming() || typeof document === "undefined") return () => undefined;
  const observer = new PerformanceObserver(recordRowPresses);
  observer.observe(EVENTS_OBSERVED);
  const stopListening = listenRowPresses(notePress);

  return () => {
    observer.disconnect();
    stopListening();
    awaitedPresses.length = 0;
    pressesAwaitingPage.length = 0;
    placeDraws.length = 0;
  };
}

export function installPanelSpanRecorder(installed: PanelSpanRecorder): () => void {
  recorder = installed;
  const stopPresses = timeRowPresses();

  return () => {
    stopPresses();
    afterFrameChannel?.port1.close();
    afterFrameChannel = undefined;
    afterFrame.length = 0;
    keyFrames.clear();

    if (recorder === installed) recorder = undefined;
  };
}

export function notePlaceAsked(): void {
  if (recorder === undefined) return;
  placeDraws.push({ askedAt: performance.now() });

  if (placeDraws.length > PRESSES_AWAITED) placeDraws.shift();
}

export function notePlaceDrawn(): void {
  const awaited = new Set([...placeDraws, ...pressesAwaitingPage.map((each) => each.draw)]);
  const drawn = [...awaited].filter((draw) => draw.drawnAt === undefined);

  if (drawn.length === 0) return;
  const drawnAt = performance.now();

  for (const draw of drawn) draw.drawnAt = drawnAt;
  requestAnimationFrame(() =>
    inNextTask(() => {
      const paintedAt = performance.now();

      for (const draw of drawn) {
        draw.paintedAt = paintedAt;
        settlePagePresses(draw, paintedAt);
      }
    }),
  );
}

export function recordPanelSpan(span: PanelSpan): void {
  recorder?.(span);
}

export function markWindowStart(at: number = Date.now()): void {
  windowStart = { at, ended: new Set() };
}

export function endWindowSpan(
  name: WindowSpanName,
  attributes: PanelSpan["attributes"] = () => ({}),
): void {
  if (windowStart === undefined || windowStart.ended.has(name)) return;
  windowStart.ended.add(name);
  performance.mark(name);
  recordPanelSpan({ name, startedAt: windowStart.at, endedAt: Date.now(), attributes });
}

export function leaveWindowSpan(name: WindowSpanName): void {
  windowStart?.ended.add(name);
}

export function endWindowSpanOnFirstDraw(root: Element, name: WindowSpanName): void {
  const drawn = new MutationObserver(() => {
    drawn.disconnect();
    endWindowSpan(name);
  });

  drawn.observe(root, { childList: true });
}

export function useKeystrokeSpans(name: KeystrokeSpanName): (box: Element | null) => void {
  const stop = useRef<(() => void) | undefined>(undefined);

  return useCallback(
    (box: Element | null) => {
      stop.current?.();
      stop.current = box === null ? undefined : timeKeystrokes(box, name);
    },
    [name],
  );
}

export function jsonBytes<Value>(value: Value): number {
  return new TextEncoder().encode(JSON.stringify(value)).byteLength;
}
