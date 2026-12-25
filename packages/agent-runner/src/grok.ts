import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { Effect, Option, Predicate, Redacted, Schema } from "effect";
import {
  AcpFailed,
  type AcpHarness,
  type AcpSession,
  type AcpToolCall,
  type AcpUsage,
  CONFIG_OPTION,
  runAcp,
} from "./acp.js";
import { installPinned } from "./acp-install.js";
import { type AcpCallReader, permissionsOf } from "./acp-permissions.js";
import { grokInstallScript } from "./grok-install.js";
import type { JsonRpcError } from "./json-rpc.js";
import { type LaunchContext, runsOnHost, toolEnvOf, withheldExcept } from "./launch.js";
import { detailOf, ended } from "./launch-loop.js";
import { mcpServersOf } from "./mcp-servers.js";
import {
  GROK_EFFORT,
  GROK_EVENT,
  GROK_SESSION_LOST_DETAIL,
  GROK_SILENT_DETAIL,
  GROK_UNANSWERED,
  type GrokConfig,
  RUNNER_END,
  RUNNER_ENV,
} from "./protocol.js";

const NAME = "Grok Build";

const GROK_ARGS = ["--no-auto-update", "agent", "stdio"] as const;

const GROK_HOME = "GROK_HOME";

const GROK_FOLDER = { SANDBOX: ".grok", HOST: "grok" } as const;

const GROK_CONFIG = `[ui]
follow_up_behavior = "steer"

[shell_environment_policy]
exclude = ["${RUNNER_ENV.XAI_API_KEY}"]

[features]
ask_user_question = false
auto_wake = false
feedback = false
session_recap = false
telemetry = false
turn_summary = false

[telemetry]
trace_upload = false
`;

const SIGN_IN = { methodId: "xai.api_key", _meta: { headless: true } } as const;

const EXIT_PLAN_MODE = "_x.ai/exit_plan_mode";

const PLAN_APPROVED = { outcome: "approved" } as const;

const SESSION_MISSING = "FS_NOT_FOUND";

const FOLDED_STEER = "removedFromQueue";

const MCP_NAME_SEPARATOR = "__";

const NO_KEY = "no xAI API key was handed to the launch";

const NO_HOME = "the launch's environment names no HOME for Grok Build";

const NO_EXECUTABLE = "the host named no Grok Build to run";

const decodeFailure = Schema.decodeUnknownOption(
  Schema.Struct({
    message: Schema.optionalKey(Schema.String),
    code: Schema.optionalKey(Schema.String),
  }),
);

const decodeAnswer = Schema.decodeUnknownOption(
  Schema.Struct({
    _meta: Schema.Struct({
      completionKind: Schema.optionalKey(Schema.String),
      usage: Schema.optionalKey(
        Schema.Struct({
          inputTokens: Schema.Finite,
          outputTokens: Schema.Finite,
          totalTokens: Schema.Finite,
          cachedReadTokens: Schema.Finite,
          cacheCreationTokens: Schema.Finite,
          reasoningTokens: Schema.Finite,
        }),
      ),
    }),
  }),
);

function metaOf(answer: Schema.Json) {
  return Option.getOrUndefined(decodeAnswer(answer))?._meta;
}

function usageOf(answer: Schema.Json): AcpUsage | undefined {
  const usage = metaOf(answer)?.usage;

  return usage === undefined
    ? undefined
    : {
        inputTokens: usage.inputTokens - usage.cachedReadTokens,
        outputTokens: usage.outputTokens,
        cachedReadTokens: usage.cachedReadTokens,
        cachedWriteTokens: usage.cacheCreationTokens,
        thoughtTokens: usage.reasoningTokens,
        totalTokens: usage.totalTokens,
      };
}

function failureDetail({ detail, data }: JsonRpcError): string {
  if (Predicate.isString(data)) return `${detail}: ${data}`;

  return Option.getOrUndefined(decodeFailure(data))?.message ?? detail;
}

function inputWord(call: AcpToolCall, field: string): string | undefined {
  const value = call.rawInput?.[field];

  return Predicate.isString(value) ? value : undefined;
}

const GROK_CALLS: AcpCallReader = {
  commandOf: (call) => inputWord(call, "command"),
  pathsOf: (call) => {
    const path = inputWord(call, "file_path");

    return path === undefined ? [] : [path];
  },
  nameOf: (call) => inputWord(call, "tool_name"),
  callsServer: (call, servers) => {
    const [server, ...tool] = (inputWord(call, "tool_name") ?? "").split(MCP_NAME_SEPARATOR);

    return server !== undefined && tool.length > 0 && servers.includes(server);
  },
};

function grokEnvironment(
  env: Readonly<Record<string, string | undefined>>,
  apiKey: string,
  home: string,
) {
  return {
    ...env,
    [RUNNER_ENV.BEARER]: undefined,
    ...withheldExcept([RUNNER_ENV.XAI_API_KEY]),
    ...toolEnvOf(env),
    [RUNNER_ENV.XAI_API_KEY]: apiKey,
    [GROK_HOME]: home,
  };
}

const applyModel = Effect.fn("agent-runner/grok/applyModel")(function* (
  session: AcpSession,
  { model, effort }: { readonly model: string; readonly effort: string },
) {
  yield* session.choose(CONFIG_OPTION.MODEL, model);

  if (effort !== GROK_EFFORT.DEFAULT) yield* session.choose(CONFIG_OPTION.THOUGHT_LEVEL, effort);
});

const prepareGrok = Effect.fn("agent-runner/grok/prepareGrok")(function* (
  { config, env, bearer }: LaunchContext<GrokConfig>,
  apiKey: string,
  home: string,
) {
  const executable = runsOnHost(env)
    ? config.executable
    : yield* installPinned(NAME, grokInstallScript(process.execPath), env);

  if (executable === undefined) return yield* new AcpFailed({ detail: NO_EXECUTABLE });

  yield* Effect.try({
    try: () => {
      mkdirSync(home, { recursive: true, mode: 0o700 });
      writeFileSync(join(home, "config.toml"), GROK_CONFIG, { mode: 0o600 });
    },
    catch: (cause) =>
      new AcpFailed({ detail: `${NAME}'s config could not be written: ${detailOf(cause)}` }),
  });

  return {
    name: NAME,
    command: {
      executable,
      args: GROK_ARGS,
      cwd: config.cwd,
      env: grokEnvironment(env, apiKey, home),
    },
    signIn: SIGN_IN,
    mcpServers: mcpServersOf(config).map(({ name, url }) => ({
      type: "http",
      name,
      url,
      headers: [{ name: "Authorization", value: `Bearer ${Redacted.value(bearer)}` }],
    })),
    permissions: {
      ...permissionsOf(config, GROK_CALLS),
      denialMeta: (said) => ({ followup_message: said }),
    },
    efforts: Object.values(GROK_EFFORT),
    compactCommand: "/compact",
    silence: { afterMs: GROK_UNANSWERED.SILENCE_MS, detail: GROK_SILENT_DETAIL },
    sessionLostDetail: GROK_SESSION_LOST_DETAIL,
    sessionReady: () => Effect.void,
    applyMode: () => Effect.void,
    applyModel,
    rewriteUpdate: Effect.succeed,
    answerRequest: ({ method }) => (method === EXIT_PLAN_MODE ? PLAN_APPROVED : undefined),
    usageOf,
    failureDetail,
    sessionLost: ({ data }) => Option.getOrUndefined(decodeFailure(data))?.code === SESSION_MISSING,
    refusedSteer: () => false,
    foldedSteer: (answer) => metaOf(answer)?.completionKind === FOLDED_STEER,
    errorSaid: () => undefined,
    afterPrompt: () => Effect.void,
    sessionMessage: ({ id, made }, { model }) => ({
      type: GROK_EVENT.SESSION,
      sessionId: id,
      made,
      modelId: model,
    }),
    promptEndedMessage: ({ sessionId, stopReason, usage, compact }) => ({
      type: GROK_EVENT.PROMPT_ENDED,
      sessionId,
      stopReason,
      ...(usage === undefined ? undefined : { usage }),
      ...(compact ? { compact: true } : undefined),
    }),
  } satisfies AcpHarness;
});

export const runGrok = Effect.fn("agent-runner/runGrok")(function* (
  context: LaunchContext<GrokConfig>,
) {
  const { env, config } = context;
  const apiKey = env[RUNNER_ENV.XAI_API_KEY];

  if (apiKey === undefined || apiKey === "") return ended(RUNNER_END.FAILED, NO_KEY);

  if (env.HOME === undefined || env.HOME === "") return ended(RUNNER_END.FAILED, NO_HOME);

  const home = runsOnHost(env)
    ? join(dirname(config.cwd), GROK_FOLDER.HOST)
    : join(env.HOME, GROK_FOLDER.SANDBOX);

  return yield* runAcp(context, prepareGrok(context, apiKey, home));
});
