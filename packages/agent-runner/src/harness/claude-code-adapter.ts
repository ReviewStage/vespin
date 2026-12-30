import { randomUUID, type UUID } from "node:crypto";
import {
  getSessionMessages,
  type HookCallback,
  type HookCallbackMatcher,
  type McpServerConfig,
  type Options,
  type Query,
  type SDKMessage,
  type SDKUserMessage,
  type SessionStore,
  startup,
} from "@anthropic-ai/claude-agent-sdk";
import { CommandPrefixSchema } from "@repo/wire";
import { GOAL_ASK, GOAL_EVENT, goalAskOf } from "@repo/wire/ui-messages";
import {
  Cause,
  Clock,
  Context,
  Deferred,
  Duration,
  Effect,
  Fiber,
  Layer,
  MutableRef,
  Option,
  Queue,
  Redacted,
  Ref,
  Result,
  Schema,
  type Scope,
  Semaphore,
  Stream,
} from "effect";
import type * as HttpClient from "effect/http/HttpClient";
import { CheckoutSnapshots } from "../checkout-snapshot.js";
import { type GoalAsked, goalClearedBy, goalLineMove, goalSetIn } from "../claude-goals.js";
import type { EventSink } from "../events.js";
import {
  installedSkillsPath,
  type LaunchContext,
  type LaunchEnd,
  type QuietEnd,
  runsOnHost,
  toolEnvOf,
} from "../launch.js";
import { crashed, ended, failed, resolveContentBlocks } from "../launch-loop.js";
import { openMcpRelay } from "../mcp-relay.js";
import { MCP_STARTUP, type McpServer, mcpServersOf } from "../mcp-servers.js";
import {
  type Annotated,
  type ClaudeCodeMemoryWatch,
  claudeCodeMemoryWatch,
} from "../out-of-memory.js";
import {
  APPROVAL_BY,
  type CheckoutSnapshot,
  CLAUDE_CODE_SKILL_OVERRIDES,
  CLAUDE_CODE_TOOL,
  CLAUDE_CODE_TOOLS,
  CLAUDE_CODE_UNASKED_TOOLS,
  type ClaudeCodeConfig,
  CONNECTION_LOST_DETAIL,
  checkoutOf,
  connectionLostFailure,
  EFFORT,
  type Effort,
  GATEWAY_ENV,
  type INPUT_LINE,
  INSTALLED_SKILLS,
  mcpServerRule,
  mcpToolPrefix,
  PERMISSION_MODE,
  type PermissionMode,
  type ResolvedContentBlock,
  RUNNER_BACKGROUND_WAIT,
  RUNNER_CONTROL,
  RUNNER_END,
  RUNNER_ENV,
  RUNNER_EVENT,
  RUNNER_FAILURE,
  RUNNER_UNANSWERED,
  RUNNER_WARM,
  type RunnerMessage,
  type RunnerWaiting,
  type TurnFilesSummary,
} from "../protocol.js";
import {
  awaitProvider,
  claudeCodeConnectionLost,
  type ProbeTarget,
  type ProviderProbe,
  probeTargetOf,
  providerTargetOf,
} from "../reconnect.js";
import { type LaunchTrace, RUNNER_SPAN } from "../trace.js";
import {
  keepSessionFilesAtExit,
  subagentsReadOnceListed,
  transcriptStore,
  turnFilesKept,
} from "../transcripts.js";
import {
  type Approvals,
  canUseToolOf,
  denyForMessage,
  denyWaiting,
  openApprovals,
  takeApproval,
} from "./approvals.js";
import { claudeCodeCanonicalizer } from "./canonical-calls.js";
import {
  HARNESS_OPENING,
  type HarnessAdapter,
  type HarnessLaunch,
  type HarnessOpening,
  type HarnessSession,
  HarnessUnlaunched,
} from "./harness-adapter.js";
import { type LineOf, takeInputLine } from "./input-queue.js";

const CLAUDE_CODE_MCP_STARTUP_WAIT = "CLAUDE_CODE_MCP_STARTUP_WAIT_MS";

const CLAUDE_CODE_SUBPROCESS_ENV_SCRUB = "CLAUDE_CODE_SUBPROCESS_ENV_SCRUB";

const PROMPT_CACHE_TTL = {
  MAIN: "CLAUDE_CODE_PROMPT_CACHE_TTL",
  ALL: "ENABLE_PROMPT_CACHING_1H",
  FORCE_SHORT: "FORCE_PROMPT_CACHING_5M",
} as const;

const THINKING_DISPLAY_FLAG = "thinking-display";

const THINKING_DISPLAY = {
  SUMMARIZED: "summarized",
} as const;

const ANTHROPIC_API_HOST = "api.anthropic.com";

const CLAUDE_EFFORTS: ReadonlySet<string> = new Set(Object.values(EFFORT));

function isClaudeEffort(effort: string): effort is Effort {
  return CLAUDE_EFFORTS.has(effort);
}

type InFlight = Omit<RunnerWaiting, "type">;

export type ClaudeCodeSession = AsyncIterable<SDKMessage> &
  Pick<Query, "interrupt" | "setModel" | "applyFlagSettings" | "close">;

export interface StartedClaudeCode {
  readonly query: (prompt: AsyncIterable<SDKUserMessage>) => ClaudeCodeSession;
}

export interface ClaudeCodeService {
  readonly startup: (options: Options) => Promise<StartedClaudeCode>;
  readonly sessionChain: (
    sessionId: string,
    cwd: string,
    store: SessionStore | undefined,
  ) => Promise<readonly string[]>;
}

export class ClaudeCode extends Context.Service<ClaudeCode, ClaudeCodeService>()(
  "@repo/agent-runner/ClaudeCode",
) {}

export const claudeCodeLive: Layer.Layer<ClaudeCode> = Layer.succeed(ClaudeCode, {
  startup: (options) => startup({ options }),
  sessionChain: async (sessionId, cwd, store) =>
    (
      await getSessionMessages(sessionId, {
        dir: cwd,
        includeSystemMessages: true,
        ...(store === undefined ? undefined : { sessionStore: store }),
      })
    ).map((message) => message.uuid),
});

type AdaptedConfig = Omit<ClaudeCodeConfig, "resume" | "rewindBefore" | "fork">;

interface ResumePoint {
  readonly resume?: string;
  readonly at?: string;
}

const CHAIN_READ = Duration.seconds(60);

const CHAIN_UNREAD = "the session to cut could not be read from the service";

const resumePointOf = Effect.fn("agent-runner/resumePointOf")(function* (
  claudeCode: ClaudeCodeService,
  cwd: string,
  opening: HarnessOpening,
  store: SessionStore | undefined,
) {
  if (opening.kind === HARNESS_OPENING.FRESH) return {} satisfies ResumePoint;
  const { session: resume, rewindBefore } = opening;

  if (rewindBefore === undefined) return { resume } satisfies ResumePoint;

  const read = Effect.tryPromise(() => claudeCode.sessionChain(resume, cwd, store)).pipe(
    Effect.timeout(CHAIN_READ),
  );

  const unread: readonly string[] = [];

  const chain =
    store === undefined
      ? yield* read.pipe(
          Effect.catch(() =>
            Effect.as(
              Effect.logWarning("agent-runner: the session to rewind could not be read"),
              unread,
            ),
          ),
        )
      : yield* read.pipe(Effect.mapError(() => CHAIN_UNREAD));

  const cut = chain.indexOf(rewindBefore);

  if (cut === 0) return {} satisfies ResumePoint;
  const at = cut > 0 ? chain[cut - 1] : undefined;

  return at === undefined ? ({ resume } satisfies ResumePoint) : { resume, at };
});

type Permissions = Pick<
  Options,
  "permissionMode" | "allowDangerouslySkipPermissions" | "allowedTools" | "canUseTool"
>;

const readPrefix = Schema.decodeUnknownOption(CommandPrefixSchema);

function allowedCommandRules(allowedCommands: readonly (readonly string[])[]): string[] {
  return allowedCommands.flatMap((prefix) =>
    Option.isSome(readPrefix(prefix)) ? [`${CLAUDE_CODE_TOOL.BASH}(${prefix.join(" ")} *)`] : [],
  );
}

function requiredServerRules(servers: readonly McpServer[]): string[] {
  return servers.flatMap((server) =>
    server.startup === MCP_STARTUP.REQUIRED ? [mcpServerRule(server.name)] : [],
  );
}

function permissionsOf(
  mode: PermissionMode,
  servers: readonly McpServer[],
  approvals: Approvals,
  allowedCommands: readonly (readonly string[])[],
): Permissions {
  if (mode === PERMISSION_MODE.FULL_ACCESS) {
    return {
      permissionMode: "bypassPermissions",
      allowDangerouslySkipPermissions: true,
      allowedTools: [...CLAUDE_CODE_TOOLS.ADDED, ...requiredServerRules(servers)],
    };
  }

  return {
    permissionMode: mode === PERMISSION_MODE.AUTO ? "auto" : "default",
    allowedTools: [
      ...CLAUDE_CODE_TOOLS.ADDED,
      ...CLAUDE_CODE_UNASKED_TOOLS,
      ...requiredServerRules(servers),
      ...allowedCommandRules(allowedCommands),
    ],
    canUseTool: canUseToolOf(approvals),
  };
}

function backgroundServerHooks(
  mode: PermissionMode,
  servers: readonly McpServer[],
): HookCallbackMatcher[] {
  const names = servers.flatMap((server) =>
    server.startup === MCP_STARTUP.BACKGROUND ? [server.name] : [],
  );

  if (mode === PERMISSION_MODE.FULL_ACCESS || names.length === 0) return [];

  const allow: HookCallback = async () => ({
    hookSpecificOutput: { hookEventName: "PreToolUse", permissionDecision: "allow" },
  });

  return [{ matcher: `^${mcpToolPrefix(`(${names.join("|")})`)}`, hooks: [allow] }];
}

const claudeCodeServers = Effect.fn("agent-runner/claudeCodeServers")(function* (
  servers: readonly McpServer[],
  bearer: Redacted.Redacted,
  onHost: boolean,
) {
  const rendered: Record<string, McpServerConfig> = {};

  for (const server of servers) {
    rendered[server.name] = onHost
      ? yield* openMcpRelay(server.name, server.url, bearer)
      : {
          type: "http",
          url: server.url,
          headers: { authorization: `Bearer ${Redacted.value(bearer)}`, connection: "close" },
          timeout: server.toolTimeoutSeconds * 1000,
        };
  }

  return rendered;
});

function queryOptions(
  config: AdaptedConfig,
  opening: HarnessOpening,
  env: LaunchContext<unknown>["env"],
  listed: readonly McpServer[],
  servers: Readonly<Record<string, McpServerConfig>>,
  onStop: HookCallback,
  memoryWatch: ClaudeCodeMemoryWatch,
  from: ResumePoint,
  store: SessionStore | undefined,
  approvals: Approvals,
): Options {
  const mode = config.permissionMode ?? PERMISSION_MODE.FULL_ACCESS;
  const background = backgroundServerHooks(mode, listed);

  const options: Options = {
    cwd: config.cwd,
    pathToClaudeCodeExecutable: config.executable,
    model: config.model,
    systemPrompt: { type: "preset", preset: "claude_code", append: config.append, snapshot: false },
    settingSources: ["project"],
    ...permissionsOf(mode, listed, approvals, config.allowedCommands ?? []),
    includePartialMessages: true,
    disallowedTools: [
      ...CLAUDE_CODE_TOOLS.DENIED,
      ...(config.manager === true ? CLAUDE_CODE_TOOLS.MANAGER_DENIED : []),
    ],
    env: {
      ...env,
      ...toolEnvOf(env),
      [RUNNER_ENV.BEARER]: undefined,
      [CLAUDE_CODE_MCP_STARTUP_WAIT]: "0",
      [CLAUDE_CODE_SUBPROCESS_ENV_SCRUB]: undefined,
      [PROMPT_CACHE_TTL.MAIN]: config.promptCacheHour === true ? "1h" : undefined,
      [PROMPT_CACHE_TTL.ALL]: undefined,
      ...(config.promptCacheHour === true
        ? { [PROMPT_CACHE_TTL.FORCE_SHORT]: undefined }
        : undefined),
    },
    mcpServers: { ...servers },
    sandbox: { enabled: false },
    hooks: {
      Stop: [{ hooks: [onStop] }],
      ...memoryWatch.hooks,
      PreToolUse: [...memoryWatch.hooks.PreToolUse, ...background],
    },
  };

  if (config.effort !== undefined) options.effort = config.effort;

  options.extraArgs = { [THINKING_DISPLAY_FLAG]: THINKING_DISPLAY.SUMMARIZED };

  options.settings = {
    autoMemoryEnabled: false,
    skillOverrides: {
      ...CLAUDE_CODE_SKILL_OVERRIDES.ALL,
      ...(config.manager === true ? CLAUDE_CODE_SKILL_OVERRIDES.MANAGER : undefined),
    },
    ...(config.fast === true ? { fastMode: true } : undefined),
    ...(config.autoCompactWindow === undefined
      ? undefined
      : { autoCompactWindow: config.autoCompactWindow }),
  };

  if (from.resume !== undefined) options.resume = from.resume;

  if (from.at !== undefined) options.resumeSessionAt = from.at;

  if (opening.kind === HARNESS_OPENING.FORK) options.forkSession = true;

  if (store !== undefined) options.sessionStore = store;
  const manifest = installedSkillsPath(config.installedSkills, INSTALLED_SKILLS.MANIFEST);

  if (manifest !== undefined && config.installedSkills !== undefined) {
    options.plugins = [{ type: "local", path: config.installedSkills, skipMcpDiscovery: true }];
  }

  return options;
}

function userMessage(uuid: UUID, content: MessageContent, turnRunning: boolean): SDKUserMessage {
  const message: SDKUserMessage = {
    type: "user",
    message: { role: "user", content: [...content] },
    parent_tool_use_id: null,
    origin: { kind: "human" },
    uuid,
    session_id: "",
  };

  if (turnRunning) message.priority = "next";

  return message;
}

interface Launch {
  readonly session: ClaudeCodeSession;
  readonly annotate: (message: SDKMessage) => Annotated<SDKMessage>;
  readonly filesKept: Effect.Effect<void, never, Scope.Scope>;
  readonly prompts: Queue.Queue<SDKUserMessage, Cause.Done>;
  readonly sink: Pick<EventSink, "emit">;
  readonly approvals: Approvals;
  readonly trace: LaunchTrace;
  readonly inFlight: MutableRef.MutableRef<InFlight | undefined>;
  readonly goal: MutableRef.MutableRef<string | undefined>;
  readonly goalAsked: MutableRef.MutableRef<GoalAsked | undefined>;
  readonly turnRunning: Ref.Ref<boolean>;
  readonly unanswered: Ref.Ref<ReadonlySet<string>>;
  readonly heard: Ref.Ref<number>;
  readonly readAt: Ref.Ref<number>;
  readonly stopping: Ref.Ref<boolean>;
  readonly waits: Ref.Ref<number>;
  readonly warmable: boolean;
  readonly warmFor: Duration.Duration;
  readonly warm: Ref.Ref<boolean>;
  readonly admission: Semaphore.Semaphore;
  readonly ended: Deferred.Deferred<LaunchEnd>;
  readonly firstSequence: number;
  readonly snapshot: (lineId: string) => Effect.Effect<CheckoutSnapshot | undefined>;
  readonly opening: Ref.Ref<string | undefined>;
  readonly filesSince: (from: string) => Effect.Effect<TurnFilesSummary | undefined>;
  readonly providerHost: string;
  readonly probeTarget: ProbeTarget;
  readonly reconnecting: Ref.Ref<Reconnecting | undefined>;
  readonly carriedOnAt: Ref.Ref<number | undefined>;
}

interface Reconnecting {
  readonly probe: Fiber.Fiber<void>;
  readonly held: { readonly uuid: UUID; readonly prompt: UUID; readonly content: MessageContent }[];
}

type MessageContent = readonly ResolvedContentBlock[];

function control<Answer>(step: string, call: () => Promise<Answer>) {
  return Effect.tryPromise(call).pipe(
    Effect.timeoutOption(Duration.millis(RUNNER_CONTROL.ANSWER_MS)),
    Effect.flatMap((answer) =>
      Option.isSome(answer)
        ? Effect.succeed(true)
        : Effect.as(Effect.logWarning(`agent-runner: ${step} went unanswered`), false),
    ),
    Effect.catch(() => Effect.as(Effect.logWarning(`agent-runner: ${step} failed`), true)),
  );
}

function commandTextOf(content: MessageContent): string {
  return content.flatMap((block) => (block.type === "text" ? [block.text] : [])).at(-1) ?? "";
}

const GOAL_UNINTERRUPTED = "the CLI never answered the interrupt a goal line needs";

function movesGoal(content: MessageContent): boolean {
  const ask = goalAskOf(commandTextOf(content));

  return ask !== undefined && ask.kind !== GOAL_ASK.NONE;
}

const handToCli = Effect.fn("agent-runner/handToCli")(function* (
  launch: Launch,
  uuid: UUID,
  prompt: UUID,
  content: MessageContent,
) {
  const running = yield* Ref.getAndSet(launch.turnRunning, true);
  yield* Ref.set(launch.warm, false);
  const snapshot = running ? undefined : yield* launch.snapshot(uuid);

  if (!running && (yield* Ref.get(launch.opening)) === undefined) {
    yield* Ref.set(launch.opening, snapshot?.commit);
  }

  yield* Ref.update(launch.unanswered, (sent) => new Set(sent).add(prompt));
  yield* launch.sink.emit({
    type: RUNNER_EVENT.ACCEPTED,
    uuid,
    ...(snapshot === undefined ? undefined : { snapshot }),
  });
  const move = goalLineMove(commandTextOf(content), MutableRef.get(launch.goal));

  if (move?.event === GOAL_EVENT.SET) MutableRef.set(launch.goalAsked, { prompt, move });

  if (move?.event === GOAL_EVENT.CLEARED) {
    MutableRef.set(launch.goal, undefined);
    MutableRef.set(launch.goalAsked, undefined);
    yield* launch.sink.emit(move);
  }

  if (!running) yield* launch.trace.prompted;
  yield* Queue.offer(launch.prompts, userMessage(prompt, content, running));
});

const takeMemberMessage = Effect.fn("agent-runner/takeMemberMessage")(function* (
  launch: Launch,
  line: LineOf<typeof INPUT_LINE.MESSAGE>,
) {
  const content = resolveContentBlocks(line.content);
  // SAFETY: a line's uuid is checked against the UUID pattern as the line is read.
  const uuid = (line.uuid as UUID | undefined) ?? randomUUID();
  const prompt = line.resent === true ? randomUUID() : uuid;

  yield* launch.admission.withPermit(
    Effect.gen(function* () {
      yield* launch.trace.taken;
      yield* denyForMessage(launch.approvals, content);
      const reconnecting = yield* Ref.get(launch.reconnecting);

      if (reconnecting !== undefined) {
        reconnecting.held.push({ uuid, prompt, content });

        return;
      }

      if (movesGoal(content) && (yield* Ref.get(launch.turnRunning))) {
        yield* Ref.update(launch.unanswered, (sent) => new Set(sent).add(prompt));

        if (!(yield* control("interrupt", () => launch.session.interrupt()))) {
          return yield* endCrashed(launch, GOAL_UNINTERRUPTED);
        }
      }

      yield* handToCli(launch, uuid, prompt, content);
    }),
  );

  return undefined;
});

const takeStop = Effect.fn("agent-runner/takeStop")(function* (launch: Launch) {
  const reconnecting = yield* Ref.get(launch.reconnecting);

  if (reconnecting !== undefined) {
    yield* Fiber.interrupt(reconnecting.probe);

    return RUNNER_END.STOPPED;
  }

  if (!(yield* Ref.get(launch.turnRunning))) return RUNNER_END.STOPPED;
  yield* Ref.set(launch.stopping, true);
  const answered = yield* control("interrupt", () => launch.session.interrupt());

  return answered ? undefined : RUNNER_END.STOPPED;
});

const takeRetire = Effect.fn("agent-runner/takeRetire")(function* (launch: Launch) {
  return yield* launch.admission.withPermit(
    Effect.gen(function* () {
      if (!(yield* stillWarm(launch))) return undefined;
      yield* Deferred.succeed(launch.ended, ended(RUNNER_END.IDLED));

      return RUNNER_END.IDLED;
    }),
  );
});

const takeModel = Effect.fn("agent-runner/takeModel")(function* (
  launch: Launch,
  { model, effort, fast }: LineOf<typeof INPUT_LINE.MODEL>,
) {
  if (model !== undefined) yield* control("setModel", () => launch.session.setModel(model));

  if (effort !== undefined && !isClaudeEffort(effort)) {
    yield* Effect.logWarning("agent-runner: skipped an effort Claude Code does not take");
  }

  const settings = {
    ...(effort !== undefined && isClaudeEffort(effort) ? { effortLevel: effort } : undefined),
    ...(fast === undefined ? undefined : { fastMode: fast }),
  };

  if (Object.keys(settings).length > 0) {
    yield* control("applyFlagSettings", () => launch.session.applyFlagSettings(settings));
  }
});

const takeLine = Effect.fn("agent-runner/takeLine")(function* (launch: Launch, text: string) {
  const end = yield* takeInputLine<QuietEnd, never, Scope.Scope>(text, {
    firstSequence: launch.firstSequence,
    message: (line) => takeMemberMessage(launch, line),
    stop: takeStop(launch),
    retire: takeRetire(launch),
    warm: rearmed(launch),
    approval: (line) => takeApproval(launch.approvals, line),
    model: (line) => takeModel(launch, line),
  });

  if (end !== undefined) yield* Deferred.succeed(launch.ended, ended(end));
});

const SDK_MESSAGE = {
  ASSISTANT: "assistant",
  STREAM_EVENT: "stream_event",
  USER: "user",
  RESULT: "result",
} as const satisfies Record<string, SDKMessage["type"]>;

const TURN_OUTPUT: ReadonlySet<SDKMessage["type"]> = new Set([
  SDK_MESSAGE.ASSISTANT,
  SDK_MESSAGE.STREAM_EVENT,
  SDK_MESSAGE.USER,
]);

type SdkResult = Extract<SDKMessage, { type: typeof SDK_MESSAGE.RESULT }>;

function promptsOf(result: SdkResult): readonly string[] | undefined {
  return (
    result.user_message_uuids ??
    (result.user_message_uuid === undefined ? undefined : [result.user_message_uuid])
  );
}

function stillUnanswered(sent: ReadonlySet<string>, result: SdkResult): ReadonlySet<string> {
  const left = new Set(sent);

  for (const uuid of promptsOf(result) ?? []) left.delete(uuid);

  return left;
}

const takeMessage = Effect.fn("agent-runner/takeMessage")(function* (
  launch: Launch,
  message: SDKMessage,
) {
  yield* Ref.set(launch.readAt, yield* Clock.currentTimeMillis);

  if (TURN_OUTPUT.has(message.type)) {
    yield* launch.admission.withPermit(
      Ref.set(launch.turnRunning, true).pipe(
        Effect.andThen(Ref.set(launch.warm, false)),
        Effect.andThen(Ref.update(launch.heard, (count) => count + 1)),
      ),
    );
  }

  if (message.type === SDK_MESSAGE.RESULT) {
    const asked = MutableRef.get(launch.goalAsked);
    const set = asked === undefined ? undefined : goalSetIn(message, asked);

    if (set !== undefined) MutableRef.set(launch.goalAsked, undefined);

    if (set === undefined && asked?.warned === true) {
      MutableRef.set(launch.goalAsked, { prompt: asked.prompt, move: asked.move });
    }

    if (set?.set !== undefined) {
      MutableRef.set(launch.goal, set.set.condition);
      yield* launch.sink.emit(set.set);
    }
  }

  const held = MutableRef.get(launch.goalAsked);
  const cleared = goalClearedBy(message, MutableRef.get(launch.goal) ?? held?.move.condition);

  if (cleared !== undefined) {
    MutableRef.set(launch.goal, undefined);

    if (held !== undefined) MutableRef.set(launch.goalAsked, { ...held, warned: true });
    yield* launch.sink.emit(cleared);
  }

  const annotated = launch.annotate(message);

  for (const killed of annotated.killed) yield* launch.sink.emit(killed);
  yield* launch.sink.emit(annotated.message);

  if (message.type !== SDK_MESSAGE.RESULT) return;
  yield* launch.filesKept;
  const inFlight = MutableRef.getAndSet(launch.inFlight, undefined);

  if (yield* Ref.get(launch.stopping)) {
    return yield* Deferred.succeed(launch.ended, ended(RUNNER_END.STOPPED));
  }

  const left = stillUnanswered(yield* Ref.get(launch.unanswered), message);
  yield* Ref.set(launch.unanswered, left);

  if (message.subtype === "success" && message.is_error && claudeCodeConnectionLost(message)) {
    return yield* connectionLost(launch);
  }

  if (left.size > 0) {
    if (promptsOf(message) === undefined) {
      yield* Effect.forkScoped(watchUnheard(launch, left, yield* Ref.get(launch.heard)));
    }

    return;
  }

  const waiting =
    inFlight !== undefined &&
    (inFlight.background_tasks.length > 0 || inFlight.session_crons.length > 0);

  if (inFlight === undefined)
    return yield* Deferred.succeed(launch.ended, ended(RUNNER_END.TURN_ENDED));

  if (!waiting) {
    return launch.warmable
      ? yield* warmed(launch)
      : yield* Deferred.succeed(launch.ended, ended(RUNNER_END.TURN_ENDED));
  }

  yield* Ref.set(launch.turnRunning, false);
  yield* launch.sink.emit({ type: RUNNER_EVENT.WAITING, ...inFlight });
  const wait = yield* Ref.updateAndGet(launch.waits, (count) => count + 1);
  yield* Effect.forkScoped(watchBackground(launch, wait, inFlight));
});

const watchBackground = Effect.fn("agent-runner/watchBackground")(function* (
  launch: Launch,
  wait: number,
  held: InFlight,
) {
  for (;;) {
    const left = yield* launch.admission.withPermit(
      Effect.gen(function* () {
        if ((yield* Ref.get(launch.waits)) !== wait || (yield* Ref.get(launch.turnRunning)))
          return 0;

        const quiet = (yield* Clock.currentTimeMillis) - (yield* Ref.get(launch.readAt));

        if (quiet < RUNNER_BACKGROUND_WAIT.QUIET_MS) return RUNNER_BACKGROUND_WAIT.QUIET_MS - quiet;

        const kinds = [
          ...held.background_tasks.map((task) => task.type),
          ...held.session_crons.map(() => "cron"),
        ];

        yield* Effect.logInfo(
          `agent-runner: ended a turn whose background work went quiet: ${kinds.join(", ")}`,
        );
        yield* Deferred.succeed(launch.ended, ended(RUNNER_END.TURN_ENDED));

        return 0;
      }),
    );

    if (left === 0) return;
    yield* Effect.sleep(Duration.millis(left));
  }
});

const connectionLost = Effect.fn("agent-runner/connectionLost")(function* (launch: Launch) {
  const heard = yield* Ref.get(launch.heard);

  if ((yield* Ref.get(launch.carriedOnAt)) === heard) {
    yield* Effect.logWarning(
      "agent-runner: the connection was lost again before the model answered",
    );

    return yield* endCrashed(
      launch,
      connectionLostFailure(launch.providerHost, CONNECTION_LOST_DETAIL.LOST_AGAIN),
    );
  }

  yield* Effect.logWarning(`agent-runner: lost the connection to ${launch.providerHost}`);
  yield* launch.admission.withPermit(
    Effect.gen(function* () {
      yield* launch.sink.emit({ type: RUNNER_EVENT.CONNECTION_LOST, host: launch.providerHost });
      const held: Reconnecting["held"] = [];

      const probe = yield* Effect.forkScoped(
        Effect.flatMap(awaitProvider(launch.probeTarget), (answered) =>
          connectionProbed(launch, answered),
        ),
      );

      yield* Ref.set(launch.reconnecting, { probe, held });
    }),
  );
});

const connectionProbed = Effect.fn("agent-runner/connectionProbed")(function* (
  launch: Launch,
  answered: boolean,
) {
  yield* launch.admission.withPermit(
    Effect.gen(function* () {
      const reconnecting = yield* Ref.getAndSet(launch.reconnecting, undefined);

      if (reconnecting === undefined || (yield* Deferred.isDone(launch.ended))) return;

      if (!answered) {
        yield* Effect.logWarning(
          `agent-runner: ${launch.providerHost} did not answer within the wait`,
        );

        return yield* endCrashed(
          launch,
          connectionLostFailure(launch.providerHost, CONNECTION_LOST_DETAIL.GAVE_UP),
        );
      }

      yield* Ref.set(launch.carriedOnAt, yield* Ref.get(launch.heard));

      for (const { uuid, prompt, content } of reconnecting.held) {
        yield* handToCli(launch, uuid, prompt, content);
      }

      yield* launch.sink.emit({
        type: RUNNER_EVENT.CONNECTION_RESTORED,
        host: launch.providerHost,
        carryOn: reconnecting.held.length === 0,
      });
    }),
  );
});

const stillWarm = Effect.fn("agent-runner/stillWarm")(function* (launch: Launch) {
  return (
    (yield* Ref.get(launch.warm)) &&
    !(yield* Ref.get(launch.turnRunning)) &&
    (yield* Ref.get(launch.unanswered)).size === 0 &&
    !(yield* Ref.get(launch.stopping)) &&
    !(yield* Deferred.isDone(launch.ended))
  );
});

const turnFilesOf = Effect.fn("agent-runner/turnFilesOf")(function* (launch: Launch) {
  const from = yield* Ref.getAndSet(launch.opening, undefined);

  return from === undefined ? undefined : yield* launch.filesSince(from);
});

const warmed = Effect.fn("agent-runner/warmed")(function* (launch: Launch) {
  const wait = yield* launch.admission.withPermit(
    Effect.gen(function* () {
      if ((yield* Ref.get(launch.unanswered)).size > 0) return undefined;
      yield* Ref.set(launch.turnRunning, false);
      yield* Ref.set(launch.warm, true);
      const from = yield* Ref.get(launch.opening);
      const files = from === undefined ? undefined : yield* launch.filesSince(from);
      yield* launch.sink.emit({
        type: RUNNER_EVENT.IDLE,
        ...(files === undefined ? undefined : { files }),
      });
      yield* Ref.set(launch.opening, undefined);

      return yield* Ref.updateAndGet(launch.waits, (count) => count + 1);
    }),
  );

  if (wait === undefined) return;
  yield* Effect.forkScoped(watchWarm(launch, wait));
});

const warmAtStart = Effect.fn("agent-runner/warmAtStart")(function* (launch: Launch) {
  if (!launch.warmable) return;

  const wait = yield* launch.admission.withPermit(
    Effect.andThen(
      Ref.set(launch.warm, true),
      Ref.updateAndGet(launch.waits, (count) => count + 1),
    ),
  );

  yield* Effect.forkScoped(watchWarm(launch, wait));
});

const rearmed = Effect.fn("agent-runner/rearmed")(function* (launch: Launch) {
  const wait = yield* launch.admission.withPermit(
    Effect.gen(function* () {
      if (!(yield* stillWarm(launch))) return undefined;

      return yield* Ref.updateAndGet(launch.waits, (count) => count + 1);
    }),
  );

  if (wait === undefined) return;
  yield* Effect.forkScoped(watchWarm(launch, wait));
});

const watchWarm = Effect.fn("agent-runner/watchWarm")(function* (launch: Launch, wait: number) {
  yield* Effect.sleep(launch.warmFor);
  yield* launch.admission.withPermit(
    Effect.gen(function* () {
      if ((yield* Ref.get(launch.waits)) !== wait || !(yield* stillWarm(launch))) return;
      yield* Deferred.succeed(launch.ended, ended(RUNNER_END.IDLED));
    }),
  );
});

const UNHEARD_FAILURE = "the CLI never took up a message a result left";

function endCrashed(launch: Launch, detail: string) {
  return Deferred.succeed(launch.ended, crashed(detail));
}

const watchUnheard = Effect.fn("agent-runner/watchUnheard")(function* (
  launch: Launch,
  held: ReadonlySet<string>,
  heardAt: number,
) {
  yield* Effect.sleep(Duration.millis(RUNNER_UNANSWERED.SILENCE_MS));
  yield* launch.admission.withPermit(
    Effect.gen(function* () {
      if ((yield* Ref.get(launch.heard)) !== heardAt) return;
      const unanswered = yield* Ref.get(launch.unanswered);

      if (![...held].some((uuid) => unanswered.has(uuid))) return;
      yield* Effect.logWarning(`agent-runner: ${UNHEARD_FAILURE}`);
      yield* endCrashed(launch, UNHEARD_FAILURE);
    }),
  );
});

const launchClaudeCode = Effect.fn("agent-runner/launchClaudeCode")(function* (
  context: HarnessLaunch<AdaptedConfig>,
) {
  const claudeCode = yield* ClaudeCode;
  const snapshots = yield* CheckoutSnapshots;
  const { config, lines, opening, bearer, trace } = context;
  const events = yield* Queue.unbounded<RunnerMessage, Cause.Done>();

  const canonicalized = claudeCodeCanonicalizer();

  const sink: Pick<EventSink, "emit"> = {
    emit: (message) => Effect.asVoid(Queue.offer(events, canonicalized(message))),
  };

  const inFlight = MutableRef.make<InFlight | undefined>(undefined);

  const onStop: HookCallback = async (hook) => {
    if (hook.hook_event_name === "Stop") {
      MutableRef.set(inFlight, {
        background_tasks: hook.background_tasks ?? [],
        session_crons: hook.session_crons ?? [],
      });
    }

    return { continue: true };
  };

  const listed = mcpServersOf(config);

  const servers = yield* trace.step(
    RUNNER_SPAN.MCP_RELAY,
    claudeCodeServers(listed, bearer, runsOnHost(context.env)),
  );

  const prompts = yield* Queue.unbounded<SDKUserMessage, Cause.Done>();

  const fromLatestCompaction =
    opening.kind === HARNESS_OPENING.FRESH ||
    (opening.kind === HARNESS_OPENING.RESUME && opening.rewindBefore === undefined);

  const store =
    config.transcriptsUrl === undefined
      ? undefined
      : subagentsReadOnceListed(
          transcriptStore(config.transcriptsUrl, bearer, trace.headers, {
            inCloud: !runsOnHost(context.env),
            fromLatestCompaction,
          }),
        );

  const resumed = yield* resumePointOf(claudeCode, config.cwd, opening, store).pipe(Effect.result);

  if (Result.isFailure(resumed)) {
    yield* Effect.logWarning(`agent-runner: ${resumed.failure}`);

    return yield* new HarnessUnlaunched({
      failure: RUNNER_FAILURE.CRASHED,
      detail: resumed.failure,
    });
  }

  const from = resumed.success;
  const approvals = yield* openApprovals(sink);
  const memoryWatch = claudeCodeMemoryWatch();

  const options = queryOptions(
    config,
    opening,
    context.env,
    listed,
    servers,
    onStop,
    memoryWatch,
    from,
    store,
    approvals,
  );

  const started = yield* trace
    .step(
      RUNNER_SPAN.CLI,
      Effect.tryPromise({
        try: () => claudeCode.startup(options),
        catch: (cause) => (cause instanceof Error ? cause.message : String(cause)),
      }),
    )
    .pipe(Effect.result);

  if (Result.isFailure(started)) {
    yield* Effect.logWarning(`agent-runner: the CLI could not start: ${started.failure}`);

    return yield* new HarnessUnlaunched({
      failure: RUNNER_FAILURE.CRASHED,
      detail: started.failure,
    });
  }

  if (store !== undefined) yield* keepSessionFilesAtExit(store);

  const session = started.success.query(Stream.toAsyncIterable(Stream.fromQueue(prompts)));

  const provider = providerTargetOf(
    context.env[GATEWAY_ENV.ANTHROPIC_BASE_URL] ?? ANTHROPIC_API_HOST,
  );

  const launch: Launch = {
    session,
    annotate: memoryWatch.annotate,
    filesKept: store === undefined ? Effect.void : turnFilesKept(store),
    prompts,
    sink,
    approvals,
    trace,
    inFlight,
    goal: MutableRef.make<string | undefined>(undefined),
    goalAsked: MutableRef.make<GoalAsked | undefined>(undefined),
    turnRunning: yield* Ref.make(false),
    unanswered: yield* Ref.make<ReadonlySet<string>>(new Set()),
    heard: yield* Ref.make(0),
    readAt: yield* Ref.make(yield* Clock.currentTimeMillis),
    stopping: yield* Ref.make(false),
    waits: yield* Ref.make(0),
    warmable: config.warm === true,
    warmFor: Duration.millis(config.warmForMs ?? RUNNER_WARM.IDLE_CAP_MS),
    warm: yield* Ref.make(false),
    admission: yield* Semaphore.make(1),
    ended: yield* Deferred.make<LaunchEnd>(),
    firstSequence: config.firstSequence,
    snapshot: (lineId) =>
      config.agentId === undefined
        ? Effect.succeed(undefined)
        : snapshots.take(checkoutOf(config), config.agentId, lineId),
    opening: yield* Ref.make<string | undefined>(undefined),
    filesSince: (from) => snapshots.summarize(checkoutOf(config), from),
    providerHost: provider.host,
    probeTarget: probeTargetOf(context.env, provider),
    reconnecting: yield* Ref.make<Reconnecting | undefined>(undefined),
    carriedOnAt: yield* Ref.make<number | undefined>(undefined),
  };

  yield* warmAtStart(launch);

  const inputLoop = Effect.gen(function* () {
    for (;;) yield* takeLine(launch, yield* Queue.take(lines));
  }).pipe(
    Effect.catchIf(Cause.isDone, () => Queue.end(prompts)),
    Effect.asVoid,
  );

  const outputLoop = Stream.fromAsyncIterable(session, (cause) => cause).pipe(
    Stream.runForEach((message) => takeMessage(launch, message)),
    Effect.matchEffect({
      onSuccess: () => Deferred.succeed(launch.ended, ended(RUNNER_END.INPUT_CLOSED)),
      onFailure: (cause) =>
        endCrashed(launch, cause instanceof Error ? cause.message : String(cause)),
    }),
  );

  const reading = yield* Effect.forkScoped(inputLoop);
  const posting = yield* Effect.forkScoped(outputLoop);

  const closing = yield* Effect.gen(function* () {
    const end = yield* Deferred.await(launch.ended);
    yield* Fiber.interrupt(reading);
    yield* denyWaiting(approvals, APPROVAL_BY.ENDED);
    session.close();
    yield* Fiber.interrupt(posting);
    const files = yield* turnFilesOf(launch);
    yield* Queue.end(events);

    return files === undefined ? end : { ...end, files };
  }).pipe(Effect.forkScoped);

  return {
    events: Stream.fromQueue(events),
    stop: (why) => Effect.asVoid(Deferred.succeed(launch.ended, failed(why))),
    outcome: Fiber.join(closing),
  } satisfies HarnessSession;
});

export const claudeCodeAdapter: HarnessAdapter<
  AdaptedConfig,
  ClaudeCode | CheckoutSnapshots | HttpClient.HttpClient | ProviderProbe
> = {
  launch: launchClaudeCode,
};
