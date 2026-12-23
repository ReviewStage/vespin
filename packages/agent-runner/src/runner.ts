import { randomUUID, type UUID } from "node:crypto";
import { tmpdir } from "node:os";
import type {
  HookCallback,
  HookCallbackMatcher,
  McpServerConfig,
  Options,
  SDKMessage,
  SDKUserMessage,
  SessionStore,
} from "@anthropic-ai/claude-agent-sdk";
import { CommandPrefixSchema } from "@repo/wire";
import { GOAL_ASK, GOAL_EVENT, goalAskOf } from "@repo/wire/ui-messages";
import {
  Cause,
  Clock,
  Deferred,
  Duration,
  Effect,
  Fiber,
  MutableRef,
  Option,
  Queue,
  Redacted,
  Ref,
  Result,
  Schema,
  Semaphore,
  Stream,
} from "effect";
import {
  type Approvals,
  canUseToolOf,
  denyForMessage,
  denyWaiting,
  openApprovals,
  settleAsk,
} from "./approvals.js";
import { checkoutRefresher } from "./checkout-refresh.js";
import { CheckoutSnapshots } from "./checkout-snapshot.js";
import { ClaudeCode, type ClaudeCodeService, type ClaudeCodeSession } from "./claude-code.js";
import { type GoalAsked, goalClearedBy, goalLineMove, goalSetIn } from "./claude-goals.js";
import { runCodex } from "./codex.js";
import { runCursor } from "./cursor.js";
import { type EventSink, openEventSink } from "./events.js";
import { runGemini } from "./gemini.js";
import {
  harnessEnvOf,
  installedSkillsPath,
  type LaunchContext,
  type LaunchOutcome,
  RunnerFailed,
  RunnerUnconfigured,
  runsOnHost,
  toolEnvOf,
  withUserGateway,
} from "./launch.js";
import { resolveContentBlocks } from "./launch-loop.js";
import { readLines } from "./lines.js";
import { openMcpRelay } from "./mcp-relay.js";
import { MCP_STARTUP, type McpServer, mcpServersOf } from "./mcp-servers.js";
import {
  type Annotated,
  type ClaudeCodeMemoryWatch,
  claudeCodeMemoryWatch,
} from "./out-of-memory.js";
import {
  APPROVAL_BY,
  type CheckoutSnapshot,
  CLAUDE_CODE_TOOL,
  CLAUDE_CODE_TOOLS,
  CLAUDE_CODE_UNASKED_TOOLS,
  type ClaudeCodeConfig,
  CONNECTION_LOST_DETAIL,
  connectionLostFailure,
  EFFORT,
  type Effort,
  GATEWAY_CREDENTIALS,
  GATEWAY_ENV,
  INPUT_LINE,
  INSTALLED_SKILLS,
  InputLineSchema,
  mcpServerRule,
  mcpToolPrefix,
  PERMISSION_MODE,
  type PermissionMode,
  PROVIDER_CREDENTIALS,
  type ResolvedContentBlock,
  RUNNER_CONFIG,
  RUNNER_CONTROL,
  RUNNER_END,
  RUNNER_ENV,
  RUNNER_EVENT,
  RUNNER_HARNESS,
  RUNNER_UNANSWERED,
  RUNNER_WARM,
  type RunnerConfig,
  RunnerConfigSchema,
  type RunnerEnd,
  type RunnerEndEvent,
  type RunnerWaiting,
  SECRET_NAMES_SEPARATOR,
  type TurnFilesSummary,
} from "./protocol.js";
import {
  awaitProvider,
  claudeCodeConnectionLost,
  type ProbeTarget,
  probeTargetOf,
  providerTargetOf,
} from "./reconnect.js";
import { reclaimSandboxTemps } from "./sandbox-temp-reclaim.js";
import { scrubsAsNamedSecret } from "./secret-scrub.js";
import { type LaunchTrace, launchTrace, RUNNER_SPAN } from "./trace.js";
import { transcriptStore } from "./transcripts.js";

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

const HEADER_LINE = /\r?\n/;

const HEADER_COLON = ":";

const HEADER_SECRET_MIN_LENGTH = 16;

const CLAUDE_EFFORTS: ReadonlySet<string> = new Set(Object.values(EFFORT));

function isClaudeEffort(effort: string): effort is Effort {
  return CLAUDE_EFFORTS.has(effort);
}

type InFlight = Omit<RunnerWaiting, "type">;

export interface RunnerInput {
  readonly lines: Stream.Stream<string>;
  readonly env: Readonly<Record<string, string | undefined>>;
}

const decodeConfigOption = Schema.decodeUnknownOption(Schema.fromJsonString(RunnerConfigSchema));
const decodeLine = Schema.decodeUnknownOption(Schema.fromJsonString(InputLineSchema));

interface ResumePoint {
  readonly resume?: string;
  readonly at?: string;
}

const CHAIN_READ = Duration.seconds(60);

const CHAIN_UNREAD = "the session to cut could not be read from the service";

const resumePointOf = Effect.fn("agent-runner/resumePointOf")(function* (
  claudeCode: ClaudeCodeService,
  config: ClaudeCodeConfig,
  store: SessionStore | undefined,
) {
  const { resume, rewindBefore } = config;

  if (resume === undefined) return {} satisfies ResumePoint;

  if (rewindBefore === undefined) return { resume } satisfies ResumePoint;

  const read = Effect.tryPromise(() => claudeCode.sessionChain(resume, config.cwd, store)).pipe(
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
  config: ClaudeCodeConfig,
  env: RunnerInput["env"],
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
    disallowedTools: [...CLAUDE_CODE_TOOLS.DENIED],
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
    skillOverrides: { loop: "off", schedule: "off" },
    ...(config.fast === true ? { fastMode: true } : undefined),
  };

  if (from.resume !== undefined) options.resume = from.resume;

  if (from.at !== undefined) options.resumeSessionAt = from.at;

  if (config.fork === true) options.forkSession = true;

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
  readonly prompts: Queue.Queue<SDKUserMessage, Cause.Done>;
  readonly sink: EventSink;
  readonly approvals: Approvals;
  readonly trace: LaunchTrace;
  readonly inFlight: MutableRef.MutableRef<InFlight | undefined>;
  readonly goal: MutableRef.MutableRef<string | undefined>;
  readonly goalAsked: MutableRef.MutableRef<GoalAsked | undefined>;
  readonly turnRunning: Ref.Ref<boolean>;
  readonly unanswered: Ref.Ref<ReadonlySet<string>>;
  readonly heard: Ref.Ref<number>;
  readonly stopping: Ref.Ref<boolean>;
  readonly waits: Ref.Ref<number>;
  readonly warmable: boolean;
  readonly warmFor: Duration.Duration;
  readonly warm: Ref.Ref<boolean>;
  readonly admission: Semaphore.Semaphore;
  readonly ended: Deferred.Deferred<RunnerEnd>;
  readonly failure: Ref.Ref<string>;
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

const takeLine = Effect.fn("agent-runner/takeLine")(function* (launch: Launch, text: string) {
  const line = decodeLine(text);

  if (Option.isNone(line)) {
    return yield* Effect.logWarning("agent-runner: skipped a stdin line it could not read");
  }

  const value = line.value;

  switch (value.type) {
    case INPUT_LINE.MESSAGE: {
      const content = resolveContentBlocks(value.content);
      // SAFETY: a line's uuid is checked against the UUID pattern as the line is read.
      const uuid = (value.uuid as UUID | undefined) ?? randomUUID();
      const prompt = value.resent === true ? randomUUID() : uuid;

      return yield* launch.admission.withPermit(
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
              return yield* endFailed(launch, GOAL_UNINTERRUPTED);
            }
          }

          yield* handToCli(launch, uuid, prompt, content);
        }),
      );
    }

    case INPUT_LINE.STOP: {
      if (value.launch !== undefined && value.launch !== launch.firstSequence) {
        return yield* Effect.logWarning("agent-runner: skipped a stop for another launch");
      }

      const reconnecting = yield* Ref.get(launch.reconnecting);

      if (reconnecting !== undefined) {
        yield* Fiber.interrupt(reconnecting.probe);
        yield* Deferred.succeed(launch.ended, RUNNER_END.STOPPED);

        return;
      }

      if (!(yield* Ref.get(launch.turnRunning))) {
        yield* Deferred.succeed(launch.ended, RUNNER_END.STOPPED);

        return;
      }

      yield* Ref.set(launch.stopping, true);

      if (!(yield* control("interrupt", () => launch.session.interrupt()))) {
        yield* Deferred.succeed(launch.ended, RUNNER_END.STOPPED);
      }

      return;
    }

    case INPUT_LINE.RETIRE: {
      return yield* launch.admission.withPermit(
        Effect.gen(function* () {
          if (!(yield* stillWarm(launch))) {
            return yield* Effect.logWarning("agent-runner: skipped a retire for a launch at work");
          }

          yield* Deferred.succeed(launch.ended, RUNNER_END.IDLED);
        }),
      );
    }

    case INPUT_LINE.WARM:
      return yield* rearmed(launch);
    case INPUT_LINE.MODEL: {
      const { model, effort, fast } = value;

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

      return;
    }

    case INPUT_LINE.APPROVAL: {
      const { requestId, decision, message } = value;
      const by = APPROVAL_BY.MEMBER;

      if (!(yield* settleAsk(launch.approvals, requestId, decision, by, message))) {
        yield* Effect.logWarning("agent-runner: skipped an approval for no waiting call");
      }

      return;
    }
  }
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
  const inFlight = MutableRef.getAndSet(launch.inFlight, undefined);

  if (yield* Ref.get(launch.stopping)) {
    return yield* Deferred.succeed(launch.ended, RUNNER_END.STOPPED);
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

  if (inFlight === undefined) return yield* Deferred.succeed(launch.ended, RUNNER_END.TURN_ENDED);

  if (!waiting) {
    return launch.warmable
      ? yield* warmed(launch)
      : yield* Deferred.succeed(launch.ended, RUNNER_END.TURN_ENDED);
  }

  yield* Ref.set(launch.turnRunning, false);
  yield* launch.sink.emit({ type: RUNNER_EVENT.WAITING, ...inFlight });
});

const connectionLost = Effect.fn("agent-runner/connectionLost")(function* (launch: Launch) {
  const heard = yield* Ref.get(launch.heard);

  if ((yield* Ref.get(launch.carriedOnAt)) === heard) {
    yield* Effect.logWarning(
      "agent-runner: the connection was lost again before the model answered",
    );

    return yield* endFailed(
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

        return yield* endFailed(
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
      yield* Deferred.succeed(launch.ended, RUNNER_END.IDLED);
    }),
  );
});

const UNHEARD_FAILURE = "the CLI never took up a message a result left";

function endFailed(launch: Launch, failure: string) {
  return Effect.gen(function* () {
    if (yield* Deferred.isDone(launch.ended)) return;
    yield* Ref.set(launch.failure, failure);
    yield* Deferred.succeed(launch.ended, RUNNER_END.FAILED);
  });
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
      yield* endFailed(launch, UNHEARD_FAILURE);
    }),
  );
});

const runClaudeCode = Effect.fn("agent-runner/runClaudeCode")(function* (
  context: LaunchContext<ClaudeCodeConfig>,
) {
  const claudeCode = yield* ClaudeCode;
  const snapshots = yield* CheckoutSnapshots;
  const { config, lines, sink, bearer, trace } = context;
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

  const fromLatestCompaction = config.rewindBefore === undefined && config.fork !== true;

  const store =
    config.transcriptsUrl === undefined
      ? undefined
      : transcriptStore(config.transcriptsUrl, bearer, trace.headers, { fromLatestCompaction });

  const resumed = yield* resumePointOf(claudeCode, config, store).pipe(Effect.result);

  if (Result.isFailure(resumed)) {
    yield* Effect.logWarning(`agent-runner: ${resumed.failure}`);

    return { end: RUNNER_END.FAILED, failure: resumed.failure } satisfies LaunchOutcome;
  }

  const from = resumed.success;
  const approvals = yield* openApprovals(sink);
  const memoryWatch = claudeCodeMemoryWatch();

  const options = queryOptions(
    config,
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

    return { end: RUNNER_END.FAILED, failure: started.failure } satisfies LaunchOutcome;
  }

  const session = started.success.query(Stream.toAsyncIterable(Stream.fromQueue(prompts)));

  const provider = providerTargetOf(
    context.env[GATEWAY_ENV.ANTHROPIC_BASE_URL] ?? ANTHROPIC_API_HOST,
  );

  const launch: Launch = {
    session,
    annotate: memoryWatch.annotate,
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
    stopping: yield* Ref.make(false),
    waits: yield* Ref.make(0),
    warmable: config.warm === true,
    warmFor: Duration.millis(config.warmForMs ?? RUNNER_WARM.IDLE_CAP_MS),
    warm: yield* Ref.make(false),
    admission: yield* Semaphore.make(1),
    ended: yield* Deferred.make<RunnerEnd>(),
    failure: yield* Ref.make(""),
    firstSequence: config.firstSequence,
    snapshot: (lineId) =>
      config.agentId === undefined
        ? Effect.succeed(undefined)
        : snapshots.take(config.cwd, config.agentId, lineId),
    opening: yield* Ref.make<string | undefined>(undefined),
    filesSince: (from) => snapshots.summarize(config.cwd, from),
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
      onSuccess: () => Deferred.succeed(launch.ended, RUNNER_END.INPUT_CLOSED),
      onFailure: (cause) =>
        endFailed(launch, cause instanceof Error ? cause.message : String(cause)),
    }),
  );

  const reading = [
    yield* Effect.forkScoped(inputLoop),
    yield* context.cutOff.pipe(
      Effect.flatMap((why) => endFailed(launch, why)),
      Effect.forkScoped,
    ),
  ];

  const posting = yield* Effect.forkScoped(outputLoop);

  const end = yield* Deferred.await(launch.ended);
  yield* Fiber.interruptAll(reading);
  yield* denyWaiting(approvals, APPROVAL_BY.ENDED);
  session.close();
  yield* Fiber.interrupt(posting);
  const failure = yield* Ref.get(launch.failure);
  const files = yield* turnFilesOf(launch);

  return { end, failure, ...(files === undefined ? undefined : { files }) } satisfies LaunchOutcome;
});

function valuesOf(
  env: Readonly<Record<string, string | undefined>>,
  names: readonly string[],
): Redacted.Redacted[] {
  return names.flatMap((name) => {
    const value = env[name];

    return value === undefined || value === "" ? [] : [Redacted.make(value)];
  });
}

function namedSecretsOf(env: Readonly<Record<string, string | undefined>>): Redacted.Redacted[] {
  const names = env[RUNNER_ENV.SECRET_NAMES]?.split(SECRET_NAMES_SEPARATOR) ?? [];

  return valuesOf(env, names).filter((secret) => scrubsAsNamedSecret(Redacted.value(secret)));
}

const GIT_BEARER = "Authorization: Bearer ";

function gitProxySecretsOf(env: Readonly<Record<string, string | undefined>>): Redacted.Redacted[] {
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

function gatewaySecretsOf(env: Readonly<Record<string, string | undefined>>): Redacted.Redacted[] {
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

const configTaken = Effect.fnUntraced(function* (incoming: Queue.Dequeue<string, Cause.Done>) {
  const handedOn: string[] = [];

  for (;;) {
    const text = yield* Queue.take(incoming).pipe(
      Effect.mapError(() => new RunnerFailed({ detail: "the lines ended before the config line" })),
    );

    const config = decodeConfigOption(text);

    if (Option.isSome(config)) return { config: config.value, handedOn };

    if (Option.isNone(decodeLine(text))) {
      return yield* new RunnerFailed({ detail: "the config line is not a runner config" });
    }

    handedOn.push(text);
  }
});

export const runAgent = Effect.fn("agent-runner/runAgent")(function* (input: RunnerInput) {
  const bearerValue = input.env[RUNNER_ENV.BEARER];

  if (bearerValue === undefined || bearerValue === "") {
    return yield* new RunnerFailed({ detail: `${RUNNER_ENV.BEARER} is not set` });
  }

  const bearer = Redacted.make(bearerValue);

  const tokens = valuesOf(input.env, [
    ...PROVIDER_CREDENTIALS,
    RUNNER_ENV.GIT_CREDENTIAL_TOKEN,
    RUNNER_ENV.AGY_TOKEN,
    RUNNER_ENV.AGY_AUTH_STATE,
  ]);

  const secrets = [
    bearer,
    ...tokens,
    ...gitProxySecretsOf(input.env),
    ...namedSecretsOf(input.env),
  ];

  const incoming = yield* Queue.unbounded<string, Cause.Done>();
  const refused = yield* Deferred.make<string>();
  const pulled = input.env[RUNNER_ENV.LINES_URL];

  if (pulled === undefined || pulled === "") {
    yield* Stream.runIntoQueue(input.lines, incoming).pipe(Effect.forkScoped);
  } else {
    yield* readLines({ url: pulled, bearer }, incoming).pipe(
      Effect.catch((unread) =>
        Deferred.succeed(refused, `the service refused the launch's lines: ${unread.detail}`),
      ),
      Effect.forkScoped,
    );
  }

  const refusedBeforeConfig = Effect.flatMap(Deferred.await(refused), (detail) =>
    Effect.fail(new RunnerFailed({ detail })),
  );

  const { config, handedOn } = yield* configTaken(incoming).pipe(
    Effect.raceFirst(refusedBeforeConfig),
    Effect.timeoutOrElse({
      duration: Duration.millis(RUNNER_CONFIG.WAIT_MS),
      orElse: () =>
        Effect.fail(
          new RunnerUnconfigured({
            detail: `no config line came within ${Duration.format(Duration.millis(RUNNER_CONFIG.WAIT_MS))}`,
          }),
        ),
    }),
  );

  const lines = yield* Queue.unbounded<string, Cause.Done>();
  yield* Queue.offerAll(lines, handedOn);
  yield* Stream.runIntoQueue(Stream.fromQueue(incoming), lines).pipe(Effect.forkScoped);
  const trace = yield* launchTrace(config.trace, config.harness ?? RUNNER_HARNESS.CLAUDE_CODE);

  return yield* runLaunch({ config, lines, refused, bearer, secrets, trace, input }).pipe(
    trace.traced,
  );
});

interface ReadLaunch {
  readonly config: RunnerConfig;
  readonly lines: Queue.Queue<string, Cause.Done>;
  readonly refused: Deferred.Deferred<string>;
  readonly bearer: Redacted.Redacted;
  readonly secrets: readonly Redacted.Redacted[];
  readonly trace: LaunchTrace;
  readonly input: RunnerInput;
}

const runLaunch = Effect.fn("agent-runner/runLaunch")(function* (read: ReadLaunch) {
  const { config, lines, refused, bearer, trace, input } = read;

  const onClaudeCode =
    (config.harness ?? RUNNER_HARNESS.CLAUDE_CODE) === RUNNER_HARNESS.CLAUDE_CODE;

  const env = onClaudeCode ? withUserGateway(input.env) : input.env;

  const secrets = [...read.secrets, ...gatewaySecretsOf(env)];

  const posted = yield* openEventSink({
    url: config.eventsUrl,
    picturesUrl: config.picturesUrl,
    bearer,
    firstSequence: config.firstSequence,
    secrets,
  });

  const refreshCheckouts =
    config.manager === true && !runsOnHost(env)
      ? yield* checkoutRefresher(env, config.cwd)
      : Effect.void;

  const sink: EventSink = {
    ...posted,
    emit: (message) =>
      Effect.andThen(trace.observe(message), posted.emit(message)).pipe(
        Effect.tap(() =>
          "type" in message && message.type === RUNNER_EVENT.IDLE ? refreshCheckouts : Effect.void,
        ),
      ),
  };

  yield* refreshCheckouts;

  const cutOff = Effect.race(
    Effect.map(sink.undelivered, (undelivered) => undelivered.detail),
    Deferred.await(refused),
  );

  const context = {
    lines,
    env: harnessEnvOf(env, config.harness ?? RUNNER_HARNESS.CLAUDE_CODE),
    bearer,
    sink,
    cutOff,
    trace,
  };

  if (!runsOnHost(env)) {
    const now = yield* Clock.currentTimeMillis;
    const temp = env.TMPDIR !== undefined && env.TMPDIR !== "" ? env.TMPDIR : tmpdir();
    yield* Effect.sync(() =>
      reclaimSandboxTemps({ checkout: config.cwd, home: env.HOME, temp }, now),
    );
  }

  const outcome: LaunchOutcome =
    config.harness === RUNNER_HARNESS.CODEX
      ? yield* runCodex({ ...context, config })
      : config.harness === RUNNER_HARNESS.CURSOR
        ? yield* runCursor({ ...context, config })
        : config.harness === RUNNER_HARNESS.GEMINI
          ? yield* runGemini({ ...context, config })
          : yield* runClaudeCode({ ...context, config });

  const { end, failure, files } = outcome;

  const last: RunnerEndEvent = {
    type: RUNNER_EVENT.END,
    reason: end,
    ...(failure === "" ? undefined : { detail: failure }),
    ...(files === undefined ? undefined : { files }),
  };

  yield* sink.emit(last);
  yield* end === RUNNER_END.STOPPED ? sink.drainStopped : sink.drain;

  return end;
});
