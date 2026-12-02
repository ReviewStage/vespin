import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import type { Cause, Effect, Queue, Redacted } from "effect";
import { Data, Option, Schema } from "effect";
import type { EventSink } from "./events.js";
import { SANDBOX_TOOL_ENV } from "./pins.js";
import {
  GATEWAY_ENV,
  RUNNER_ENV,
  RUNNER_PLACE,
  type RunnerEnd,
  type TurnFilesSummary,
} from "./protocol.js";
import type { LaunchTrace } from "./trace.js";

const CLAUDE_USER_SETTINGS = [".claude", "settings.json"] as const;

const UserGatewaySchema = Schema.Struct({
  env: Schema.optional(
    Schema.Struct({
      [GATEWAY_ENV.ANTHROPIC_BASE_URL]: Schema.optional(Schema.String),
      [GATEWAY_ENV.ANTHROPIC_AUTH_TOKEN]: Schema.optional(Schema.String),
      [GATEWAY_ENV.ANTHROPIC_CUSTOM_HEADERS]: Schema.optional(Schema.String),
    }),
  ),
});

const decodeUserGateway = Schema.decodeUnknownOption(Schema.fromJsonString(UserGatewaySchema));

export function runsOnHost(env: Readonly<Record<string, string | undefined>>): boolean {
  return env[RUNNER_ENV.PLACE] === RUNNER_PLACE.HOST;
}

const ACCOUNT_CREDENTIALS: readonly string[] = [
  RUNNER_ENV.CLAUDE_TOKEN,
  RUNNER_ENV.API_KEY,
  RUNNER_ENV.OPENAI_API_KEY,
  RUNNER_ENV.CURSOR_API_KEY,
  RUNNER_ENV.GEMINI_API_KEY,
];

export function harnessEnvOf(
  env: Readonly<Record<string, string | undefined>>,
): Readonly<Record<string, string | undefined>> {
  if (!runsOnHost(env)) return env;

  return Object.fromEntries(
    Object.entries(env).filter(([name]) => !ACCOUNT_CREDENTIALS.includes(name)),
  );
}

export function withUserGateway(env: Readonly<Record<string, string | undefined>>) {
  const home = env.HOME;

  if (!runsOnHost(env) || home === undefined || home === "") return env;
  let text: string;

  try {
    text = readFileSync(join(home, ...CLAUDE_USER_SETTINGS), "utf8");
  } catch {
    return env;
  }

  const named = Option.getOrUndefined(decodeUserGateway(text))?.env ?? {};
  const gateway = Object.entries(named).filter(([, value]) => value !== undefined && value !== "");

  return { ...env, ...Object.fromEntries(gateway) };
}

export function toolEnvOf(env: Readonly<Record<string, string | undefined>>) {
  if (runsOnHost(env)) return {};

  const nodePath = [env.NODE_PATH, SANDBOX_TOOL_ENV.NODE_PATH].filter(Boolean).join(":");

  return { ...SANDBOX_TOOL_ENV, NODE_PATH: nodePath };
}

export class RunnerFailed extends Data.TaggedError("RunnerFailed")<{ readonly detail: string }> {}

export class RunnerUnconfigured extends Data.TaggedError("RunnerUnconfigured")<{
  readonly detail: string;
}> {}

export interface LaunchContext<Config> {
  readonly config: Config;
  readonly lines: Queue.Dequeue<string, Cause.Done>;
  readonly env: Readonly<Record<string, string | undefined>>;
  readonly bearer: Redacted.Redacted;
  readonly sink: EventSink;
  readonly cutOff: Effect.Effect<string>;
  readonly trace: LaunchTrace;
}

export interface LaunchOutcome {
  readonly end: RunnerEnd;
  readonly failure: string;
  readonly files?: TurnFilesSummary | undefined;
}

export function installedSkillsPath(folder: string | undefined, entry: string): string | undefined {
  if (folder === undefined) return undefined;
  const path = join(folder, entry);

  return existsSync(path) ? path : undefined;
}
