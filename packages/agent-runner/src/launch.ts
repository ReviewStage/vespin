import { existsSync } from "node:fs";
import { join } from "node:path";
import type { Effect, Redacted } from "effect";
import { Data } from "effect";
import type { EventSink } from "./events.js";
import { ensureGhWrapperPath } from "./gh-wrapper.js";
import type { InputLines } from "./harness/input-queue.js";
import { SANDBOX_TOOL_ENV } from "./pins.js";
import {
  type LaunchFailure,
  type RUNNER_END,
  RUNNER_ENV,
  RUNNER_PLACE,
  type RunnerEnd,
  type TurnFilesSummary,
} from "./protocol.js";
import type { LaunchTrace } from "./trace.js";

export function runsOnHost(env: Readonly<Record<string, string | undefined>>): boolean {
  return env[RUNNER_ENV.PLACE] === RUNNER_PLACE.HOST;
}

export function toolEnvOf(env: Readonly<Record<string, string | undefined>>) {
  if (runsOnHost(env)) return {};

  const nodePath = [env.NODE_PATH, SANDBOX_TOOL_ENV.NODE_PATH].filter(Boolean).join(":");
  const ghPath = ensureGhWrapperPath(env);

  return ghPath === undefined
    ? { ...SANDBOX_TOOL_ENV, NODE_PATH: nodePath }
    : { ...SANDBOX_TOOL_ENV, NODE_PATH: nodePath, PATH: ghPath };
}

export class RunnerFailed extends Data.TaggedError("RunnerFailed")<{ readonly detail: string }> {}

export class RunnerUnconfigured extends Data.TaggedError("RunnerUnconfigured")<{
  readonly detail: string;
}> {}

export interface LaunchContext<Config> {
  readonly config: Config;
  readonly lines: InputLines;
  readonly env: Readonly<Record<string, string | undefined>>;
  readonly bearer: Redacted.Redacted;
  readonly sink: EventSink;
  readonly cutOff: Effect.Effect<LaunchFailure>;
  readonly trace: LaunchTrace;
}

export type QuietEnd = Exclude<RunnerEnd, typeof RUNNER_END.FAILED>;

export type LaunchEnd =
  | { readonly end: QuietEnd }
  | ({ readonly end: typeof RUNNER_END.FAILED } & LaunchFailure);

export type LaunchOutcome = LaunchEnd & { readonly files?: TurnFilesSummary | undefined };

export function installedSkillsPath(folder: string | undefined, entry: string): string | undefined {
  if (folder === undefined) return undefined;
  const path = join(folder, entry);

  return existsSync(path) ? path : undefined;
}
