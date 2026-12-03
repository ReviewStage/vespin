import { scrubbedUrl } from "./sentry-addresses.js";

interface LongFrameScript {
  readonly duration: number;
  readonly forcedStyleAndLayoutDuration: number;
  readonly invoker: string;
  readonly invokerType: string;
  readonly sourceURL: string;
  readonly sourceFunctionName: string;
  readonly sourceCharPosition: number;
}

export interface LongFrame {
  readonly startTime: number;
  readonly duration: number;
  readonly blockingDuration: number;
  readonly renderStart: number;
  readonly styleAndLayoutStart: number;
  readonly scripts: readonly LongFrameScript[];
}

export const LONG_FRAME_ATTRIBUTE = {
  COUNT: "long_frames.count",
  BLOCKING: "long_frames.blocking_ms",
  LONGEST: "long_frames.longest_ms",
  LONGEST_WORK: "long_frames.longest.work_ms",
  LONGEST_STYLE_LAYOUT: "long_frames.longest.style_layout_ms",
  LONGEST_RENDER: "long_frames.longest.render_ms",
  SCRIPT_DURATION: "long_frames.script.duration_ms",
  SCRIPT_FORCED_LAYOUT: "long_frames.script.forced_style_layout_ms",
  SCRIPT_INVOKER: "long_frames.script.invoker",
  SCRIPT_INVOKER_TYPE: "long_frames.script.invoker_type",
  SCRIPT_FUNCTION: "long_frames.script.function",
  SCRIPT_URL: "long_frames.script.url",
  SCRIPT_CHAR_POSITION: "long_frames.script.char_position",
} as const;

type LongFrameAttribute = (typeof LONG_FRAME_ATTRIBUTE)[keyof typeof LONG_FRAME_ATTRIBUTE];

export type LongFrameAttributes = Partial<Record<LongFrameAttribute, number | string>>;

const LONG_FRAMES_KEPT = 200;

const INTERACTIONS_KEPT = 50;

function endOf(frame: LongFrame): number {
  return frame.startTime + frame.duration;
}

function withoutBrackets(text: string): string {
  let kept = "";
  let inside = false;

  for (const character of text) {
    if (character === "[") inside = true;
    else if (inside) inside = character !== "]";
    else kept += character;
  }

  return kept;
}

function sentInvoker(invoker: string): string {
  const bare = withoutBrackets(invoker);

  return bare.includes("://") ? scrubbedUrl(bare) : bare;
}

function longestScript(frames: readonly LongFrame[]): LongFrameScript | undefined {
  let longest: LongFrameScript | undefined;

  for (const frame of frames) {
    for (const script of frame.scripts) {
      if (longest === undefined || script.duration > longest.duration) longest = script;
    }
  }

  return longest;
}

function longestFrameAttributes(frame: LongFrame): LongFrameAttributes {
  const end = endOf(frame);
  const rendered = frame.renderStart > 0;

  return {
    [LONG_FRAME_ATTRIBUTE.LONGEST]: Math.round(frame.duration),
    [LONG_FRAME_ATTRIBUTE.LONGEST_WORK]: Math.round(
      rendered ? frame.renderStart - frame.startTime : frame.duration,
    ),
    [LONG_FRAME_ATTRIBUTE.LONGEST_RENDER]: Math.round(rendered ? end - frame.renderStart : 0),
    [LONG_FRAME_ATTRIBUTE.LONGEST_STYLE_LAYOUT]: Math.round(
      frame.styleAndLayoutStart > 0 ? end - frame.styleAndLayoutStart : 0,
    ),
  };
}

function scriptAttributes(script: LongFrameScript): LongFrameAttributes {
  return {
    [LONG_FRAME_ATTRIBUTE.SCRIPT_DURATION]: Math.round(script.duration),
    [LONG_FRAME_ATTRIBUTE.SCRIPT_FORCED_LAYOUT]: Math.round(script.forcedStyleAndLayoutDuration),
    [LONG_FRAME_ATTRIBUTE.SCRIPT_INVOKER]: sentInvoker(script.invoker),
    [LONG_FRAME_ATTRIBUTE.SCRIPT_INVOKER_TYPE]: script.invokerType,
    ...(script.sourceFunctionName === ""
      ? undefined
      : { [LONG_FRAME_ATTRIBUTE.SCRIPT_FUNCTION]: script.sourceFunctionName }),
    ...(script.sourceURL === ""
      ? undefined
      : { [LONG_FRAME_ATTRIBUTE.SCRIPT_URL]: scrubbedUrl(script.sourceURL) }),
    ...(script.sourceCharPosition < 0
      ? undefined
      : { [LONG_FRAME_ATTRIBUTE.SCRIPT_CHAR_POSITION]: script.sourceCharPosition }),
  };
}

export function longFrameAttributes(
  frames: readonly LongFrame[],
  startTime: number,
  endTime: number,
): LongFrameAttributes {
  const overlapping = frames.filter(
    (frame) => frame.startTime < endTime && endOf(frame) > startTime,
  );

  const longest = overlapping.reduce<LongFrame | undefined>(
    (held, frame) => (held === undefined || frame.duration > held.duration ? frame : held),
    undefined,
  );

  if (longest === undefined) return {};
  const script = longestScript(overlapping);

  return {
    [LONG_FRAME_ATTRIBUTE.COUNT]: overlapping.length,
    [LONG_FRAME_ATTRIBUTE.BLOCKING]: Math.round(
      overlapping.reduce((sum, frame) => sum + frame.blockingDuration, 0),
    ),
    ...longestFrameAttributes(longest),
    ...(script === undefined ? undefined : scriptAttributes(script)),
  };
}

export interface LongFrameHistory {
  readonly add: (frames: Iterable<LongFrame>) => void;
  readonly attributesFor: (startTime: number, endTime: number) => LongFrameAttributes;
}

export function longFrameHistory(): LongFrameHistory {
  const kept: LongFrame[] = [];

  return {
    add: (frames) => {
      for (const frame of frames) kept.push(frame);

      if (kept.length > LONG_FRAMES_KEPT) kept.splice(0, kept.length - LONG_FRAMES_KEPT);
    },
    attributesFor: (startTime, endTime) => longFrameAttributes(kept, startTime, endTime),
  };
}

export interface InteractionEvent {
  readonly interactionId: number;
  readonly startTime: number;
  readonly duration: number;
  readonly origin: number;
}

export interface InteractionLongFrames {
  readonly note: (event: InteractionEvent) => void;
  readonly of: (startedAt: number) => LongFrameAttributes | undefined;
}

interface KeptInteraction {
  readonly starts: number[];
  duration: number;
  from: number;
  to: number;
  attributes: LongFrameAttributes;
}

const CLOCK_TOLERANCE_MS = 1_000;

function fastestOf(kept: ReadonlyMap<number, KeptInteraction>): number | undefined {
  let fastest: [number, KeptInteraction] | undefined;

  for (const entry of kept) {
    if (fastest === undefined || entry[1].duration <= fastest[1].duration) fastest = entry;
  }

  return fastest?.[0];
}

export function interactionLongFrames(history: LongFrameHistory): InteractionLongFrames {
  const kept = new Map<number, KeptInteraction>();

  return {
    note: ({ interactionId, startTime, duration, origin }) => {
      const held = kept.get(interactionId) ?? {
        starts: [],
        duration: 0,
        from: startTime,
        to: startTime,
        attributes: {},
      };

      held.starts.push(startTime + origin);
      held.duration = Math.max(held.duration, duration);
      held.from = Math.min(held.from, startTime);
      held.to = Math.max(held.to, startTime + duration);
      held.attributes = history.attributesFor(held.from, held.to);
      kept.set(interactionId, held);

      if (kept.size <= INTERACTIONS_KEPT) return;

      const fastest = fastestOf(kept);

      if (fastest !== undefined) kept.delete(fastest);
    },
    of: (startedAt) => {
      let nearest:
        | { readonly distance: number; readonly attributes: LongFrameAttributes }
        | undefined;

      for (const interaction of kept.values()) {
        for (const start of interaction.starts) {
          const distance = Math.abs(start - startedAt);

          if (distance > CLOCK_TOLERANCE_MS) continue;

          if (nearest === undefined || distance < nearest.distance) {
            nearest = { distance, attributes: interaction.attributes };
          }
        }
      }

      return nearest?.attributes;
    },
  };
}
