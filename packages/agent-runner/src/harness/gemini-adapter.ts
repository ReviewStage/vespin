import { randomUUID } from "node:crypto";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  renameSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import {
  type Cause,
  Deferred,
  Duration,
  Effect,
  Fiber,
  Option,
  Queue,
  Result,
  Schema,
  Stream,
} from "effect";
import { ChildProcess, ChildProcessSpawner } from "effect/process";
import {
  type AcpContext,
  AcpFailed,
  type AcpHarness,
  type AcpSession,
  CONFIG_OPTION,
  runAcp,
} from "../acp.js";
import { withFiledAnswers } from "../agy-answers.js";
import { writeAgyContext } from "../agy-context.js";
import { keepAgyChanges, linkAgyHome } from "../agy-home.js";
import { agyInstallScript } from "../agy-install.js";
import { GEMINI_BASE_URL, openLocalAnswers } from "../agy-local-answers.js";
import {
  type AgyToolPlan,
  agyServersUnlisted,
  agyToolPlanFor,
  clearAgyRelayAccess,
  writeAgyMcpConfig,
} from "../agy-mcp.js";
import {
  AgySessionUnkept,
  readAgySession,
  restoreAgySession,
  saveAgySession,
} from "../agy-session-store.js";
import { readAgyUsage } from "../agy-usage.js";
import type { CheckoutSnapshots } from "../checkout-snapshot.js";
import {
  approvalKeyOf,
  PERMISSION_ANSWER,
  type PermissionRules,
  permissionAnswer,
} from "../gemini-permissions.js";
import { runsOnHost, toolEnvOf } from "../launch.js";
import { crashed, detailOf, failed, refused } from "../launch-loop.js";
import { mcpServersOf } from "../mcp-servers.js";
import { AGY_FOLDER, AGY_PIN } from "../pins.js";
import {
  GEMINI_EFFORT,
  GEMINI_EVENT,
  GEMINI_PLAN_SIGNED_OUT_DETAIL,
  GEMINI_SESSION_LOST_DETAIL,
  GEMINI_SILENT_DETAIL,
  GEMINI_TOOLS_MISSING_DETAIL,
  GEMINI_UNANSWERED,
  type GeminiConfig,
  INPUT_LINE,
  type InputLine,
  type LaunchFailure,
  MCP_SERVER,
  PERMISSION_MODE,
  RUNNER_END,
  RUNNER_ENV,
  RUNNER_FAILURE,
  type RunnerMessage,
} from "../protocol.js";
import { UNTRACED } from "../trace.js";
import { transcriptStore } from "../transcripts.js";
import { geminiCanonicalizer } from "./canonical-calls.js";
import { handedValue, withheldExcept } from "./credentials.js";
import {
  HARNESS_OPENING,
  type HarnessAdapter,
  type HarnessLaunch,
  type HarnessSession,
} from "./harness-adapter.js";

type AdaptedConfig = Omit<GeminiConfig, "session">;

type SessionContext = AcpContext<GeminiConfig>;

const ASKING_MODE = "default";

const JSON_RPC_INTERNAL = -32603;

const STEER_REFUSED = /^Can't add this prompt to session /u;

const AGY_ERROR = /^\n⚠ [^\n]+\n?$/u;

const AGY_LOG_FILE = `${AGY_FOLDER.IN_HOME}/vespin-acp.log`;

function agyArgs(home: string, credentialHome: string): readonly string[] {
  return [
    "acp",
    "--disable-telemetry",
    "--log-file",
    join(home, AGY_LOG_FILE),
    "--gemini-dir",
    join(credentialHome, AGY_FOLDER.GEMINI),
  ];
}

const AGY_HOST_HOME = "agy";

const AGY_SIGN_IN_FILES = [AGY_PIN.LOGIN_FILES.TOKEN, AGY_PIN.LOGIN_FILES.AUTH_STATE] as const;

const PLAN_SIGN_IN = {
  [RUNNER_ENV.AGY_TOKEN]: AGY_PIN.LOGIN_FILES.TOKEN,
  [RUNNER_ENV.AGY_AUTH_STATE]: AGY_PIN.LOGIN_FILES.AUTH_STATE,
} as const;

const OUTSIDE_LOGINS = [
  RUNNER_ENV.GEMINI_API_KEY,
  "GOOGLE_API_KEY",
  "GOOGLE_APPLICATION_CREDENTIALS",
  "GOOGLE_GENAI_USE_VERTEXAI",
  "GOOGLE_CLOUD_PROJECT",
  "GOOGLE_CLOUD_LOCATION",
  "GEMINI_HOME",
  "ANTIGRAVITY_GEMINI_DIR",
  "AGY_CLI_FORCE_FILE_TOKEN_STORAGE",
] as const;

const AGY_ENV = { AGY_CLI_DISABLE_AUTO_UPDATE: "true" } as const;

const AGY_RELAY = { command: process.execPath, script: process.argv[1] ?? "" } as const;

const INSTALL_TIMEOUT = Duration.minutes(5);

const SETTINGS = { FOLDER: AGY_FOLDER.IN_HOME, FILE: "settings.json" } as const;

const GEMINI_LOGIN = { API_KEY: "api_key", PLAN: "plan", MACHINE: "machine" } as const;

type GeminiLogin = (typeof GEMINI_LOGIN)[keyof typeof GEMINI_LOGIN];

type Login =
  | { readonly kind: typeof GEMINI_LOGIN.API_KEY; readonly apiKey: string }
  | { readonly kind: typeof GEMINI_LOGIN.PLAN }
  | { readonly kind: typeof GEMINI_LOGIN.MACHINE };

const PROVIDER_SETTING = "modelProvider";

const LOGIN_SETTINGS: Record<GeminiLogin, Record<string, string>> = {
  [GEMINI_LOGIN.API_KEY]: { [PROVIDER_SETTING]: "gemini" },
  [GEMINI_LOGIN.PLAN]: {},
  [GEMINI_LOGIN.MACHINE]: {},
};

const PLAN_SIGNED_OUT = /Authentication required|invalid_grant|Token has been expired or revoked/i;

const PLAN_AGY_ENV = { AGY_CLI_FORCE_FILE_TOKEN_STORAGE: "true" } as const;

const BASH_ENV = "BASH_ENV";

const NO_KEY = "no Gemini API key was handed to the launch";

const NO_HOME = "the launch's environment names no HOME for agy";

const NO_EXECUTABLE = "the host named no agy to run";

const decodeSettings = Schema.decodeUnknownOption(
  Schema.fromJsonString(Schema.Record(Schema.String, Schema.Json)),
);

function modelIdOf(model: string, effort: string): string {
  return `${model}-${effort}`;
}

function thinkingLevelOf(effort: string, offered: readonly string[]): string {
  const efforts: readonly string[] = Object.values(GEMINI_EFFORT);
  const below = efforts.slice(0, efforts.indexOf(effort) + 1).reverse();

  return below.find((level) => offered.includes(level)) ?? effort;
}

function agyEnvironment(
  env: Readonly<Record<string, string | undefined>>,
  login: Login,
  bashEnv: string,
) {
  return {
    ...env,
    [RUNNER_ENV.BEARER]: undefined,
    [RUNNER_ENV.AGY_TOKEN]: undefined,
    [RUNNER_ENV.AGY_AUTH_STATE]: undefined,
    ...withheldExcept([RUNNER_ENV.GEMINI_API_KEY]),
    ...toolEnvOf(env),
    ...Object.fromEntries(OUTSIDE_LOGINS.map((name) => [name, undefined])),
    ...AGY_ENV,
    ...(login.kind === GEMINI_LOGIN.PLAN ? PLAN_AGY_ENV : undefined),
    [RUNNER_ENV.GEMINI_API_KEY]: login.kind === GEMINI_LOGIN.API_KEY ? login.apiKey : undefined,
    [BASH_ENV]: bashEnv,
  };
}

function usageEnvironment(env: Readonly<Record<string, string | undefined>>, home: string) {
  return { PATH: env.PATH, HOME: home, ...AGY_ENV, ...PLAN_AGY_ENV };
}

function writeBashEnv(): string {
  const folder = mkdtempSync(join(tmpdir(), "vespin-agy-"));
  const path = join(folder, "bash-env.sh");
  writeFileSync(path, `unset ${RUNNER_ENV.GEMINI_API_KEY} ${BASH_ENV}\n`, {
    mode: 0o644,
  });

  return path;
}

function writePrivately(to: string, contents: string | Buffer): void {
  const copying = `${to}.${randomUUID()}`;
  mkdirSync(dirname(to), { recursive: true, mode: 0o700 });

  try {
    writeFileSync(copying, contents, { flag: "wx", mode: 0o600 });
    renameSync(copying, to);
  } catch (cause) {
    rmSync(copying, { force: true });
    throw cause;
  }
}

function copyMachineSignIn(machineHome: string, home: string): void {
  for (const file of AGY_SIGN_IN_FILES) {
    const from = join(machineHome, AGY_FOLDER.IN_HOME, file);
    const to = join(home, AGY_FOLDER.IN_HOME, file);

    if (!existsSync(from)) {
      rmSync(to, { force: true });
      continue;
    }

    writePrivately(to, readFileSync(from));
  }
}

function writePlanSignIn(env: Readonly<Record<string, string | undefined>>, home: string): void {
  for (const [variable, file] of Object.entries(PLAN_SIGN_IN)) {
    const contents = handedValue(env, variable);
    const to = join(home, AGY_FOLDER.IN_HOME, file);

    if (contents === undefined) rmSync(to, { force: true });
    else writePrivately(to, contents);
  }
}

function writeSettings(home: string, login: GeminiLogin): void {
  const folder = join(home, SETTINGS.FOLDER);
  const path = join(folder, SETTINGS.FILE);
  mkdirSync(folder, { recursive: true, mode: 0o700 });

  const read = existsSync(path)
    ? Option.getOrUndefined(decodeSettings(readFileSync(path, "utf8")))
    : undefined;

  const kept =
    login !== GEMINI_LOGIN.API_KEY && read !== undefined
      ? Object.fromEntries(Object.entries(read).filter(([name]) => name !== PROVIDER_SETTING))
      : read;

  writeFileSync(path, `${JSON.stringify({ ...kept, ...LOGIN_SETTINGS[login] }, null, 2)}\n`, {
    mode: 0o600,
  });
}

function agyErrorOf(said: string): string | undefined {
  return AGY_ERROR.test(said) ? said.trim() : undefined;
}

const installAgy = Effect.fn("agent-runner/gemini/installAgy")(function* (
  env: Readonly<Record<string, string | undefined>>,
) {
  const spawner = yield* ChildProcessSpawner.ChildProcessSpawner;

  const failed = (detail: string) =>
    new AcpFailed({
      failure: RUNNER_FAILURE.CRASHED,
      detail: `agy could not be installed: ${detail}`,
    });

  return yield* Effect.scoped(
    Effect.gen(function* () {
      const handle = yield* spawner.spawn(
        ChildProcess.make("sudo", ["-n", "sh", "-c", agyInstallScript()], {
          env: { PATH: env.PATH },
          extendEnv: false,
        }),
      );

      const [stdout, stderr, code] = yield* Effect.all(
        [
          Stream.mkString(Stream.decodeText(handle.stdout)),
          Stream.mkString(Stream.decodeText(handle.stderr)),
          handle.exitCode,
        ],
        { concurrency: "unbounded" },
      );

      const path = stdout.trim().split("\n").at(-1) ?? "";

      if (code !== 0 || path === "") return yield* failed(stderr.trim() || `exit ${code}`);

      return path;
    }).pipe(
      Effect.timeoutOrElse({
        duration: INSTALL_TIMEOUT,
        orElse: () =>
          Effect.fail(failed(`it did not finish within ${Duration.format(INSTALL_TIMEOUT)}`)),
      }),
    ),
  ).pipe(Effect.catchTag("PlatformError", (error) => Effect.fail(failed(error.message))));
});

const applyMode = Effect.fn("agent-runner/gemini/applyMode")(function* (session: AcpSession) {
  if (session.offered(CONFIG_OPTION.MODE)?.includes(ASKING_MODE) !== true) {
    return yield* Effect.logWarning(
      `agent-runner: agy offers no ${ASKING_MODE} mode, so its own stands`,
    );
  }

  yield* session.choose(CONFIG_OPTION.MODE, ASKING_MODE);
});

const applyModel = Effect.fn("agent-runner/gemini/applyModel")(function* (
  session: AcpSession,
  { model, effort }: { readonly model: string; readonly effort: string },
) {
  if (!session.configurable) return yield* session.setModel(modelIdOf(model, effort));

  yield* session.choose(CONFIG_OPTION.MODEL, model);
  const levels = session.offered(CONFIG_OPTION.THOUGHT_LEVEL) ?? [];
  yield* session.choose(CONFIG_OPTION.THOUGHT_LEVEL, thinkingLevelOf(effort, levels));
});

function permissionsOf(config: GeminiConfig): AcpHarness["permissions"] {
  const allowedForAgent = new Set<string>();

  const rules: PermissionRules = {
    mode: config.permissionMode ?? PERMISSION_MODE.FULL_ACCESS,
    cwd: config.cwd,
    servers: mcpServersOf(config).map((server) => server.name),
    allowedCommands: config.allowedCommands ?? [],
    allowedForAgent,
  };

  return {
    allowed: (call) => permissionAnswer(call, rules) === PERMISSION_ANSWER.ALLOW,
    allowForAgent: (call) => void allowedForAgent.add(approvalKeyOf(call, config.cwd)),
  };
}

const sayQuota = Effect.fn("agent-runner/gemini/sayQuota")(function* (
  { sink }: SessionContext,
  executable: string,
  env: ReturnType<typeof usageEnvironment>,
  failed: boolean,
) {
  const windows = yield* readAgyUsage(executable, env);

  if (windows === undefined) return;
  yield* sink.emit({
    type: GEMINI_EVENT.QUOTA,
    windows,
    ...(failed ? { failed: true } : undefined),
  });
});

const sayModels = Effect.fn("agent-runner/gemini/sayModels")(function* (
  { sink }: SessionContext,
  session: AcpSession,
) {
  const models = session.offered(CONFIG_OPTION.MODEL) ?? [];

  if (models.length > 0) yield* sink.emit({ type: GEMINI_EVENT.MODELS, models });
});

const awaitServers = Effect.fn("agent-runner/gemini/awaitServers")(function* (
  listed: string,
  plan: AgyToolPlan,
) {
  const unlisted = yield* agyServersUnlisted(
    listed,
    plan.servers.map(({ server }) => server.name),
    Effect.never,
  );

  if (unlisted.includes(MCP_SERVER)) {
    return yield* new AcpFailed({
      failure: RUNNER_FAILURE.CRASHED,
      detail: GEMINI_TOOLS_MISSING_DETAIL,
    });
  }

  for (const server of unlisted) {
    yield* Effect.logWarning(`agent-runner: agy had not listed ${server}'s tools as it started`);
  }
});

const prepareAgy = Effect.fn("agent-runner/gemini/prepareAgy")(function* (
  context: SessionContext,
  login: Login,
  home: string,
  machineHome: string,
  plan: AgyToolPlan,
) {
  const { config, env, bearer } = context;
  const credentialHome = env[RUNNER_ENV.CREDENTIAL_HOME] ?? home;
  const spawner = yield* ChildProcessSpawner.ChildProcessSpawner;

  const executable =
    login.kind === GEMINI_LOGIN.MACHINE ? config.executable : yield* installAgy(env);

  if (executable === undefined) {
    return yield* new AcpFailed({ failure: RUNNER_FAILURE.REFUSED, detail: NO_EXECUTABLE });
  }

  if (login.kind === GEMINI_LOGIN.MACHINE) {
    yield* Effect.try({
      try: () => copyMachineSignIn(machineHome, credentialHome),
      catch: (cause) =>
        new AcpFailed({
          failure: RUNNER_FAILURE.CRASHED,
          detail: `this machine's agy sign-in could not be copied: ${detailOf(cause)}`,
        }),
    });
  }

  if (login.kind === GEMINI_LOGIN.PLAN) {
    yield* Effect.try({
      try: () => writePlanSignIn(env, credentialHome),
      catch: (cause) =>
        new AcpFailed({
          failure: RUNNER_FAILURE.CRASHED,
          detail: `agy's plan sign-in could not be written: ${detailOf(cause)}`,
        }),
    });
  }

  yield* Effect.try({
    try: () => writeSettings(home, login.kind),
    catch: (cause) =>
      new AcpFailed({
        failure: RUNNER_FAILURE.CRASHED,
        detail: `agy's settings could not be written: ${detailOf(cause)}`,
      }),
  });

  yield* Effect.try({
    try: () => writeAgyContext(home, config.cwd, AGY_RELAY),
    catch: (cause) =>
      new AcpFailed({
        failure: RUNNER_FAILURE.CRASHED,
        detail: `agy's AGENTS.md rules could not be written: ${detailOf(cause)}`,
      }),
  });

  if (credentialHome !== home) {
    yield* Effect.try({
      try: () => linkAgyHome(home, credentialHome),
      catch: (cause) =>
        new AcpFailed({
          failure: RUNNER_FAILURE.CRASHED,
          detail: `agy's folder could not be linked: ${detailOf(cause)}`,
        }),
    });
  }

  const changesKept =
    credentialHome === home
      ? Effect.void
      : Effect.try(() => keepAgyChanges(home, credentialHome)).pipe(
          Effect.catch((failure) =>
            Effect.logWarning(
              `agent-runner: agy's changed files were not kept: ${detailOf(failure.cause)}`,
            ),
          ),
        );

  yield* Effect.addFinalizer(() => changesKept);

  const bashEnv = yield* Effect.try({
    try: writeBashEnv,
    catch: (cause) =>
      new AcpFailed({
        failure: RUNNER_FAILURE.CRASHED,
        detail: `agy's shell file could not be written: ${detailOf(cause)}`,
      }),
  });

  yield* Effect.addFinalizer(() =>
    Effect.sync(() => rmSync(join(bashEnv, ".."), { recursive: true, force: true })),
  );

  const listed = join(bashEnv, "..", "listed");

  yield* Effect.try({
    try: () => mkdirSync(listed, { mode: 0o700 }),
    catch: (cause) =>
      new AcpFailed({
        failure: RUNNER_FAILURE.CRASHED,
        detail: `agy's relay folder could not be made: ${detailOf(cause)}`,
      }),
  });

  yield* Effect.try({
    try: () => writeAgyMcpConfig(credentialHome, plan, AGY_RELAY, { bearer, listed }),
    catch: (cause) =>
      new AcpFailed({
        failure: RUNNER_FAILURE.CRASHED,
        detail: `agy's MCP config could not be written: ${detailOf(cause)}`,
      }),
  });

  yield* Effect.addFinalizer(() =>
    Effect.try(() => clearAgyRelayAccess(credentialHome, { listed })).pipe(Effect.ignore),
  );

  return {
    name: "agy",
    command: {
      executable,
      args: agyArgs(home, credentialHome),
      cwd: config.cwd,
      env: agyEnvironment(env, login, bashEnv),
    },
    authMethod: undefined,
    mcpServers: [],
    permissions: permissionsOf(config),
    efforts: Object.values(GEMINI_EFFORT),
    compactCommand: "/compact",
    silence: { afterMs: GEMINI_UNANSWERED.SILENCE_MS, detail: GEMINI_SILENT_DETAIL },
    sessionLostDetail: GEMINI_SESSION_LOST_DETAIL,
    sessionReady: () => awaitServers(listed, plan),
    applyMode,
    applyModel: (session, chosen) =>
      login.kind === GEMINI_LOGIN.PLAN
        ? Effect.andThen(sayModels(context, session), applyModel(session, chosen))
        : applyModel(session, chosen),
    rewriteUpdate: (update) => withFiledAnswers(credentialHome, update),
    refusedSteer: ({ code, detail }) => code === JSON_RPC_INTERNAL && STEER_REFUSED.test(detail),
    errorSaid: agyErrorOf,
    afterPrompt: (failed) =>
      Effect.andThen(
        changesKept,
        login.kind === GEMINI_LOGIN.PLAN
          ? sayQuota(context, executable, usageEnvironment(env, credentialHome), failed).pipe(
              Effect.provideService(ChildProcessSpawner.ChildProcessSpawner, spawner),
            )
          : Effect.void,
      ),
    sessionMessage: ({ id, made }, { model, effort }) => ({
      type: GEMINI_EVENT.SESSION,
      sessionId: id,
      made,
      modelId: modelIdOf(model, effort),
    }),
    promptEndedMessage: ({ sessionId, stopReason, usage, compact }) => ({
      type: GEMINI_EVENT.PROMPT_ENDED,
      sessionId,
      stopReason,
      ...(usage === undefined ? undefined : { usage }),
      ...(compact ? { compact: true } : undefined),
    }),
  } satisfies AcpHarness;
});

function agyHomeOf({ env, config }: SessionContext): string | undefined {
  return runsOnHost(env) ? join(dirname(config.cwd), AGY_HOST_HOME) : env.HOME;
}

const runGemini = Effect.fn("agent-runner/runGemini")(function* (context: SessionContext) {
  const { env, config } = context;

  const apiKey = handedValue(env, RUNNER_ENV.GEMINI_API_KEY);

  const login: Login | undefined = runsOnHost(env)
    ? { kind: GEMINI_LOGIN.MACHINE }
    : config.plan === true
      ? { kind: GEMINI_LOGIN.PLAN }
      : apiKey === undefined
        ? undefined
        : { kind: GEMINI_LOGIN.API_KEY, apiKey };

  if (login === undefined) return refused(NO_KEY);
  const machineHome = env.HOME;

  if (machineHome === undefined || machineHome === "") return refused(NO_HOME);

  const home = agyHomeOf(context) ?? machineHome;

  const plan = agyToolPlanFor(mcpServersOf(config), config.toolLists);

  if (plan === undefined) return crashed(GEMINI_TOOLS_MISSING_DETAIL);

  const outcome = yield* runAcp(context, prepareAgy(context, login, home, machineHome, plan));

  return login.kind === GEMINI_LOGIN.PLAN &&
    outcome.end === RUNNER_END.FAILED &&
    PLAN_SIGNED_OUT.test(outcome.detail)
    ? { ...outcome, ...refused(GEMINI_PLAN_SIGNED_OUT_DETAIL) }
    : outcome;
});

function transcriptsOf({ config, bearer, trace }: SessionContext) {
  return config.transcriptsUrl === undefined
    ? undefined
    : transcriptStore(config.transcriptsUrl, bearer, trace.headers);
}

const withAppended = Effect.fn("agent-runner/gemini/withAppended")(function* (
  context: SessionContext,
  text: string,
) {
  const { agentId: _, warm: __, warmForMs: ___, ...config } = context.config;
  const lines = yield* Queue.unbounded<string, Cause.Done>();
  const line: InputLine = { type: INPUT_LINE.MESSAGE, content: [{ type: "text", text }] };
  yield* Queue.offer(lines, JSON.stringify(line));
  yield* Queue.end(lines);
  let session = config.session;

  const outcome = yield* runGemini({
    ...context,
    config,
    lines,
    env: { ...context.env, [GEMINI_BASE_URL]: yield* openLocalAnswers },
    trace: UNTRACED,
    sink: {
      emit: (message) =>
        Effect.sync(() => {
          if ("type" in message && message.type === GEMINI_EVENT.SESSION) {
            session = message.sessionId;
          }
        }),
    },
  });

  return { outcome, session };
}, Effect.scoped);

const restored = Effect.fn("agent-runner/gemini/restored")(function* (
  context: SessionContext,
  version: string,
) {
  const { config } = context;
  const store = transcriptsOf(context);
  const home = agyHomeOf(context);

  if (store === undefined || config.session === undefined || home === undefined) {
    return yield* new AgySessionUnkept({ detail: "the launch names no saved conversation" });
  }

  yield* restoreAgySession(store, { session: config.session, version }, home);
});

const saved = Effect.fn("agent-runner/gemini/saved")(
  function* (context: SessionContext, session: string, version: string) {
    const store = transcriptsOf(context);
    const home = agyHomeOf(context);

    if (store === undefined || home === undefined) return;
    const files = yield* readAgySession(home, session);
    yield* saveAgySession(store, { session, version }, files);
  },
  Effect.catchTag("AgySessionUnkept", ({ detail }) =>
    Effect.logWarning(`agent-runner: the conversation was not saved: ${detail}`),
  ),
);

const runOpened = Effect.fn("agent-runner/gemini/runOpened")(function* (context: SessionContext) {
  const { appended, restoreFrom, saveAs, ...config } = context.config;

  if (restoreFrom !== undefined) {
    const put = yield* restored(context, restoreFrom).pipe(Effect.result);

    if (Result.isFailure(put)) return crashed(put.failure.detail);
  }

  if (appended === undefined) return yield* runGemini({ ...context, config });

  const added = yield* withAppended({ ...context, config }, appended).pipe(Effect.result);

  if (Result.isFailure(added)) return failed(added.failure);
  const { outcome, session } = added.success;

  if (outcome.end === RUNNER_END.FAILED) return outcome;

  if (session === undefined) return crashed(GEMINI_SESSION_LOST_DETAIL);

  if (saveAs !== undefined) yield* saved(context, session, saveAs);

  return yield* runGemini({ ...context, config: { ...config, session } });
});

interface Emitted {
  readonly message: RunnerMessage;
  readonly observed: Deferred.Deferred<void>;
}

const launchGemini = Effect.fn("agent-runner/launchGemini")(function* (
  launch: HarnessLaunch<AdaptedConfig>,
) {
  const { opening } = launch;
  const events = yield* Queue.unbounded<Emitted, Cause.Done>();
  const stopped = yield* Deferred.make<LaunchFailure>();

  const canonicalized = geminiCanonicalizer(
    mcpServersOf(launch.config).map((server) => server.name),
  );

  const emitObserved = Effect.fnUntraced(function* (message: RunnerMessage) {
    const observed = yield* Deferred.make<void>();
    yield* Queue.offer(events, { message: canonicalized(message), observed });
    yield* Deferred.await(observed);
  });

  const context: SessionContext = {
    ...launch,
    config:
      opening.kind === HARNESS_OPENING.FRESH
        ? launch.config
        : { ...launch.config, session: opening.session },
    sink: { emit: emitObserved },
    cutOff: Deferred.await(stopped),
  };

  const running = yield* runOpened(context).pipe(
    Effect.tap(() => Queue.end(events)),
    Effect.forkScoped,
  );

  return {
    events: Stream.fromQueue(events).pipe(
      Stream.flatMap(({ message, observed }) =>
        Stream.concat(
          Stream.succeed(message),
          Stream.fromEffectDrain(Deferred.succeed(observed, undefined)),
        ),
      ),
    ),
    stop: (why) => Effect.asVoid(Deferred.succeed(stopped, why)),
    outcome: Fiber.join(running),
  } satisfies HarnessSession;
});

export const geminiAdapter: HarnessAdapter<
  AdaptedConfig,
  ChildProcessSpawner.ChildProcessSpawner | CheckoutSnapshots
> = {
  launch: launchGemini,
};
