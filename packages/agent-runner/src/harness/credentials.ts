import { readFileSync } from "node:fs";
import { join } from "node:path";
import { Effect, Option, Redacted, Schema } from "effect";
import { RunnerFailed, runsOnHost } from "../launch.js";
import {
  GATEWAY_CREDENTIALS,
  GATEWAY_ENV,
  type Harness,
  PROVIDER_CREDENTIALS,
  type ProviderCredential,
  RUNNER_ENV,
  RUNNER_GATEWAY,
  RUNNER_HARNESS,
  SECRET_NAMES_SEPARATOR,
} from "../protocol.js";
import { scrubsAsNamedSecret } from "../secret-scrub.js";

type Env = Readonly<Record<string, string | undefined>>;

const HEADER_LINE = /\r?\n/;

const HEADER_COLON = ":";

const HEADER_SECRET_MIN_LENGTH = 16;

function valuesOf(env: Env, names: readonly string[]): Redacted.Redacted[] {
  return names.flatMap((name) => {
    const value = handedValue(env, name);

    return value === undefined ? [] : [Redacted.make(value)];
  });
}

function namedSecretsOf(env: Env): Redacted.Redacted[] {
  const names = env[RUNNER_ENV.SECRET_NAMES]?.split(SECRET_NAMES_SEPARATOR) ?? [];

  return valuesOf(env, names).filter((secret) => scrubsAsNamedSecret(Redacted.value(secret)));
}

const GIT_BEARER = "Authorization: Bearer ";

function gitProxySecretsOf(env: Env): Redacted.Redacted[] {
  const count = Number(env.GIT_CONFIG_COUNT ?? 0);

  return Array.from(
    { length: Number.isInteger(count) ? count : 0 },
    (_, at) => env[`GIT_CONFIG_VALUE_${at}`],
  ).flatMap((value) =>
    value?.startsWith(GIT_BEARER) === true && value.length > GIT_BEARER.length
      ? [Redacted.make(value.slice(GIT_BEARER.length))]
      : [],
  );
}

export function gatewaySecretsOf(env: Env): Redacted.Redacted[] {
  const headers = (env[GATEWAY_ENV.ANTHROPIC_CUSTOM_HEADERS] ?? "").split(HEADER_LINE);

  const headerValues = headers.flatMap((line) => {
    const colon = line.indexOf(HEADER_COLON);

    return colon === -1 ? [] : [line.slice(colon + 1).trim()];
  });

  return [
    ...valuesOf(env, GATEWAY_CREDENTIALS),
    ...headerValues
      .filter((value) => value.length >= HEADER_SECRET_MIN_LENGTH)
      .map((value) => Redacted.make(value)),
  ];
}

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

export function handedValue(env: Env, name: string): string | undefined {
  const value = env[name];

  return value === "" ? undefined : value;
}

export function handsGateway(env: Env): boolean {
  return env[RUNNER_ENV.GATEWAY] === RUNNER_GATEWAY.HANDED;
}

function handedOnHost(env: Env): boolean {
  return (
    runsOnHost(env) &&
    (handsGateway(env) || PROVIDER_CREDENTIALS.some((name) => handedValue(env, name) !== undefined))
  );
}

const HANDED_GATEWAY: Record<Harness, readonly string[]> = {
  [RUNNER_HARNESS.CLAUDE_CODE]: [GATEWAY_ENV.ANTHROPIC_BASE_URL, GATEWAY_ENV.ANTHROPIC_AUTH_TOKEN],
  [RUNNER_HARNESS.CODEX]: [GATEWAY_ENV.OPENAI_BASE_URL],
  [RUNNER_HARNESS.CURSOR]: [],
  [RUNNER_HARNESS.GEMINI]: [],
};

export function harnessEnvOf(env: Env, harness: Harness): Env {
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

export function withUserGateway(env: Env, harness: Harness) {
  const home = handedValue(env, "HOME");

  if (harness !== RUNNER_HARNESS.CLAUDE_CODE || !runsOnHost(env) || handedOnHost(env)) return env;

  if (home === undefined) return env;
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

export const launchCredentials = Effect.fn("agent-runner/launchCredentials")(function* (env: Env) {
  const bearerValue = handedValue(env, RUNNER_ENV.BEARER);

  if (bearerValue === undefined) {
    return yield* new RunnerFailed({ detail: `${RUNNER_ENV.BEARER} is not set` });
  }

  const bearer = Redacted.make(bearerValue);

  const tokens = valuesOf(env, [
    ...PROVIDER_CREDENTIALS,
    RUNNER_ENV.GIT_CREDENTIAL_TOKEN,
    RUNNER_ENV.AGY_TOKEN,
    RUNNER_ENV.AGY_AUTH_STATE,
  ]);

  return {
    bearer,
    secrets: [bearer, ...tokens, ...gitProxySecretsOf(env), ...namedSecretsOf(env)],
  };
});
