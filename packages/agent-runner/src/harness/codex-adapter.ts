import { randomUUID } from "node:crypto";
import { existsSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { delimiter, dirname, join } from "node:path";
import { GOAL_ASK, type GoalAsk, goalAskOf } from "@repo/wire/ui-messages";
import {
  type Cause,
  Data,
  Duration,
  Effect,
  Exit,
  Fiber,
  Option,
  Predicate,
  Queue,
  Redacted,
  Result,
  Schema,
  Scope,
  Stream,
} from "effect";
import * as HttpClient from "effect/http/HttpClient";
import type { ChildProcessSpawner } from "effect/process";
import { type AppServer, type AppServerListener, spawnAppServer } from "../app-server.js";
import { CheckoutSnapshots } from "../checkout-snapshot.js";
import {
  decodeGoalAnswer,
  GOAL_OBJECTIVE_MAX,
  type GoalSeen,
  goalCleared,
  goalClearedUnnamed,
  goalMoves,
  goalRuns,
  newerGoal,
  sameGoal,
} from "../codex-goals.js";
import { CODEX_BUNDLED_MODELS_JSON } from "../codex-protocol/bundled-models.js";
import type {
  ApprovalsReviewer,
  AskForApproval,
  ChatgptAuthTokensRefreshResponse,
  CodexErrorInfo,
  CommandExecutionApprovalDecision,
  SandboxMode,
  SandboxPolicy,
  ThreadGoal,
  ThreadStartParams,
  TurnStatus,
  UserInput,
} from "../codex-protocol/index.js";
import {
  mirrorRollout,
  openRolloutMirror,
  type RolloutMirror,
  restoreRollouts,
  rolloutFailureKind,
} from "../codex-rollout.js";
import { askPlanTokens, type CodexTokenFailed } from "../codex-token.js";
import type { EventSink } from "../events.js";
import { JsonRpcError, type JsonRpcRequest, JsonRpcRequestFailed } from "../json-rpc.js";
import { installedSkillsPath, type LaunchOutcome, runsOnHost, toolEnvOf } from "../launch.js";
import { controlLoop, ended, resolveContentBlocks } from "../launch-loop.js";
import { MCP_STARTUP, type McpServer, mcpServersOf } from "../mcp-servers.js";
import { codexMemoryWatch } from "../out-of-memory.js";
import {
  APPROVAL_BY,
  APPROVAL_DECISION,
  type ApprovalBy,
  type ApprovalDecision,
  type CheckoutSnapshot,
  CODEX_EFFORT,
  CODEX_ERROR_INFO,
  CONNECTION_LOST_DETAIL,
  type CodexConfig,
  type CodexEffort,
  type CodexNotification,
  type ContentBlock,
  checkoutOf,
  codexErrorKind,
  connectionLostFailure,
  GATEWAY_ENV,
  type INPUT_LINE,
  INSTALLED_SKILLS,
  PERMISSION_MODE,
  type PermissionMode,
  type ResolvedContentBlock,
  RUNNER_END,
  RUNNER_ENV,
  RUNNER_EVENT,
  type RunnerMessage,
  type TurnFilesSummary,
} from "../protocol.js";
import {
  awaitProvider,
  codexConnectionLost,
  type ProbeTarget,
  type ProviderProbe,
  probeTargetOf,
  providerTargetOf,
} from "../reconnect.js";
import { STORE_RETRY } from "../service-retry.js";
import { RUNNER_SPAN } from "../trace.js";
import { transcriptStore } from "../transcripts.js";
import {
  type Approvals,
  denyForMessage,
  denyWaiting,
  holdAsk,
  openApprovals,
  settleAsk,
  takeApproval,
} from "./approvals.js";
import { codexCanonicalizer } from "./canonical-calls.js";
import { handedValue, handsGateway, withheldExcept } from "./credentials.js";
import {
  HARNESS_OPENING,
  type HarnessAdapter,
  type HarnessLaunch,
  type HarnessSession,
} from "./harness-adapter.js";
import {
  forwardLines,
  type LineOf,
  LOOP_SIGNAL,
  type MessageQueue,
  messageQueue,
  takeInputLine,
} from "./input-queue.js";

type AdaptedConfig = Omit<CodexConfig, "threadId" | "fork" | "rewindBefore">;

interface SessionContext extends HarnessLaunch<AdaptedConfig> {
  readonly sink: Pick<EventSink, "emit">;
}

const CHATGPT_PROVIDER = {
  ID: "openai_chatgpt_plan",
  NAME: "ChatGPT plan",
  BASE_URL: "https://api.openai.com/v1",
} as const;

const CHATGPT_BACKEND_BASE_URL = "https://chatgpt.com/backend-api/codex";

const CLIENT_INFO = {
  name: "Vespin",
  title: "Vespin",
  version: process.env.APP_RUNNER_VERSION ?? "dev",
} as const;

const METHOD = {
  INITIALIZE: "initialize",
  INITIALIZED: "initialized",
  ACCOUNT_LOGIN_START: "account/login/start",
  RATE_LIMITS_READ: "account/rateLimits/read",
  RATE_LIMITS_UPDATED: "account/rateLimits/updated",
  CHATGPT_AUTH_TOKENS_REFRESH: "account/chatgptAuthTokens/refresh",
  SKILLS_EXTRA_ROOTS_SET: "skills/extraRoots/set",
  THREAD_START: "thread/start",
  THREAD_RESUME: "thread/resume",
  THREAD_FORK: "thread/fork",
  THREAD_TURNS_LIST: "thread/turns/list",
  THREAD_REVERT: "thread/revert",
  THREAD_COMPACT_START: "thread/compact/start",
  THREAD_GOAL_GET: "thread/goal/get",
  THREAD_GOAL_SET: "thread/goal/set",
  THREAD_GOAL_CLEAR: "thread/goal/clear",
  THREAD_GOAL_UPDATED: "thread/goal/updated",
  THREAD_GOAL_CLEARED: "thread/goal/cleared",
  TURN_START: "turn/start",
  TURN_STEER: "turn/steer",
  TURN_INTERRUPT: "turn/interrupt",
  TURN_STARTED: "turn/started",
  TURN_COMPLETED: "turn/completed",
  ITEM_STARTED: "item/started",
  ITEM_COMPLETED: "item/completed",
  COMMAND_APPROVAL: "item/commandExecution/requestApproval",
  FILE_CHANGE_APPROVAL: "item/fileChange/requestApproval",
  MCP_ELICITATION: "mcpServer/elicitation/request",
  SERVER_REQUEST_RESOLVED: "serverRequest/resolved",
  AUTO_REVIEW_COMPLETED: "item/autoApprovalReview/completed",
} as const;

const INVALID_REQUEST = -32600;

const SIGNAL = {
  ...LOOP_SIGNAL,
  MESSAGE_TAKEN: "message_taken",
  TURN_STARTED: "turn_started",
  TURN_COMPLETED: "turn_completed",
  PROBED: "probed",
  EXITED: "exited",
  CUT_OFF: "cut_off",
  GOAL_UPDATED: "goal_updated",
  GOAL_CLEARED: "goal_cleared",
  GOAL_STALLED: "goal_stalled",
} as const;

type Signal =
  | { readonly kind: typeof SIGNAL.LINE; readonly text: string }
  | { readonly kind: typeof SIGNAL.INPUT_CLOSED }
  | { readonly kind: typeof SIGNAL.MESSAGE_TAKEN; readonly clientId: string }
  | { readonly kind: typeof SIGNAL.TURN_STARTED; readonly turnId: string }
  | {
      readonly kind: typeof SIGNAL.TURN_COMPLETED;
      readonly turnId: string;
      readonly status: TurnStatus;
      readonly error: string | undefined;
      readonly errorInfo: CodexErrorInfo | null | undefined;
    }
  | { readonly kind: typeof SIGNAL.PROBED; readonly answered: boolean }
  | { readonly kind: typeof SIGNAL.EXITED; readonly stderrTail: string }
  | { readonly kind: typeof SIGNAL.CUT_OFF; readonly why: string }
  | { readonly kind: typeof SIGNAL.GOAL_UPDATED; readonly goal: ThreadGoal }
  | { readonly kind: typeof SIGNAL.GOAL_CLEARED }
  | { readonly kind: typeof SIGNAL.GOAL_STALLED; readonly wait: number };

const LAUNCH_STATE = {
  IDLE: "idle",
  TURN: "turn",
  RECONNECTING: "reconnecting",
} as const;

type LaunchState =
  | { readonly kind: typeof LAUNCH_STATE.IDLE; readonly warm: boolean }
  | { readonly kind: typeof LAUNCH_STATE.TURN; readonly id: string; readonly stopping: boolean }
  | { readonly kind: typeof LAUNCH_STATE.RECONNECTING };

const IDLE: LaunchState = { kind: LAUNCH_STATE.IDLE, warm: false };

interface Outgoing {
  readonly clientId: string;
  readonly input: readonly UserInput[];
  readonly lines: readonly string[];
  readonly snapshot?: CheckoutSnapshot | undefined;
}

const ThreadAnswerSchema = Schema.Struct({
  thread: Schema.Struct({
    id: Schema.String,
    path: Schema.optionalKey(Schema.NullOr(Schema.String)),
  }),
});

const TurnAnswerSchema = Schema.Struct({ turn: Schema.Struct({ id: Schema.String }) });

const TurnsPageSchema = Schema.Struct({
  data: Schema.Array(
    Schema.Struct({
      id: Schema.String,
      items: Schema.Array(
        Schema.Struct({
          type: Schema.String,
          clientId: Schema.optionalKey(Schema.NullOr(Schema.String)),
        }),
      ),
    }),
  ),
  nextCursor: Schema.NullOr(Schema.String),
});

const decodeThreadAnswer = Schema.decodeUnknownOption(ThreadAnswerSchema);

const PROVIDER_MISMATCH = /model\s*provider\s*mismatch/i;

const FULL_ACCESS_FORBIDDEN =
  /sandbox_mode`?: `?DangerFullAccess`? is not in the allowed set \[[^\]]*\bWorkspaceWrite\b/;

const decodeTurnsPage = Schema.decodeUnknownOption(TurnsPageSchema);
const decodeTurnAnswer = Schema.decodeUnknownOption(TurnAnswerSchema);

const decodeRefusalData = Schema.decodeUnknownOption(
  Schema.Struct({
    codexErrorInfo: Schema.optionalKey(
      Schema.NullOr(Schema.Union([Schema.String, Schema.Record(Schema.String, Schema.Unknown)])),
    ),
  }),
);

const CODEX_EFFORTS: ReadonlySet<string> = new Set(Object.values(CODEX_EFFORT));

function isCodexEffort(effort: string): effort is CodexEffort {
  return CODEX_EFFORTS.has(effort);
}

function toml(value: string): string {
  return JSON.stringify(value);
}

const SERVICE_TIER = {
  FAST: "fast",
  ULTRAFAST: "ultrafast",
} as const;

type ServiceTier = (typeof SERVICE_TIER)[keyof typeof SERVICE_TIER];

const ULTRAFAST_CATALOG_TIER = {
  id: SERVICE_TIER.ULTRAFAST,
  name: "Ultrafast",
  description: "Fastest speed, highest usage",
} as const;

const CATALOG_FILE = { PREFIX: "vespin-codex-", NAME: "models.json" } as const;

function serviceTierOf(
  fast: boolean | undefined,
  ultrafast: boolean | undefined,
): ServiceTier | null {
  if (ultrafast === true) return SERVICE_TIER.ULTRAFAST;

  return fast === true ? SERVICE_TIER.FAST : null;
}

const CatalogSchema = Schema.Struct({
  models: Schema.Array(
    Schema.StructWithRest(
      Schema.Struct({ service_tiers: Schema.optionalKey(Schema.Array(Schema.Unknown)) }),
      [Schema.Record(Schema.String, Schema.Unknown)],
    ),
  ),
});

function bundledCatalog() {
  return Schema.decodeUnknownSync(CatalogSchema)(JSON.parse(CODEX_BUNDLED_MODELS_JSON));
}

function ultrafastCatalog(): string {
  const catalog = bundledCatalog();

  const isUltrafast = Schema.is(Schema.Struct({ id: Schema.Literal(SERVICE_TIER.ULTRAFAST) }));

  const models = catalog.models.map((model) => {
    const tiers = model.service_tiers ?? [];

    return tiers.some(isUltrafast)
      ? model
      : { ...model, service_tiers: [...tiers, ULTRAFAST_CATALOG_TIER] };
  });

  return JSON.stringify({ ...catalog, models });
}

function planCatalog(): string {
  const catalog = bundledCatalog();

  const models = catalog.models.map((model) =>
    Object.fromEntries(Object.entries(model).filter(([key]) => key !== "multi_agent_version")),
  );

  return JSON.stringify({ ...catalog, models });
}

const catalogFile = (catalog: string) =>
  Effect.acquireRelease(
    Effect.sync(() => {
      const folder = mkdtempSync(join(tmpdir(), CATALOG_FILE.PREFIX));
      const file = join(folder, CATALOG_FILE.NAME);
      writeFileSync(file, catalog);

      return { folder, file };
    }),
    ({ folder }) => Effect.sync(() => rmSync(folder, { recursive: true, force: true })),
  ).pipe(Effect.map(({ file }) => file));

const API_KEY_PROVIDER = {
  ID: "openai_api_key",
  NAME: "OpenAI API key",
} as const;

const CODEX_AUTH = {
  CHATGPT_TOKENS: "chatgpt_tokens",
  MACHINE_LOGIN: "machine_login",
  API_KEY: "api_key",
} as const;

type CodexAuth = (
  | {
      readonly kind: typeof CODEX_AUTH.MACHINE_LOGIN;
      readonly baseUrl?: string | undefined;
    }
  | {
      readonly kind: typeof CODEX_AUTH.CHATGPT_TOKENS;
      readonly tokenUrl: string;
    }
  | { readonly kind: typeof CODEX_AUTH.API_KEY; readonly baseUrl?: string | undefined }
) & {
  readonly catalog: string;
};

function providerOverrides(auth: CodexAuth): (readonly [string, string])[] {
  if (auth.kind === CODEX_AUTH.MACHINE_LOGIN) {
    return auth.baseUrl === undefined ? [] : [["openai_base_url", toml(auth.baseUrl)]];
  }

  if (auth.kind !== CODEX_AUTH.API_KEY) return [];
  const provider = `model_providers.${API_KEY_PROVIDER.ID}`;

  return [
    ["model_provider", toml(API_KEY_PROVIDER.ID)],
    [`${provider}.name`, toml(API_KEY_PROVIDER.NAME)],
    [`${provider}.base_url`, toml(auth.baseUrl ?? CHATGPT_PROVIDER.BASE_URL)],
    [`${provider}.env_key`, toml(RUNNER_ENV.OPENAI_API_KEY)],
    [`${provider}.wire_api`, toml("responses")],
    [`${provider}.requires_openai_auth`, "false"],
    [`${provider}.supports_websockets`, "false"],
  ];
}

function providerOf(auth: CodexAuth): ProbeTarget {
  if (auth.kind === CODEX_AUTH.CHATGPT_TOKENS) return providerTargetOf(CHATGPT_PROVIDER.BASE_URL);

  if (auth.kind === CODEX_AUTH.API_KEY) {
    return providerTargetOf(auth.baseUrl ?? CHATGPT_PROVIDER.BASE_URL);
  }

  return providerTargetOf(auth.baseUrl ?? CHATGPT_BACKEND_BASE_URL);
}

function featureOverrides(auth: CodexAuth): (readonly [string, string])[] {
  return [
    ["features.fast_mode", "true"],
    ...(auth.kind === CODEX_AUTH.API_KEY ? ([["features.ultrafast_mode", "true"]] as const) : []),
    ["model_catalog_json", toml(auth.catalog)],
  ];
}

const CODEX_HOME_FOLDER = ".codex";

interface CodexPermissions {
  readonly approvalPolicy: AskForApproval;
  readonly approvalsReviewer: ApprovalsReviewer | undefined;
  readonly sandbox: SandboxMode;
  readonly sandboxPolicy: SandboxPolicy;
  readonly overrides: readonly (readonly [string, string])[];
}

const FULL_ACCESS: CodexPermissions = {
  approvalPolicy: "never",
  approvalsReviewer: undefined,
  sandbox: "danger-full-access",
  sandboxPolicy: { type: "dangerFullAccess" },
  overrides: [
    ["approval_policy", toml("never")],
    ["sandbox_mode", toml("danger-full-access")],
  ],
};

const REVIEWER_OF = {
  [PERMISSION_MODE.ASK]: "user",
  [PERMISSION_MODE.AUTO]: "auto_review",
} as const satisfies Record<
  Exclude<PermissionMode, typeof PERMISSION_MODE.FULL_ACCESS>,
  ApprovalsReviewer
>;

function permissionsOf(mode: PermissionMode | undefined): CodexPermissions {
  if (mode === undefined || mode === PERMISSION_MODE.FULL_ACCESS) return FULL_ACCESS;
  const approvalsReviewer = REVIEWER_OF[mode];

  return {
    approvalPolicy: "on-request",
    approvalsReviewer,
    sandbox: "workspace-write",
    sandboxPolicy: {
      type: "workspaceWrite",
      writableRoots: [],
      networkAccess: false,
      excludeTmpdirEnvVar: false,
      excludeSlashTmp: false,
    },
    overrides: [
      ["approval_policy", toml("on-request")],
      ["approvals_reviewer", toml(approvalsReviewer)],
      ["sandbox_mode", toml("workspace-write")],
    ],
  };
}

function mcpServers(servers: readonly McpServer[]): (readonly [string, string])[] {
  return servers.flatMap((server): (readonly [string, string])[] => {
    const key = `mcp_servers.${server.name}`;

    return [
      [`${key}.url`, toml(server.url)],
      [`${key}.bearer_token_env_var`, toml(server.bearerVariable)],
      [`${key}.default_tools_approval_mode`, toml("approve")],
      ...(server.startupTimeoutSeconds === undefined
        ? []
        : ([[`${key}.startup_timeout_sec`, server.startupTimeoutSeconds.toFixed(1)]] as const)),
      ...(server.startup === MCP_STARTUP.BACKGROUND
        ? ([[`${key}.startup_readiness`, toml("catalog")]] as const)
        : []),
      [`${key}.tool_timeout_sec`, server.toolTimeoutSeconds.toFixed(1)],
    ];
  });
}

function appServerArgs(
  config: AdaptedConfig,
  auth: CodexAuth,
  permissions: CodexPermissions,
  toolEnv: Readonly<Record<string, string>>,
): string[] {
  const excluded = [
    RUNNER_ENV.BEARER,
    ...(auth.kind === CODEX_AUTH.API_KEY ? [RUNNER_ENV.OPENAI_API_KEY] : []),
  ];

  const overrides: (readonly [string, string])[] = [
    ...providerOverrides(auth),
    ...featureOverrides(auth),
    ...mcpServers(mcpServersOf(config)),
    ...permissions.overrides,
    ["shell_environment_policy.inherit", toml("all")],
    ["shell_environment_policy.ignore_default_excludes", "true"],
    ["shell_environment_policy.exclude", `[${excluded.map(toml).join(", ")}]`],
    ...(Object.keys(toolEnv).length === 0
      ? []
      : ([
          [
            "shell_environment_policy.set",
            `{ ${Object.entries(toolEnv)
              .map(([name, value]) => `${name} = ${toml(value)}`)
              .join(", ")} }`,
          ],
        ] as const)),
  ];

  return [
    "app-server",
    "--listen",
    "stdio://",
    ...overrides.flatMap(([key, value]) => ["-c", `${key}=${value}`]),
  ];
}

function steerWaits(error: JsonRpcError): boolean {
  if (error.data === undefined || error.data === null) return error.code === INVALID_REQUEST;
  const read = decodeRefusalData(error.data);

  return (
    Option.isSome(read) &&
    codexErrorKind(read.value.codexErrorInfo) === CODEX_ERROR_INFO.ACTIVE_TURN_NOT_STEERABLE
  );
}

function providerMismatch(error: JsonRpcError): boolean {
  return PROVIDER_MISMATCH.test(`${error.detail} ${JSON.stringify(error.data ?? null)}`);
}

function fullAccessForbidden(error: JsonRpcError): boolean {
  return FULL_ACCESS_FORBIDDEN.test(error.detail);
}

function userInput(content: readonly ResolvedContentBlock[]): UserInput[] {
  return content.map((block) =>
    block.type === "text"
      ? { type: "text", text: block.text, text_elements: [] }
      : { type: "image", url: `data:${block.source.media_type};base64,${block.source.data}` },
  );
}

interface CodexLaunch {
  readonly context: SessionContext;
  readonly signals: Queue.Queue<Signal>;
  server: AppServer;
  serverScope: Scope.Closeable;
  threadId: string;
  state: LaunchState;
  readonly sent: Map<string, Outgoing>;
  readonly queue: MessageQueue<Outgoing>;
  compactNext: Outgoing | undefined;
  goal: GoalSeen | undefined;
  goalWait: boolean;
  awaitedGoal: { readonly goal: GoalSeen | undefined } | undefined;
  goalWaits: number;
  readonly auth: CodexAuth;
  readonly permissions: { current: CodexPermissions };
  readonly approvals: Approvals;
  model: string;
  effort: CodexEffort | undefined;
  tier: ServiceTier | null;
  open: boolean;
  readonly mirror: RolloutMirror | undefined;
  readonly providerHost: string;
  readonly probeTarget: ProbeTarget;
  carriedOnAt: number | undefined;
  readonly heard: { count: number };
  readonly snapshot: (lineId: string) => Effect.Effect<CheckoutSnapshot | undefined>;
  opening: string | undefined;
  readonly filesSince: (from: string) => Effect.Effect<TurnFilesSummary | undefined>;
}

function turnFilesOf(launch: CodexLaunch): Effect.Effect<TurnFilesSummary | undefined> {
  const from = launch.opening;
  launch.opening = undefined;

  return from === undefined ? Effect.succeed(undefined) : launch.filesSince(from);
}

function turnTierOf(launch: Pick<CodexLaunch, "auth" | "tier">): ServiceTier | null {
  return launch.tier === SERVICE_TIER.ULTRAFAST && launch.auth.kind !== CODEX_AUTH.API_KEY
    ? SERVICE_TIER.FAST
    : launch.tier;
}

interface ThreadSeen {
  readonly context: SessionContext;
  readonly signals: Queue.Queue<Signal>;
  readonly approvals: Approvals;
  readonly permissions: CodexLaunch["permissions"];
  threadId: string | undefined;
  readonly heard: { count: number };
}

const planTokens = (
  tokenUrl: string,
  { bearer, withhold }: Pick<SessionContext, "bearer" | "withhold">,
  renew: boolean,
): Effect.Effect<ChatgptAuthTokensRefreshResponse, CodexTokenFailed, HttpClient.HttpClient> =>
  Effect.map(
    askPlanTokens(tokenUrl, bearer, renew).pipe(
      Effect.tap(({ accessToken }) => withhold(Redacted.make(accessToken))),
    ),
    // SAFETY: the workspace goes to app-server as the service named it; where it named none, app-server refuses the request.
    (answer) => ({ ...answer, chatgptPlanType: null }) as ChatgptAuthTokensRefreshResponse,
  );

const ApprovalAskSchema = Schema.Struct({
  itemId: Schema.String,
  reason: Schema.optionalKey(Schema.NullOr(Schema.String)),
  command: Schema.optionalKey(Schema.NullOr(Schema.String)),
  cwd: Schema.optionalKey(Schema.NullOr(Schema.String)),
  grantRoot: Schema.optionalKey(Schema.NullOr(Schema.String)),
});

const decodeApprovalAsk = Schema.decodeUnknownOption(ApprovalAskSchema);

const decodeResolved = Schema.decodeUnknownOption(
  Schema.Struct({ requestId: Schema.Union([Schema.Number, Schema.String]) }),
);

type RateLimits = Extract<
  CodexNotification,
  { method: typeof METHOD.RATE_LIMITS_UPDATED }
>["params"]["rateLimits"];

const decodeRateLimits = Schema.decodeUnknownOption(
  Schema.Struct({
    rateLimits: Schema.declare((value): value is RateLimits => Predicate.isObject(value)),
  }),
);

const APPROVAL_ASK = {
  [METHOD.COMMAND_APPROVAL]: { toolName: "commandExecution", title: "Run this command" },
  [METHOD.FILE_CHANGE_APPROVAL]: { toolName: "fileChange", title: "Make this file change" },
} as const;

function isApprovalMethod(method: string): method is keyof typeof APPROVAL_ASK {
  return method === METHOD.COMMAND_APPROVAL || method === METHOD.FILE_CHANGE_APPROVAL;
}

function codexDecisionOf(
  decision: ApprovalDecision,
  by: ApprovalBy,
): Extract<CommandExecutionApprovalDecision, string> {
  if (by === APPROVAL_BY.ENDED || by === APPROVAL_BY.ABORTED) return "cancel";

  switch (decision) {
    case APPROVAL_DECISION.ALLOW:
      return "accept";
    case APPROVAL_DECISION.ALLOW_FOR_AGENT:
      return "acceptForSession";
    case APPROVAL_DECISION.DENY:
      return "decline";
  }
}

function servedAsk(
  seen: ThreadSeen,
  asked: Map<string, string>,
  request: JsonRpcRequest & { readonly method: keyof typeof APPROVAL_ASK },
): Effect.Effect<Schema.Json, JsonRpcRequestFailed> {
  const params = decodeApprovalAsk(request.params);

  if (Option.isNone(params)) {
    return Effect.fail(new JsonRpcRequestFailed({ detail: "the approval request is unreadable" }));
  }

  const { itemId, reason, command, cwd, grantRoot } = params.value;
  const { toolName, title } = APPROVAL_ASK[request.method];
  const requestId = randomUUID();

  const input = Object.fromEntries(
    Object.entries({ command, cwd, grantRoot }).filter(([, value]) => Predicate.isString(value)),
  );

  const ask = {
    requestId,
    toolUseId: itemId,
    toolName,
    title,
    ...(Predicate.isString(reason) && reason !== "" ? { description: reason } : undefined),
    input,
  };

  const key = String(request.id);

  return Effect.sync(() => asked.set(key, requestId)).pipe(
    Effect.andThen(
      holdAsk(seen.approvals, ask, (decision, by) => ({
        decision: codexDecisionOf(decision, by),
      })),
    ),
    Effect.ensuring(Effect.sync(() => asked.delete(key))),
  );
}

const DECLINED_ELICITATION = { action: "decline", content: null, _meta: null } as const;

function reviewNotes(): (notification: CodexNotification) => CodexNotification {
  const notes = new Map<string, string>();

  return (notification) => {
    if (notification.method === METHOD.AUTO_REVIEW_COMPLETED) {
      const { targetItemId, review } = notification.params;
      const why = review.rationale ?? "";

      if (targetItemId === null || targetItemId === undefined) return notification;

      if (review.status === "denied") {
        notes.set(targetItemId, `Codex's automatic review denied this command. ${why}`.trim());
      } else if (review.status === "timedOut") {
        notes.set(targetItemId, "Codex's automatic review timed out, so this command did not run.");
      }

      return notification;
    }

    if (notification.method !== METHOD.ITEM_COMPLETED) return notification;
    const { item } = notification.params;
    const note = notes.get(item.id);

    if (item.type !== "commandExecution" || note === undefined) return notification;
    notes.delete(item.id);
    const said = item.aggregatedOutput ?? "";
    const aggregatedOutput = said === "" ? note : `${said.replace(/\n$/, "")}\n${note}`;

    return {
      ...notification,
      params: { ...notification.params, item: { ...item, aggregatedOutput } },
    };
  };
}

function listenerFor(
  seen: ThreadSeen,
  refresh: Effect.Effect<ChatgptAuthTokensRefreshResponse, CodexTokenFailed> | undefined,
): AppServerListener {
  const annotate = codexMemoryWatch();
  const reviewed = reviewNotes();
  const asked = new Map<string, string>();

  return {
    onRequest: (request) => {
      if (request.method === METHOD.CHATGPT_AUTH_TOKENS_REFRESH && refresh !== undefined) {
        return refresh.pipe(
          Effect.mapError((failure) => new JsonRpcRequestFailed({ detail: failure.detail })),
        );
      }

      if (request.method === METHOD.MCP_ELICITATION) return Effect.succeed(DECLINED_ELICITATION);

      if (seen.permissions.current === FULL_ACCESS || !isApprovalMethod(request.method)) {
        return undefined;
      }

      return servedAsk(seen, asked, { ...request, method: request.method });
    },
    onNotification: (notification) =>
      Effect.gen(function* () {
        const annotated = yield* Effect.promise(() => annotate(notification));

        for (const killed of annotated.killed) yield* seen.context.sink.emit(killed);
        yield* seen.context.sink.emit(reviewed(annotated.message));

        if (notification.method === METHOD.SERVER_REQUEST_RESOLVED) {
          const resolved = decodeResolved(notification.params);

          const requestId = Option.isSome(resolved)
            ? asked.get(String(resolved.value.requestId))
            : undefined;

          if (requestId === undefined) return;
          yield* settleAsk(seen.approvals, requestId, APPROVAL_DECISION.DENY, APPROVAL_BY.ABORTED);

          return;
        }

        if (notification.method === METHOD.TURN_STARTED) {
          const { threadId, turn } = notification.params;

          if (threadId !== seen.threadId) return;
          yield* Queue.offer(seen.signals, { kind: SIGNAL.TURN_STARTED, turnId: turn.id });

          return;
        }

        if (notification.method === METHOD.THREAD_GOAL_UPDATED) {
          const { threadId, goal } = notification.params;

          if (threadId !== seen.threadId) return;
          yield* Queue.offer(seen.signals, { kind: SIGNAL.GOAL_UPDATED, goal });

          return;
        }

        if (notification.method === METHOD.THREAD_GOAL_CLEARED) {
          if (notification.params.threadId !== seen.threadId) return;
          yield* Queue.offer(seen.signals, { kind: SIGNAL.GOAL_CLEARED });

          return;
        }

        if (notification.method === METHOD.TURN_COMPLETED) {
          const { threadId, turn } = notification.params;

          if (threadId !== seen.threadId) return;
          yield* Queue.offer(seen.signals, {
            kind: SIGNAL.TURN_COMPLETED,
            turnId: turn.id,
            status: turn.status,
            error: turn.error?.message,
            errorInfo: turn.error?.codexErrorInfo,
          });

          return;
        }

        if (notification.method !== METHOD.ITEM_STARTED) return;
        const { threadId, item } = notification.params;

        if (threadId !== seen.threadId) return;

        if (item.type !== "userMessage") {
          seen.heard.count += 1;

          return;
        }

        if (item.clientId === null) return;
        yield* Queue.offer(seen.signals, { kind: SIGNAL.MESSAGE_TAKEN, clientId: item.clientId });
      }),
    onExit: (stderrTail) =>
      Queue.offer(seen.signals, { kind: SIGNAL.EXITED, stderrTail }).pipe(Effect.asVoid),
  };
}

const ROLLOUT_UNREAD = "the thread's rollout could not be read from the service";

class RolloutUnread extends Data.TaggedError("RolloutUnread") {}

const ROLLOUT_UNKEPT = "the thread's rollout could not be kept at the service";

class RolloutUnkept extends Data.TaggedError("RolloutUnkept") {}

function openFailureDetail(failure: RolloutUnread | RolloutUnkept | JsonRpcError): string {
  if (Predicate.isTagged(failure, "RolloutUnread")) return ROLLOUT_UNREAD;

  if (Predicate.isTagged(failure, "RolloutUnkept")) return ROLLOUT_UNKEPT;

  return `${failure.method}: ${failure.detail}`;
}

const openAppServer = Effect.fn("agent-runner/openAppServer")(function* (
  launch: Pick<
    CodexLaunch,
    "context" | "signals" | "model" | "auth" | "heard" | "permissions" | "approvals"
  >,
  rollouts: Effect.Effect<boolean>,
) {
  const { config, env, opening } = launch.context;
  const { auth } = launch;
  const serverScope = yield* Scope.make();
  const client = yield* HttpClient.HttpClient;

  const tokensOf = (renew: boolean) =>
    auth.kind === CODEX_AUTH.CHATGPT_TOKENS
      ? planTokens(auth.tokenUrl, launch.context, renew).pipe(
          Effect.provideService(HttpClient.HttpClient, client),
        )
      : undefined;

  const tokens = tokensOf(false);

  const permissions = launch.permissions.current;

  const seen: ThreadSeen = {
    context: launch.context,
    signals: launch.signals,
    approvals: launch.approvals,
    permissions: launch.permissions,
    threadId: opening.kind === HARNESS_OPENING.RESUME ? opening.session : undefined,
    heard: launch.heard,
  };

  const server = yield* spawnAppServer(
    {
      executable: config.executable,
      args: appServerArgs(config, launch.auth, permissions, toolEnvOf(env)),
      cwd: config.cwd,
      env: {
        ...env,
        PATH: pathWithCodexTools(config.executable, env.PATH),
        ...withheldExcept([
          RUNNER_ENV.OPENAI_API_KEY,
          RUNNER_ENV.CURSOR_API_KEY,
          RUNNER_ENV.GEMINI_API_KEY,
        ]),
      },
      inRunnerGroup: runsOnHost(env),
    },
    listenerFor(seen, tokensOf(true)),
  ).pipe(Scope.provide(serverScope), (spawned) =>
    launch.context.trace.step(RUNNER_SPAN.CLI, spawned),
  );

  const opened = Effect.gen(function* () {
    yield* server.request(METHOD.INITIALIZE, {
      clientInfo: CLIENT_INFO,
      capabilities:
        tokens === undefined ? null : { experimentalApi: true, requestAttestation: false },
    });
    yield* server.notify(METHOD.INITIALIZED);

    if (tokens !== undefined) {
      const signedIn = yield* tokens.pipe(
        Effect.mapError(
          (failure) =>
            new JsonRpcError({ method: METHOD.ACCOUNT_LOGIN_START, detail: failure.detail }),
        ),
      );

      yield* server.request(METHOD.ACCOUNT_LOGIN_START, {
        type: "chatgptAuthTokens",
        ...signedIn,
      });
    }

    const skills = installedSkillsPath(config.installedSkills, INSTALLED_SKILLS.SKILLS);

    if (skills !== undefined) {
      yield* server.request(METHOD.SKILLS_EXTRA_ROOTS_SET, { extraRoots: [skills] });
    }

    if (!(yield* rollouts)) return yield* new RolloutUnread();

    const thread = {
      cwd: config.cwd,
      model: launch.model,
      approvalPolicy: permissions.approvalPolicy,
      ...(permissions.approvalsReviewer === undefined
        ? undefined
        : { approvalsReviewer: permissions.approvalsReviewer }),
      sandbox: permissions.sandbox,
      developerInstructions: config.developerInstructions,
    } satisfies ThreadStartParams;

    const forking = (forkedId: string) =>
      server.request(METHOD.THREAD_FORK, { ...thread, threadId: forkedId, excludeTurns: true });

    const { answer, forked } =
      opening.kind === HARNESS_OPENING.FRESH
        ? { answer: yield* server.request(METHOD.THREAD_START, thread), forked: false }
        : opening.kind === HARNESS_OPENING.FORK
          ? { answer: yield* forking(opening.session), forked: true }
          : yield* server
              .request(METHOD.THREAD_RESUME, {
                ...thread,
                threadId: opening.session,
                excludeTurns: true,
              })
              .pipe(
                Effect.map((resumed) => ({ answer: resumed, forked: false })),
                Effect.catchIf(providerMismatch, () =>
                  Effect.map(forking(opening.session), (forkedAnswer) => ({
                    answer: forkedAnswer,
                    forked: true,
                  })),
                ),
              );

    const opened = decodeThreadAnswer(answer);

    if (Option.isNone(opened)) {
      return yield* new JsonRpcError({
        method: METHOD.THREAD_START,
        detail: "no thread in the answer",
      });
    }

    seen.threadId = opened.value.thread.id;

    return { ...opened.value.thread, forked };
  });

  const openedThread = yield* opened.pipe(
    (handshake) => launch.context.trace.step(RUNNER_SPAN.HANDSHAKE, handshake),
    Effect.tapError(() => Scope.close(serverScope, Exit.void)),
  );

  return {
    server,
    serverScope,
    threadId: openedThread.id,
    path: openedThread.path ?? undefined,
    forked: openedThread.forked,
  };
});

const TURNS_PAGE = 10;

const revertedBefore = Effect.fn("agent-runner/codex/revertedBefore")(function* (
  server: AppServer,
  threadId: string,
  rewindBefore: string,
): Effect.fn.Return<string | undefined, JsonRpcError> {
  let cursor: string | null = null;

  for (;;) {
    const page = decodeTurnsPage(
      yield* server.request(METHOD.THREAD_TURNS_LIST, {
        threadId,
        cursor,
        limit: TURNS_PAGE,
        sortDirection: "desc",
        itemsView: "full",
      }),
    );

    if (Option.isNone(page)) {
      return yield* new JsonRpcError({
        method: METHOD.THREAD_TURNS_LIST,
        detail: "no turns in the answer",
      });
    }

    const taking = page.value.data.find((turn) =>
      turn.items.some((item) => item.type === "userMessage" && item.clientId === rewindBefore),
    );

    if (taking !== undefined) {
      const answer = yield* server.request(METHOD.THREAD_REVERT, {
        threadId,
        beforeTurnId: taking.id,
      });

      const reverted = decodeThreadAnswer(answer);

      if (Option.isNone(reverted)) {
        return yield* new JsonRpcError({
          method: METHOD.THREAD_REVERT,
          detail: "no thread in the answer",
        });
      }

      return reverted.value.thread.path ?? undefined;
    }

    if (page.value.nextCursor === null) {
      yield* Effect.logWarning("agent-runner: the thread holds no message to rewind before");

      return undefined;
    }

    cursor = page.value.nextCursor;
  }
});

const startTurn = Effect.fn("agent-runner/startTurn")(function* (
  launch: CodexLaunch,
  messages: readonly Outgoing[],
) {
  const merged: Outgoing =
    messages.length === 1 && messages[0] !== undefined
      ? messages[0]
      : {
          clientId: randomUUID(),
          input: messages.flatMap((message) => message.input),
          lines: messages.flatMap((message) => message.lines),
        };

  const first = merged.lines[0];
  const snapshot = launch.open || first === undefined ? undefined : yield* launch.snapshot(first);

  if (!launch.open && launch.opening === undefined) launch.opening = snapshot?.commit;
  launch.open = true;
  const outgoing: Outgoing = { ...merged, snapshot };

  const request = Effect.suspend(() => {
    const { approvalPolicy, approvalsReviewer, sandboxPolicy } = launch.permissions.current;

    return launch.server.request(METHOD.TURN_START, {
      threadId: launch.threadId,
      clientUserMessageId: outgoing.clientId,
      input: [...outgoing.input],
      model: launch.model,
      effort: launch.effort ?? null,
      approvalPolicy,
      ...(approvalsReviewer === undefined ? undefined : { approvalsReviewer }),
      sandboxPolicy,
      serviceTier: turnTierOf(launch),
    });
  });

  const answer = decodeTurnAnswer(
    yield* request.pipe(
      Effect.catchIf(fullAccessForbidden, () => {
        launch.permissions.current = permissionsOf(PERMISSION_MODE.AUTO);

        return Effect.andThen(
          Effect.logWarning("agent-runner: Codex's policy forbids full access, so it runs in Auto"),
          request,
        );
      }),
    ),
  );

  if (Option.isNone(answer)) {
    return yield* new JsonRpcError({
      method: METHOD.TURN_START,
      detail: "no turn in the answer",
    });
  }

  launch.state = { kind: LAUNCH_STATE.TURN, id: answer.value.turn.id, stopping: false };
  launch.goalWait = false;
  launch.sent.set(outgoing.clientId, outgoing);
  yield* launch.queue.accept(outgoing.lines, outgoing.snapshot);
});

const COMPACTION_TURN = "";

const GOAL_CONTINUE_WAIT = Duration.seconds(30);

const GOAL_READ_WAIT = Duration.seconds(5);

const startCompaction = Effect.fn("agent-runner/codex/startCompaction")(function* (
  launch: CodexLaunch,
  outgoing: Outgoing,
) {
  yield* launch.server.request(METHOD.THREAD_COMPACT_START, { threadId: launch.threadId });
  launch.state = { kind: LAUNCH_STATE.TURN, id: COMPACTION_TURN, stopping: false };
  yield* launch.queue.accept(outgoing.lines, outgoing.snapshot);
});

const takeMessage = Effect.fn("agent-runner/codex/takeMessage")(function* (
  launch: CodexLaunch,
  line: LineOf<typeof INPUT_LINE.MESSAGE>,
) {
  yield* launch.context.trace.taken;
  const content = resolveContentBlocks(line.content);
  yield* denyForMessage(launch.approvals, content);
  const uuid = line.uuid ?? randomUUID();
  const outgoing: Outgoing = { clientId: uuid, input: userInput(content), lines: [uuid] };
  const { state } = launch;

  if (line.goal === true) return yield* askGoal(launch, outgoing, content);

  if (line.compact === true) {
    if (state.kind === LAUNCH_STATE.IDLE) yield* startCompaction(launch, outgoing);
    else launch.compactNext = outgoing;

    return undefined;
  }

  if (state.kind === LAUNCH_STATE.IDLE) {
    yield* startTurn(launch, [outgoing]);

    return undefined;
  }

  if (state.kind === LAUNCH_STATE.RECONNECTING || state.stopping) {
    launch.queue.hold(outgoing);

    return undefined;
  }

  const steered = yield* launch.server
    .request(METHOD.TURN_STEER, {
      threadId: launch.threadId,
      expectedTurnId: state.id,
      clientUserMessageId: outgoing.clientId,
      input: [...outgoing.input],
    })
    .pipe(
      Effect.as(true),
      Effect.catchIf(steerWaits, () => Effect.succeed(false)),
    );

  if (!steered) {
    launch.queue.hold(outgoing);

    return undefined;
  }

  launch.sent.set(outgoing.clientId, outgoing);
  yield* launch.queue.accept(outgoing.lines, outgoing.snapshot);

  return undefined;
});

const takeStop = Effect.fn("agent-runner/codex/takeStop")(function* (launch: CodexLaunch) {
  const { state } = launch;

  if (state.kind !== LAUNCH_STATE.TURN) return ended(RUNNER_END.STOPPED);
  launch.state = { ...state, stopping: true };

  const interrupted = yield* launch.server
    .request(METHOD.TURN_INTERRUPT, { threadId: launch.threadId, turnId: state.id })
    .pipe(
      Effect.as(true),
      Effect.catch(() =>
        Effect.logWarning("agent-runner: turn/interrupt failed").pipe(Effect.as(false)),
      ),
    );

  return interrupted ? undefined : ended(RUNNER_END.STOPPED);
});

const takeModel = Effect.fn("agent-runner/codex/takeModel")(function* (
  launch: CodexLaunch,
  line: LineOf<typeof INPUT_LINE.MODEL>,
) {
  if (line.model !== undefined) launch.model = line.model;

  if (line.fast !== undefined || line.ultrafast !== undefined) {
    launch.tier = serviceTierOf(line.fast, line.ultrafast);
  }

  if (line.effort !== undefined && isCodexEffort(line.effort)) launch.effort = line.effort;
  else if (line.effort !== undefined) {
    yield* Effect.logWarning("agent-runner: skipped an effort Codex does not take");
  }
});

function isWarm({ state }: CodexLaunch): boolean {
  return state.kind === LAUNCH_STATE.IDLE && state.warm;
}

function takeLine(launch: CodexLaunch, text: string) {
  return takeInputLine<LaunchOutcome, JsonRpcError, Scope.Scope>(text, {
    firstSequence: launch.context.config.firstSequence,
    message: (line) => takeMessage(launch, line),
    stop: takeStop(launch),
    retire: Effect.succeed(
      isWarm(launch) && launch.queue.isEmpty() ? ended(RUNNER_END.IDLED) : undefined,
    ),
    warm: Effect.void,
    approval: (line) => takeApproval(launch.approvals, line),
    model: (line) => takeModel(launch, line),
  });
}

function mirrored(launch: Pick<CodexLaunch, "mirror">) {
  if (launch.mirror === undefined) return Effect.void;

  return mirrorRollout(launch.mirror).pipe(
    Effect.catch((error) =>
      Effect.logWarning(`agent-runner: the rollout was not mirrored: ${rolloutFailureKind(error)}`),
    ),
  );
}

const sayPlanLimits = Effect.fn("agent-runner/codex/sayPlanLimits")(function* (
  launch: CodexLaunch,
) {
  if (launch.auth.kind === CODEX_AUTH.API_KEY) return;

  const read = yield* launch.server
    .request(METHOD.RATE_LIMITS_READ, { excludeResetCreditDetails: true })
    .pipe(
      Effect.map(decodeRateLimits),
      Effect.catch(() => Effect.succeedNone),
    );

  if (Option.isNone(read)) {
    yield* Effect.logWarning("agent-runner: Codex did not say when its plan's limit resets");

    return;
  }

  yield* launch.context.sink.emit({
    method: METHOD.RATE_LIMITS_UPDATED,
    params: { rateLimits: read.value.rateLimits },
  });
});

function unkept(error: Cause.UnknownError) {
  return Effect.logWarning(
    `agent-runner: the rollout was not kept: ${rolloutFailureKind(error)}`,
  ).pipe(Effect.andThen(Effect.fail(new RolloutUnkept())));
}

function keptRollout(mirror: RolloutMirror) {
  return mirrorRollout(mirror).pipe(Effect.retry(STORE_RETRY), Effect.catch(unkept));
}

const takeTurnCompleted = Effect.fn("agent-runner/codex/takeTurnCompleted")(function* (
  launch: CodexLaunch,
  signal: Extract<Signal, { kind: typeof SIGNAL.TURN_COMPLETED }>,
) {
  const { state } = launch;

  if (state.kind !== LAUNCH_STATE.TURN || signal.turnId !== state.id) return undefined;
  launch.state = IDLE;
  yield* mirrored(launch);

  if (state.stopping) {
    const waiting = launch.queue.takeAll();
    launch.sent.clear();

    if (waiting.length === 0) return ended(RUNNER_END.STOPPED);
    yield* startTurn(launch, waiting);

    return undefined;
  }

  if (signal.status === "failed" && codexConnectionLost(signal.errorInfo)) {
    return yield* connectionLost(launch);
  }

  if (signal.status === "failed") {
    if (codexErrorKind(signal.errorInfo) === CODEX_ERROR_INFO.USAGE_LIMIT_EXCEEDED) {
      yield* sayPlanLimits(launch);
    }

    return ended(RUNNER_END.FAILED, signal.error ?? "the turn failed");
  }

  if (signal.status === "interrupted") {
    return ended(RUNNER_END.FAILED, signal.error ?? "the turn was interrupted");
  }

  const unanswered = [...launch.sent.values(), ...launch.queue.takeAll()];
  launch.sent.clear();

  if (unanswered.length > 0) {
    yield* startTurn(launch, unanswered);

    return undefined;
  }

  for (;;) {
    const queued = yield* Queue.poll(launch.signals);

    if (Option.isNone(queued)) break;
    const done = yield* takeSignal(launch, queued.value);

    if (done !== undefined) return done;
  }

  if (launch.state.kind !== LAUNCH_STATE.IDLE) return undefined;
  launch.open = false;
  const compaction = launch.compactNext;

  if (compaction !== undefined) {
    launch.compactNext = undefined;
    yield* startCompaction(launch, compaction);

    return undefined;
  }

  if (goalRuns(launch.goal)) return yield* waitOnGoal(launch);

  return yield* turnOver(launch);
});

const waitOnGoal = Effect.fn("agent-runner/codex/waitOnGoal")(function* (launch: CodexLaunch) {
  launch.goalWaits += 1;
  launch.goalWait = true;
  launch.state = IDLE;
  const wait = launch.goalWaits;
  yield* Effect.forkScoped(
    Effect.sleep(GOAL_CONTINUE_WAIT).pipe(
      Effect.andThen(Queue.offer(launch.signals, { kind: SIGNAL.GOAL_STALLED, wait })),
    ),
  );

  return undefined;
});

const turnOver = Effect.fn("agent-runner/codex/turnOver")(function* (launch: CodexLaunch) {
  launch.goalWait = false;

  if (launch.context.config.warm !== true) return ended(RUNNER_END.TURN_ENDED);
  launch.state = { kind: LAUNCH_STATE.IDLE, warm: true };
  const files = yield* turnFilesOf(launch);
  yield* launch.context.sink.emit({
    type: RUNNER_EVENT.IDLE,
    ...(files === undefined ? undefined : { files }),
  });

  return undefined;
});

const standingGoal = Effect.fn("agent-runner/codex/standingGoal")(function* (
  server: AppServer,
  threadId: string,
) {
  const answer = yield* server.request(METHOD.THREAD_GOAL_GET, { threadId }).pipe(
    Effect.timeoutOption(GOAL_READ_WAIT),
    Effect.option,
    Effect.map((read) => Option.flatMap(Option.flatten(read), decodeGoalAnswer)),
  );

  return Option.isSome(answer) ? (answer.value.goal ?? undefined) : undefined;
});

const goalAsked = Effect.fn("agent-runner/codex/goalAsked")(function* (
  launch: CodexLaunch,
  ask: GoalAsk,
) {
  const { threadId, server } = launch;
  const standing = launch.goal;

  switch (ask.kind) {
    case GOAL_ASK.SET: {
      if (ask.objective.length > GOAL_OBJECTIVE_MAX) return undefined;

      if (standing !== undefined && standing.objective !== ask.objective) {
        yield* server.request(METHOD.THREAD_GOAL_CLEAR, { threadId, origin: "user" });
        const cleared = goalCleared(standing);
        launch.goal = undefined;

        if (cleared !== undefined) yield* launch.context.sink.emit(cleared);
      }

      const answer = yield* server.request(METHOD.THREAD_GOAL_SET, {
        threadId,
        origin: "user",
        objective: ask.objective,
        status: "active",
      });

      return Option.getOrUndefined(decodeGoalAnswer(answer));
    }

    case GOAL_ASK.PAUSE:
    case GOAL_ASK.RESUME: {
      if (standing === undefined) return undefined;

      const answer = yield* server.request(METHOD.THREAD_GOAL_SET, {
        threadId,
        origin: "user",
        status: ask.kind === GOAL_ASK.PAUSE ? "paused" : "active",
      });

      return Option.getOrUndefined(decodeGoalAnswer(answer));
    }

    case GOAL_ASK.CLEAR:
      if (standing === undefined) yield* launch.context.sink.emit(goalClearedUnnamed());
      yield* server.request(METHOD.THREAD_GOAL_CLEAR, { threadId, origin: "user" });

      return { goal: null };
    case GOAL_ASK.NONE:
      return undefined;
  }
});

const askGoal = Effect.fn("agent-runner/codex/askGoal")(function* (
  launch: CodexLaunch,
  outgoing: Outgoing,
  content: readonly ContentBlock[],
) {
  const text = content.flatMap((block) => (block.type === "text" ? [block.text] : [])).join("\n");
  const waited = launch.goalWait;
  const ask = goalAskOf(text) ?? { kind: GOAL_ASK.NONE };
  const first = outgoing.lines[0];

  const opens =
    (ask.kind === GOAL_ASK.SET || ask.kind === GOAL_ASK.RESUME) &&
    launch.state.kind === LAUNCH_STATE.IDLE &&
    !launch.open &&
    launch.opening === undefined &&
    first !== undefined;

  const snapshot = opens ? yield* launch.snapshot(first) : undefined;

  if (snapshot !== undefined) launch.opening = snapshot.commit;

  const answer = yield* goalAsked(launch, ask).pipe(
    Effect.catch((error) =>
      Effect.as(
        Effect.logWarning(
          `agent-runner: app-server refused ${error.method} (${error.code ?? "no code"})`,
        ),
        undefined,
      ),
    ),
  );

  yield* launch.queue.accept(outgoing.lines, snapshot);

  if (answer !== undefined) launch.awaitedGoal = { goal: answer.goal ?? undefined };

  const outcome =
    answer === undefined ? undefined : yield* goalSaid(launch, answer.goal ?? undefined);

  if (launch.state.kind !== LAUNCH_STATE.IDLE) return outcome;

  if (waited && !launch.goalWait) return outcome;

  return goalRuns(launch.goal) ? yield* waitOnGoal(launch) : yield* turnOver(launch);
});

const goalHeard = (launch: CodexLaunch, goal: GoalSeen | undefined) => {
  const awaited = launch.awaitedGoal;

  if (awaited !== undefined) {
    if (sameGoal(goal, awaited.goal)) {
      launch.awaitedGoal = undefined;

      return Effect.succeed(undefined);
    }

    if (!newerGoal(goal, awaited.goal)) return Effect.succeed(undefined);
    launch.awaitedGoal = undefined;
  }

  return goalSaid(launch, goal);
};

const goalSaid = Effect.fn("agent-runner/codex/goalSaid")(function* (
  launch: CodexLaunch,
  goal: GoalSeen | undefined,
) {
  const cleared = goal === undefined ? goalCleared(launch.goal) : undefined;

  const moves =
    goal !== undefined ? goalMoves(launch.goal, goal) : cleared === undefined ? [] : [cleared];

  launch.goal = goal;

  for (const move of moves) yield* launch.context.sink.emit(move);

  if (launch.goalWait && !goalRuns(goal) && launch.state.kind === LAUNCH_STATE.IDLE) {
    return yield* turnOver(launch);
  }

  return undefined;
});

const connectionLost = Effect.fn("agent-runner/codex/connectionLost")(function* (
  launch: CodexLaunch,
) {
  if (launch.carriedOnAt === launch.heard.count) {
    yield* Effect.logWarning(
      "agent-runner: the connection was lost again before the model answered",
    );

    return ended(
      RUNNER_END.FAILED,
      connectionLostFailure(launch.providerHost, CONNECTION_LOST_DETAIL.LOST_AGAIN),
    );
  }

  yield* Effect.logWarning(`agent-runner: lost the connection to ${launch.providerHost}`);
  launch.state = { kind: LAUNCH_STATE.RECONNECTING };
  yield* launch.context.sink.emit({
    type: RUNNER_EVENT.CONNECTION_LOST,
    host: launch.providerHost,
  });
  yield* awaitProvider(launch.probeTarget).pipe(
    Effect.flatMap((answered) => Queue.offer(launch.signals, { kind: SIGNAL.PROBED, answered })),
    Effect.forkScoped,
  );

  return undefined;
});

const connectionProbed = Effect.fn("agent-runner/codex/connectionProbed")(function* (
  launch: CodexLaunch,
  answered: boolean,
) {
  if (launch.state.kind !== LAUNCH_STATE.RECONNECTING) return undefined;
  launch.state = IDLE;

  if (!answered) {
    yield* Effect.logWarning(`agent-runner: ${launch.providerHost} did not answer within the wait`);

    return ended(
      RUNNER_END.FAILED,
      connectionLostFailure(launch.providerHost, CONNECTION_LOST_DETAIL.GAVE_UP),
    );
  }

  launch.carriedOnAt = launch.heard.count;
  const waiting = launch.queue.takeAll();

  if (waiting.length > 0) yield* startTurn(launch, waiting);
  yield* launch.context.sink.emit({
    type: RUNNER_EVENT.CONNECTION_RESTORED,
    host: launch.providerHost,
    carryOn: waiting.length === 0,
  });

  return undefined;
});

function takeSignal(
  launch: CodexLaunch,
  signal: Signal,
): Effect.Effect<
  LaunchOutcome | undefined,
  JsonRpcError,
  ChildProcessSpawner.ChildProcessSpawner | ProviderProbe | Scope.Scope
> {
  switch (signal.kind) {
    case SIGNAL.LINE:
      return takeLine(launch, signal.text);
    case SIGNAL.INPUT_CLOSED: {
      const idle = launch.state.kind !== LAUNCH_STATE.TURN && launch.queue.isEmpty();

      return Effect.succeed(idle ? ended(RUNNER_END.INPUT_CLOSED) : undefined);
    }

    case SIGNAL.MESSAGE_TAKEN:
      launch.sent.delete(signal.clientId);

      return Effect.succeed(undefined);
    case SIGNAL.TURN_STARTED:
      if (launch.state.kind === LAUNCH_STATE.TURN && launch.state.id === COMPACTION_TURN) {
        launch.state = { ...launch.state, id: signal.turnId };
      }

      launch.awaitedGoal = undefined;

      if (launch.state.kind === LAUNCH_STATE.IDLE && goalRuns(launch.goal)) {
        launch.goalWait = false;
        launch.open = true;
        launch.state = { kind: LAUNCH_STATE.TURN, id: signal.turnId, stopping: false };
      }

      return Effect.succeed(undefined);
    case SIGNAL.GOAL_UPDATED:
      return goalHeard(launch, signal.goal);
    case SIGNAL.GOAL_CLEARED:
      return goalHeard(launch, undefined);
    case SIGNAL.GOAL_STALLED:
      return launch.goalWait &&
        signal.wait === launch.goalWaits &&
        launch.state.kind === LAUNCH_STATE.IDLE
        ? turnOver(launch)
        : Effect.succeed(undefined);
    case SIGNAL.TURN_COMPLETED:
      return takeTurnCompleted(launch, signal);
    case SIGNAL.PROBED:
      return connectionProbed(launch, signal.answered);
    case SIGNAL.EXITED:
      return Effect.succeed(
        ended(RUNNER_END.FAILED, `app-server exited: ${signal.stderrTail.trim()}`.trim()),
      );
    case SIGNAL.CUT_OFF:
      return Effect.succeed(ended(RUNNER_END.FAILED, signal.why));
  }
}

const authOf = Effect.fn("agent-runner/codexAuthOf")(function* (context: SessionContext) {
  if (handedValue(context.env, RUNNER_ENV.OPENAI_API_KEY) !== undefined) {
    const baseUrl = handsGateway(context.env)
      ? handedValue(context.env, GATEWAY_ENV.OPENAI_BASE_URL)
      : undefined;

    return {
      kind: CODEX_AUTH.API_KEY,
      ...(baseUrl === undefined ? undefined : { baseUrl }),
      catalog: yield* catalogFile(ultrafastCatalog()),
    } as const;
  }

  if (runsOnHost(context.env)) {
    const baseUrl = handedValue(context.env, GATEWAY_ENV.OPENAI_BASE_URL);

    return {
      kind: CODEX_AUTH.MACHINE_LOGIN,
      ...(baseUrl === undefined ? undefined : { baseUrl }),
      catalog: yield* catalogFile(planCatalog()),
    } as const;
  }

  return {
    kind: CODEX_AUTH.CHATGPT_TOKENS,
    tokenUrl: context.config.tokenUrl,
    catalog: yield* catalogFile(planCatalog()),
  } as const;
});

function codexHomeOf(env: Readonly<Record<string, string | undefined>>): string | undefined {
  const named = env.CODEX_HOME;

  if (named !== undefined && named !== "") return named;
  const home = env.HOME;

  return runsOnHost(env) && home !== undefined && home !== ""
    ? join(home, CODEX_HOME_FOLDER)
    : undefined;
}

function pathWithCodexTools(executable: string, path: string | undefined): string | undefined {
  const tools = join(dirname(executable), "..", "codex-path");

  if (!existsSync(tools)) return path;

  return path === undefined || path === "" ? tools : `${tools}${delimiter}${path}`;
}

const runCodex = Effect.fn("agent-runner/runCodex")(function* (
  context: SessionContext,
  signals: Queue.Queue<Signal>,
) {
  const { config, opening } = context;
  const snapshots = yield* CheckoutSnapshots;
  const auth = yield* authOf(context);
  const codexHome = codexHomeOf(context.env);

  const store =
    config.transcriptsUrl === undefined || codexHome === undefined
      ? undefined
      : {
          store: transcriptStore(config.transcriptsUrl, context.bearer, context.trace.headers),
          codexHome,
        };

  const restoring = yield* (
    store === undefined || opening.kind === HARNESS_OPENING.FRESH
      ? Effect.void
      : restoreRollouts(store.store, store.codexHome, opening.session)
  ).pipe(
    Effect.as(true),
    Effect.orElseSucceed(() => false),
    Effect.forkScoped,
  );

  const heard = { count: 0 };
  const provider = providerOf(auth);
  const permissions = { current: permissionsOf(config.permissionMode) };
  const approvals = yield* openApprovals(context.sink);

  const opened = yield* openAppServer(
    { context, signals, model: config.model, auth, heard, permissions, approvals },
    Fiber.join(restoring),
  ).pipe(Effect.result);

  if (Result.isFailure(opened)) {
    return ended(RUNNER_END.FAILED, openFailureDetail(opened.failure));
  }

  const { path, forked, ...server } = opened.success;

  const resumed = opening.kind !== HARNESS_OPENING.FRESH && !forked;

  const mirroring = yield* Effect.gen(function* () {
    const segment =
      opening.kind !== HARNESS_OPENING.FRESH && opening.rewindBefore !== undefined
        ? yield* revertedBefore(server.server, server.threadId, opening.rewindBefore).pipe(
            Effect.tapError((error) =>
              Effect.logWarning(`agent-runner: the thread was not rewound: ${error.method}`),
            ),
          )
        : undefined;

    if (store === undefined) return undefined;

    const mirrorAt = (rollout: string, held: boolean) =>
      openRolloutMirror(store.store, store.codexHome, server.threadId, rollout, held).pipe(
        Effect.catch(unkept),
      );

    if (path !== undefined && segment !== undefined && !resumed) {
      yield* keptRollout(yield* mirrorAt(path, false));
    }

    const mirroredPath = segment ?? path;

    return mirroredPath === undefined
      ? undefined
      : yield* mirrorAt(mirroredPath, resumed && segment === undefined);
  }).pipe(
    Effect.tapError(() => Scope.close(server.serverScope, Exit.void)),
    Effect.result,
  );

  if (Result.isFailure(mirroring)) {
    return ended(RUNNER_END.FAILED, openFailureDetail(mirroring.failure));
  }

  const mirror = mirroring.success;

  const standing = yield* standingGoal(server.server, server.threadId);

  const launch: CodexLaunch = {
    context,
    signals,
    ...server,
    state: { kind: LAUNCH_STATE.IDLE, warm: config.warm === true },
    sent: new Map(),
    queue: messageQueue(context.sink),
    compactNext: undefined,
    goal: standing,
    awaitedGoal: resumed ? { goal: standing } : undefined,
    goalWait: false,
    goalWaits: 0,
    auth,
    permissions,
    approvals,
    model: config.model,
    effort: config.effort,
    tier: serviceTierOf(config.fast, config.ultrafast),
    open: false,
    mirror,
    providerHost: provider.host,
    probeTarget: probeTargetOf(context.env, provider),
    carriedOnAt: undefined,
    heard,
    snapshot: (lineId) =>
      config.agentId === undefined
        ? Effect.succeed(undefined)
        : snapshots.take(checkoutOf(config), config.agentId, lineId),
    opening: undefined,
    filesSince: (from) => snapshots.summarize(checkoutOf(config), from),
  };

  yield* forwardLines(context.lines, signals);

  const outcome = yield* controlLoop({
    signals,
    config,
    warm: () => isWarm(launch),
    take: (signal: Signal) => takeSignal(launch, signal),
  }).pipe(
    Effect.catch((error: JsonRpcError) =>
      Effect.succeed(ended(RUNNER_END.FAILED, `${error.method}: ${error.detail}`)),
    ),
  );

  yield* denyWaiting(approvals, APPROVAL_BY.ENDED);
  yield* Scope.close(launch.serverScope, Exit.void);

  const kept =
    mirror === undefined ||
    (yield* keptRollout(mirror).pipe(
      Effect.as(true),
      Effect.orElseSucceed(() => false),
    ));

  const files = yield* turnFilesOf(launch);

  const settled =
    kept || outcome.end === RUNNER_END.FAILED ? outcome : ended(RUNNER_END.FAILED, ROLLOUT_UNKEPT);

  return files === undefined ? settled : { ...settled, files };
});

const launchCodex = Effect.fn("agent-runner/launchCodex")(function* (
  launch: HarnessLaunch<AdaptedConfig>,
) {
  const events = yield* Queue.unbounded<RunnerMessage, Cause.Done>();
  const signals = yield* Queue.unbounded<Signal>();

  const canonicalized = codexCanonicalizer();

  const sink: Pick<EventSink, "emit"> = {
    emit: (message) => Effect.asVoid(Queue.offer(events, canonicalized(message))),
  };

  const running = yield* runCodex({ ...launch, sink }, signals).pipe(
    Effect.tap(() => Queue.end(events)),
    Effect.forkScoped,
  );

  return {
    events: Stream.fromQueue(events),
    stop: (why) => Effect.asVoid(Queue.offer(signals, { kind: SIGNAL.CUT_OFF, why })),
    outcome: Fiber.join(running),
  } satisfies HarnessSession;
});

export const codexAdapter: HarnessAdapter<
  AdaptedConfig,
  | ChildProcessSpawner.ChildProcessSpawner
  | CheckoutSnapshots
  | HttpClient.HttpClient
  | ProviderProbe
> = {
  launch: launchCodex,
};
