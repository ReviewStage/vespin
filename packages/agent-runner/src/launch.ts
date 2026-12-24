import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import type { Cause, Effect, Queue, Redacted } from "effect";
import { Data, Option, Schema } from "effect";
import type { EventSink } from "./events.js";
import { ensureGhWrapperPath } from "./gh-wrapper.js";
import { SANDBOX_DATA_TEMP, SANDBOX_TOOL_ENV } from "./pins.js";
import {
  GATEWAY_ENV,
  type Harness,
  PROVIDER_CREDENTIALS,
  type ProviderCredential,
  RUNNER_ENV,
  RUNNER_GATEWAY,
  RUNNER_HARNESS,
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

export function handsGateway(env: Readonly<Record<string, string | undefined>>): boolean {
  return env[RUNNER_ENV.GATEWAY] === RUNNER_GATEWAY.HANDED;
}

function handedOnHost(env: Readonly<Record<string, string | undefined>>): boolean {
  return (
    runsOnHost(env) &&
    (handsGateway(env) ||
      PROVIDER_CREDENTIALS.some((name) => env[name] !== undefined && env[name] !== ""))
  );
}

export function runsOnHost(env: Readonly<Record<string, string | undefined>>): boolean {
  return env[RUNNER_ENV.PLACE] === RUNNER_PLACE.HOST;
}

const HANDED_GATEWAY: Record<Harness, readonly string[]> = {
  [RUNNER_HARNESS.CLAUDE_CODE]: [GATEWAY_ENV.ANTHROPIC_BASE_URL, GATEWAY_ENV.ANTHROPIC_AUTH_TOKEN],
  [RUNNER_HARNESS.CODEX]: [GATEWAY_ENV.OPENAI_BASE_URL],
  [RUNNER_HARNESS.CURSOR]: [],
  [RUNNER_HARNESS.GEMINI]: [],
};

export function harnessEnvOf(
  env: Readonly<Record<string, string | undefined>>,
  harness: Harness,
): Readonly<Record<string, string | undefined>> {
  if (!handedOnHost(env)) return env;
  const handed = handsGateway(env) ? HANDED_GATEWAY[harness] : [];

  const shells: ReadonlySet<string> = new Set(
    Object.values(GATEWAY_ENV).filter((name) => !handed.includes(name)),
  );

  return Object.fromEntries(Object.entries(env).filter(([name]) => !shells.has(name)));
}

export function withheldExcept(kept: readonly ProviderCredential[]): Record<string, undefined> {
  const names = PROVIDER_CREDENTIALS.filter((name) => !kept.includes(name));

  return Object.fromEntries(names.map((name) => [name, undefined]));
}

export function withUserGateway(env: Readonly<Record<string, string | undefined>>) {
  const home = env.HOME;

  if (!runsOnHost(env) || handedOnHost(env) || home === undefined || home === "") return env;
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

export function toolEnvOf(
  env: Readonly<Record<string, string | undefined>>,
  dataTemp: string = SANDBOX_DATA_TEMP,
) {
  if (runsOnHost(env)) return {};

  const tools =
    !env.TMPDIR && existsSync(dataTemp)
      ? { ...SANDBOX_TOOL_ENV, TMPDIR: dataTemp }
      : SANDBOX_TOOL_ENV;

  const nodePath = [env.NODE_PATH, SANDBOX_TOOL_ENV.NODE_PATH].filter(Boolean).join(":");
  const ghPath = ensureGhWrapperPath(env);

  return ghPath === undefined
    ? { ...tools, NODE_PATH: nodePath }
    : { ...tools, NODE_PATH: nodePath, PATH: ghPath };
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
