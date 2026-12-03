import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import type { Cause, Effect, Queue, Redacted } from "effect";
import { Data, Option, Schema } from "effect";
import type { EventSink } from "./events.js";
import { SANDBOX_TOOL_ENV } from "./pins.js";
import {
  GATEWAY_ENV,
  PROVIDER_CREDENTIALS,
  type ProviderCredential,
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

// Note that on a host a provider credential reaches the runner only as the service handed it for this one launch, sealed in
// its launch line, since the host hands its runner no variable of its own of those names: a credential of the account's a
// machine's own login stood aside for at its limit.
export function handedOnHost(env: Readonly<Record<string, string | undefined>>): boolean {
  return (
    runsOnHost(env) &&
    PROVIDER_CREDENTIALS.some((name) => env[name] !== undefined && env[name] !== "")
  );
}

// Note that a credential handed for the launch goes to its own provider alone, so the machine's own LLM gateway, its
// address and its credentials alike, is set aside for that launch rather than sent it.
export function harnessEnvOf(
  env: Readonly<Record<string, string | undefined>>,
): Readonly<Record<string, string | undefined>> {
  if (!handedOnHost(env)) return env;

  const gateway: ReadonlySet<string> = new Set(Object.values(GATEWAY_ENV));

  return Object.fromEntries(Object.entries(env).filter(([name]) => !gateway.has(name)));
}

// Note that `kept` is the credentials a harness leaves in its environment, which may be a workspace variable of that
// name as often as one the launch handed it, so a harness hides exactly what it hid before and no more. The runner's
// bearer is no provider's: a harness withholds it itself, or keeps it where its MCP servers read it.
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
