import { Data, type Effect, type Scope, type Stream } from "effect";
import type { EventSink } from "../events.js";
import type { LaunchContext, LaunchOutcome } from "../launch.js";
import type { RunnerMessage } from "../protocol.js";

export const HARNESS_OPENING = {
  FRESH: "fresh",
  RESUME: "resume",
  FORK: "fork",
} as const;

export type HarnessOpening =
  | { readonly kind: typeof HARNESS_OPENING.FRESH }
  | {
      readonly kind: typeof HARNESS_OPENING.RESUME | typeof HARNESS_OPENING.FORK;
      readonly session: string;
      readonly rewindBefore?: string | undefined;
    };

export function openingOf(
  session: string | undefined,
  config: { readonly fork?: boolean; readonly rewindBefore?: string },
): HarnessOpening {
  if (session === undefined) return { kind: HARNESS_OPENING.FRESH };
  const kind = config.fork === true ? HARNESS_OPENING.FORK : HARNESS_OPENING.RESUME;

  return { kind, session, rewindBefore: config.rewindBefore };
}

export interface HarnessLaunch<Config>
  extends Pick<LaunchContext<Config>, "config" | "env" | "bearer" | "trace"> {
  readonly opening: HarnessOpening;
  readonly withhold: EventSink["withhold"];
}

export class HarnessUnlaunched extends Data.TaggedError("HarnessUnlaunched")<{
  readonly detail: string;
}> {}

export interface HarnessSession {
  readonly send: (line: string) => Effect.Effect<void>;
  readonly closeInput: Effect.Effect<void>;
  readonly events: Stream.Stream<RunnerMessage>;
  readonly stop: (why: string) => Effect.Effect<void>;
  readonly outcome: Effect.Effect<LaunchOutcome>;
}

export interface HarnessAdapter<Config, Services> {
  readonly launch: (
    launch: HarnessLaunch<Config>,
  ) => Effect.Effect<HarnessSession, HarnessUnlaunched, Services | Scope.Scope>;
}
