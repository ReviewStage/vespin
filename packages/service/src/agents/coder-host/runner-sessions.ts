import { createHash, randomBytes, randomUUID } from "node:crypto";
import {
  type AgyToolListing,
  type ContentBlock,
  GATEWAY_ENV,
  IMAGE_MEDIA_TYPE,
  INPUT_LINE,
  type InputLine,
  type IntegrationServer,
  LAUNCH_PATH,
  type LaunchPath,
  RUNNER_ENV,
  RUNNER_GATEWAY,
  RUNNER_HARNESS,
  RUNNER_LINES,
  type RunnerConfig,
  type RunnerEnd,
  type RunnerTrace,
} from "@repo/agent-runner/protocol";
import type { DatabaseServices, StoreFailure } from "@repo/database/core/query";
import { settleRunnerLostTurns, turnRunningIn } from "@repo/database/models/abandoned-turns";
import {
  agentSandboxBeatsOf,
  agentSandboxHeld,
  agentSandboxHolds,
  WORK_BEATS,
} from "@repo/database/models/agent-sandbox-holds";
import { agentSandboxRelease, recordAgentSandboxUse } from "@repo/database/models/agent-sandboxes";
import {
  sessionSandboxOf,
  sessionSourceMissed,
} from "@repo/database/models/agent-session-sandboxes";
import {
  type Agent,
  hasRepository,
  lastSettledTurnsOfReached,
  latestTurnsOf,
  latestTurnsOfReached,
  RUNNING_TURN_STATUSES,
  readAgent,
  readAgentOfConversation,
  readAgentRouting,
  readNativeRunStanding,
  recordAgentNativeSession,
  recordAgentRunnerLaunch,
  recordAgentRunnerToken,
  restoreAgentRunnerToken,
  runnerLaunchOf,
} from "@repo/database/models/agent-store";
import { tombstoneUnwrittenUploads } from "@repo/database/models/attachment-blob-tombstones";
import { holdsSession, markSessionBroken } from "@repo/database/models/claude-session-entries";
import {
  clearNativeRewindHanded,
  readNativeRewind,
} from "@repo/database/models/conversation-rewind";
import { deviceAgentAwaitsUpdate } from "@repo/database/models/device-agent-store";
import { turnTookMemberLine } from "@repo/database/models/from-message";
import { holdsSessionClearedMark } from "@repo/database/models/message-reads";
import {
  claimRuntimeSession,
  recordedRuntimeSession,
} from "@repo/database/models/recorded-session";
import {
  ANY_LAUNCH,
  clearRunnerLines,
  firstWaitingRunnerLine,
  holdingAgentLines,
  IDLE_RUNNER_TOKEN,
  notedRunnerLine,
  queueRunnerLine,
  RUNNER_RETIRE_HOLD,
  requeueRunnerLine,
  retireIdleRunner,
  runnerLineWaitingSince,
  swapWaitingRunnerWords,
  waitingRunnerFiles,
  withdrawRunnerLine,
} from "@repo/database/models/runner-line-store";
import { hasOpenTurn, turnAwaitedByLine } from "@repo/database/models/turn-state";
import {
  readInstallScript,
  readRepositorySetup,
} from "@repo/database/models/workspace-sandbox-script-store";
import { readAccountNames } from "@repo/database/models/workspace-store";
import { type ConversationTarget, NOTE_STANDING, storeWriter } from "@repo/database/models/writer";
import {
  AGENT_SANDBOX_BEAT_KIND,
  type AgentSandboxBeatKind,
} from "@repo/database/schemas/agent-sandbox";
import type { RunnerLineFile, StoredRunnerLineFile } from "@repo/database/schemas/runner-line";
import { MESSAGE_SENDER } from "@repo/database/storage-vocabulary";
import {
  AGENT_PERMISSION_MODE,
  type AgentPermissionMode,
} from "@repo/features/agent-approval-wire";
import { BOOT_FAILURE, type BootFailure } from "@repo/features/agent-boot";
import {
  AGENT_ATTACHMENT_TYPE,
  AGENT_BOUNDS,
  AGENT_KIND,
  AGENT_MACHINE,
  type AgentMachineKind,
  MANAGER_ROLE,
} from "@repo/features/agent-wire";
import { GITHUB_ACCESS } from "@repo/features/github-repositories-wire";
import { HARNESS_SPEC } from "@repo/features/harness-spec";
import { resolvedManagerInstructions } from "@repo/features/manager-templates";
import { TURN_FAILURE } from "@repo/features/turn-run";
import { REPOSITORY_SCRIPT_KIND } from "@repo/features/workspace-sandbox-setup-wire";
import { causeKind, failureKind } from "@repo/runtime/effect";
import {
  ENDED_STATUSES,
  ImageNotReady,
  isRefusedForGood,
  isSandboxError,
  SANDBOX_CALL,
  Sandbox,
  type SandboxCall,
  type SandboxError,
  type SandboxFile,
  SandboxGone,
  type SandboxRegistry,
  SandboxUnavailable,
} from "@repo/sandbox";
import { SANDBOX_PROVIDER, TURN_STATUS, type WireValue } from "@repo/wire";
import type { UserContent } from "ai";
import { EffectDrizzleQueryError } from "drizzle-orm/effect-core";
import {
  Array as Arr,
  Clock,
  Context,
  Deferred,
  Duration,
  Effect,
  Exit,
  Option,
  Predicate,
  Redacted,
  Ref,
  Result,
  Schedule,
  Schema,
} from "effect";
import { SqlError } from "effect/sql/SqlError";
import type { HostedEnvironment } from "../../environment.js";
import {
  recordServerEvent,
  SERVER_EVENT,
  SERVER_HANDOFF_PATH,
} from "../../events/server-events.js";
import { AfterResponse, afterResponse } from "../../http/after-response.js";
import { logStoreFailure, logStoreFailureAmong } from "../../http/store-failure.js";
import { agentSpanAttributes, sentryRunnerTrace } from "../../observability/sentry.js";
import {
  BLOB_STORE_FAILURE,
  BlobStore,
  BlobStoreFailure,
  logBlobStoreFailure,
} from "../../storage/blob-store.js";
import {
  agentSandboxOf,
  recordedSandboxName,
  recordedSessionSandboxPaused,
} from "../agent-sandbox-open.js";
import {
  type FileWordsSwap,
  missedFileSwap,
  type StoredFileBody,
  storedFileOf,
  unreachedFileLine,
  writtenFileLine,
  writtenTextLine,
} from "../attached-files.js";
import {
  AgentMachine,
  type AgentMachineService,
  ATTACHMENT_FILE_MODE,
  type FoundPlace,
  LaunchRefused,
  type MachineLayout,
  type MachineLifecycle,
  type MachineName,
  type MachinePlace,
  type RecordedRunner,
  RUNNER_RECORD,
  type RunnerCredential,
  type RunnerHandle,
  type RunnerMark,
  type SandboxSetup,
} from "../machine/agent-machine.js";
import { deploymentLifecycle } from "../machine/agent-machines.js";
import { runsInSandbox, runsOnHostVm, takesWorkspaceSetup } from "../machine/in-sandbox.js";
import { LAUNCH_STEP, launchStepTimed } from "../machine/launch-steps.js";
import { isBlobStoreUnconfigured, withStagedFiles } from "../machine/stored-file-fetch.js";
import { REPOSITORY_REFUSAL } from "../repository-shell.js";
import {
  agentPlacedSandbox,
  onSessionSandbox,
  sessionPlacedSandbox,
} from "../sandbox-placement.js";
import { recordedSandboxStopped, touchAgentSandbox } from "../sandbox-use.js";
import type { AdmittedConversation } from "../sessions/admitted-conversation.js";
import {
  MACHINE_UP,
  PLAN_REFUSAL,
  RUNTIME_REFUSAL,
  SESSION_CANCEL_OUTCOME,
  SESSION_RESET_OUTCOME,
  SESSION_SEND_OUTCOME,
  type SessionMessage,
  type SessionTurn,
} from "../sessions/agent-sessions.js";
import { rerunKeptActions } from "../terminal/agent-sandbox.js";
import {
  agentEnvironmentOf,
  environmentStampsOf,
  type VariableStamp,
  workspaceEnvironmentOf,
} from "../workspace-environment.js";
import { launchUrl, runnerTokenDigest } from "../workspace-mcp/bearer.js";
import { type AgentImage, AgentImageMissing } from "./agent-image.js";
import { agentFailureSaid, agentLogIds, keptFailureWords, runningLogId } from "./agent-log.js";
import type { TurnPayer } from "./agent-runtime-choice.js";
import { CODER, CODER_REFUSAL } from "./bounds.js";
import {
  type AgentRepositoryRead,
  agentGitHubCredential,
  agentRepositoryRead,
  CheckoutRefused,
  type CheckoutServices,
  launchGitHubCredential,
  repositoryCredentialOf,
} from "./checkout.js";
import { contextWindowOf } from "./context.js";
import type { LaunchAdapter } from "./harness-adapter.js";
import { COMMAND_ROUTE, type CommandRoute, commandRouteOf } from "./harness-commands.js";
import { NATIVE_SESSION_PREFIX } from "./native-runtime.js";
import { nativeSkillFiles } from "./native-skills.js";
import { permissionModeOf } from "./permission-mode.js";
import { reconciledBeforeWrite } from "./reconcile.js";
import { restartReplayOf, switchReplayOf } from "./replay.js";
import { fileBlocksBytes, REPLAY_FIT, replayWindowTokens } from "./replay-summary.js";
import { holdingRunner, holdingRunnerIfFree } from "./runner-lease.js";
import {
  type ApprovalLine,
  HALT_BEARER,
  type NativeSessions,
  RUNNER_ANSWER,
  RUNNER_CHOICE,
  refusedLineEnd,
  TURN_HANDOVER,
  type TurnHandover,
} from "./runtime-sessions.js";
import { nativeSkills } from "./skills.js";
import {
  carriesSourceWork,
  SOURCE_MISSED_METADATA,
  SOURCE_MISSED_NOTE,
  sourceMissedKey,
} from "./source-missed.js";
import { CODER_TOOL_SET } from "./tool-set.js";
import {
  type AgentSwitched,
  handedToFreshSession,
  type PromptHeld,
  type SandboxResized,
  switchedWords,
  type TurnHanded,
} from "./turn-context.js";
import { TURN_DELIVERY } from "./turn-delivery-bounds.js";
import {
  coderTurnMessage,
  handedValue,
  heldNativeTurnHanded,
  landNativeTurnHanded,
  readNativeTurnHanded,
  readPendingTurnHanded,
  recordNativePromptHeld,
  recordNativeTurnHanded,
} from "./turn-message.js";

export type RunnerServices =
  | CheckoutServices
  | AgentMachine
  | AgentImage
  | HostedEnvironment
  | SandboxRegistry;

export interface RunnerSessionsOptions {
  readonly userId: string;
  readonly eventsUrl: string;
  readonly linesUrl: string;
  readonly mcpUrl: string;
  readonly mcpToolTimeoutSeconds: number;
  readonly transcriptsUrl: string;
  readonly picturesUrl: string;
  readonly tokenUrl: string;
  readonly integrations: (agent: Agent) => Effect.Effect<readonly IntegrationServer[]>;
  readonly agyToolLists: (
    agent: Agent,
    integrations: readonly IntegrationServer[],
  ) => Effect.Effect<Readonly<Record<string, AgyToolListing>>>;
  readonly instructions: (
    agent: Agent,
    place: Pick<MachineLayout, "checkoutPath" | "sharedFiles">,
  ) => Effect.Effect<LaunchInstructions>;
  readonly nextSequence: (
    conversationId: string,
  ) => Effect.Effect<number, { readonly _tag: string }>;
}

export interface LaunchInstructions {
  readonly text: string;
  readonly held: PromptHeld;
}

export interface LaunchConfig {
  readonly config: RunnerConfig;
  readonly held: PromptHeld;
}

export interface HarnessLaunch {
  readonly env: Readonly<Record<string, string>>;
  readonly credentials?: readonly RunnerCredential[];
}

export interface PaidLaunch extends HarnessLaunch {
  readonly paidBy: TurnPayer;
}

export interface HarnessAhead {
  readonly lines: readonly InputLine[];
}

const FINGERPRINT_CHARS = 32;

const GATEWAY_URLS: ReadonlySet<string> = new Set([
  GATEWAY_ENV.ANTHROPIC_BASE_URL,
  GATEWAY_ENV.OPENAI_BASE_URL,
]);

const besideHandedGateway = (
  environment: Readonly<Record<string, string>>,
  handed: Readonly<Record<string, string>>,
) =>
  handed[RUNNER_ENV.GATEWAY] === RUNNER_GATEWAY.HANDED
    ? Object.fromEntries(Object.entries(environment).filter(([name]) => !GATEWAY_URLS.has(name)))
    : environment;

const FAILED_STATUS = { UNAVAILABLE: 503, REFUSED: 422 } as const;

const isImageMediaType = Schema.is(Schema.Literals(Object.values(IMAGE_MEDIA_TYPE)));

const MINTED_AT_DIGITS = 12;

function sessionIdOf(prefix: string, mintedAt: number): string {
  return `${prefix}${mintedAt.toString(16).padStart(MINTED_AT_DIGITS, "0")}-${randomUUID()}`;
}

const BEARER_BYTES = 32;

function credentialEnv(credentials: readonly RunnerCredential[]): Record<string, string> {
  return Object.fromEntries(credentials.map((each) => [each.variable, Redacted.value(each.value)]));
}

const ATTACHMENT_NAME_CHARS = 80;

type MessageLine = Extract<InputLine, { readonly type: typeof INPUT_LINE.MESSAGE }> & {
  readonly uuid: string;
};

type RunnerFile = SandboxFile | StoredRunnerLineFile;

interface RunnerMessage {
  readonly line: MessageLine;
  readonly files: readonly RunnerFile[];
  readonly fetches: boolean;
  readonly attachments: string;
  readonly turn: SessionTurn;
  readonly spoken: boolean;
  readonly timeZone: string | undefined;
}

type RoutedContentResult = {
  readonly content: readonly ContentBlock[];
  readonly compact?: true;
  readonly goal?: true;
};

function routedContent(
  route: CommandRoute,
  ahead: readonly ContentBlock[],
  content: readonly ContentBlock[],
): RoutedContentResult {
  switch (route) {
    case COMMAND_ROUTE.WORDS:
      return { content: [...ahead, ...content] };
    case COMMAND_ROUTE.ESCAPED:
      return { content: [...content, ...ahead] };
    case COMMAND_ROUTE.BARE:
      return { content };
    case COMMAND_ROUTE.COMPACT:
      return { content, compact: true };
    case COMMAND_ROUTE.GOAL:
      return { content, goal: true };
  }
}

function textOf(content: readonly ContentBlock[]): string {
  return content.flatMap((block) => (block.type === "text" ? [block.text] : [])).join("\n\n");
}

function besideBytes(turnText: string | undefined, content: readonly ContentBlock[]): number {
  const words = [
    turnText ?? "",
    ...content.flatMap((block) => (block.type === "text" ? [block.text] : [])),
  ];

  const files = content.filter((block) => block.type !== "text").length;

  return new TextEncoder().encode(words.join("\n\n")).byteLength + fileBlocksBytes(files);
}

interface ResumedSession {
  readonly resume?: string;
  readonly fromDisk?: boolean;
  readonly fork?: boolean;
  readonly cut?: string;
  readonly replay?: boolean;
}

interface OpenedLine {
  readonly line: InputLine;
  readonly handed: Option.Option<WireValue>;
  readonly taken: Effect.Effect<void, never, DatabaseServices>;
  readonly files: readonly RunnerFile[];
}

interface CarriedLine {
  readonly files: readonly RunnerFile[];
  readonly handed: Option.Option<WireValue>;
}

function attachmentFileName(name: string, at: number): string {
  const safe = name.replace(/[^A-Za-z0-9._-]+/gu, "-").replace(/^[.-]+/u, "");
  const dot = safe.lastIndexOf(".");
  const extension = dot > 0 ? safe.slice(dot).slice(0, 16) : "";

  const stem = (dot > 0 ? safe.slice(0, dot) : safe).slice(
    0,
    ATTACHMENT_NAME_CHARS - extension.length,
  );

  return `${at + 1}-${stem === "" ? "attachment" : stem}${extension}`;
}

type RunnerContentResult = {
  readonly content: readonly ContentBlock[];
  readonly files: readonly RunnerFile[];
};

interface RunnerFiles {
  readonly harness: string;
  readonly lineId: string;
  readonly attachments: string;
  readonly fetches: boolean;
}

function storedFileBlock(
  part: Extract<UserContent[number], { readonly type: "file" }>,
  path: string,
  stored: StoredFileBody,
  fetches: boolean,
): ContentBlock {
  const name = part.filename ?? "a file";

  return {
    type: "text" as const,
    text:
      fetches || stored.byteCount <= AGENT_BOUNDS.MAX_FILE_BYTES
        ? writtenFileLine(name, part.mediaType, path, stored.byteCount)
        : unreachedFileLine(name, part.mediaType, stored.byteCount),
  };
}

export function runnerContent(message: string | UserContent, at: RunnerFiles): RunnerContentResult {
  if (Predicate.isString(message)) {
    return { content: [{ type: "text", text: message }], files: [] };
  }

  const files: RunnerFile[] = [];

  const content = message.flatMap((part, index): ContentBlock[] => {
    if (part.type === "text") return [{ type: "text" as const, text: part.text }];

    if (part.type !== "file" && part.type !== "image") return [];
    const kept = part.type === "file" ? storedFileOf(part.providerOptions) : undefined;

    if (part.type === "file" && kept !== undefined) {
      const path = `${at.attachments}/${at.lineId}/${attachmentFileName(part.filename ?? "", index)}`;
      const block = storedFileBlock(part, path, kept, at.fetches);

      if (at.fetches || kept.byteCount <= AGENT_BOUNDS.MAX_FILE_BYTES) {
        files.push({ path, mode: ATTACHMENT_FILE_MODE, ...kept });
      }

      return [block];
    }

    const mediaType = part.type === "file" ? part.mediaType : (part.mediaType ?? "");
    const data = part.type === "file" ? part.data : part.image;
    const base64 = base64Of(data);

    if (isImageMediaType(mediaType) && base64 !== undefined) {
      return [
        {
          type: "image" as const,
          source: {
            type: "base64" as const,
            media_type: mediaType,
            data: base64,
          },
        },
      ];
    }

    const name = part.type === "file" ? (part.filename ?? "a file") : "an image";

    if (base64 === undefined) {
      return [
        {
          type: "text" as const,
          text: `[${name} (${mediaType}) was attached but cannot be passed to ${at.harness}]`,
        },
      ];
    }

    const path = `${at.attachments}/${at.lineId}/${attachmentFileName(name, index)}`;
    const contents = new Uint8Array(Buffer.from(base64, "base64"));
    files.push({ path, contents, mode: ATTACHMENT_FILE_MODE });

    return [
      {
        type: "text" as const,
        text:
          mediaType === AGENT_ATTACHMENT_TYPE.TEXT
            ? writtenTextLine(name, path, contents)
            : writtenFileLine(name, mediaType, path, contents.byteLength),
      },
    ];
  });

  return { content, files };
}

type PartData =
  | Extract<UserContent[number], { readonly type: "file" }>["data"]
  | Extract<UserContent[number], { readonly type: "image" }>["image"];

function base64Of(data: PartData): string | undefined {
  if (data instanceof Uint8Array) return Buffer.from(data).toString("base64");

  if (data instanceof ArrayBuffer) return Buffer.from(data).toString("base64");
  const text = data instanceof URL ? data.href : Predicate.isString(data) ? data : undefined;

  if (text === undefined) return undefined;

  if (text.startsWith("data:")) {
    const comma = text.indexOf(",");

    return comma < 0 || !text.slice(0, comma).endsWith(";base64")
      ? undefined
      : text.slice(comma + 1);
  }

  return /^[A-Za-z0-9+/=\s]+$/u.test(text) ? text : undefined;
}

function line(value: RunnerConfig | InputLine): string {
  return `${JSON.stringify(value)}\n`;
}

function pulledFrom(url: string, launch: number): string {
  const pull = new URL(url);
  pull.searchParams.set(RUNNER_LINES.QUERY.LAUNCH, String(launch));

  return pull.href;
}

function stdinText(lines: readonly InputLine[]): string {
  return lines.map(line).join("");
}

function stopLine(launch: number): InputLine {
  return { type: INPUT_LINE.STOP, launch };
}

function resolvedInstructionsOf(agent: Agent) {
  if (
    agent.kind === AGENT_KIND.MANAGER &&
    agent.managerRole === MANAGER_ROLE.CHIEF_OF_STAFF &&
    agent.instructions === null
  ) {
    return readAccountNames([agent.userId]).pipe(
      Effect.map((names) => resolvedManagerInstructions(agent, names.get(agent.userId))),
      Effect.tapError(logStoreFailure),
      Effect.orElseSucceed(() => resolvedManagerInstructions(agent)),
    );
  }

  return Effect.succeed(resolvedManagerInstructions(agent));
}

function launchFingerprint(
  credential: HarnessLaunch,
  integrations: readonly IntegrationServer[],
  mode: AgentPermissionMode,
  variables: readonly VariableStamp[],
  instructions: string | null | undefined,
): string {
  const env = Object.entries({
    ...credential.env,
    ...credentialEnv(credential.credentials ?? []),
  }).sort(([one], [other]) => one.localeCompare(other));

  const names = integrations
    .map(({ name, url }) => [name, url] as const)
    .sort(([one], [other]) => one.localeCompare(other));

  const asks = mode === AGENT_PERMISSION_MODE.FULL_ACCESS ? undefined : mode;

  const stamps = variables.length === 0 ? undefined : variables;
  const told = instructions === null || instructions === "" ? undefined : instructions;

  return createHash("sha256")
    .update(JSON.stringify({ env, names, mode: asks, variables: stamps, told }))
    .digest("hex")
    .slice(0, FINGERPRINT_CHARS);
}

function pastWarmWindow(turnRunning: boolean, lastEndedAt: Date | undefined, now: number) {
  if (turnRunning || lastEndedAt === undefined) return false;

  return now - lastEndedAt.getTime() > Duration.toMillis(CODER.RUNNER_WARM);
}

function onAnotherMode(mark: RunnerMark, agent: Agent) {
  return (mark.permissionMode ?? AGENT_PERMISSION_MODE.FULL_ACCESS) !== permissionModeOf(agent);
}

function placeOfHandle(handle: RunnerHandle): MachinePlace {
  return {
    machine: handle.machine,
    session: handle.session,
    name: handle.name,
    running: handle.running,
  };
}

function recordOf(found: FoundPlace, userId: string, agentId: string) {
  return { machine: found.machine, session: found.session, name: found.name, userId, agentId };
}

function sandboxSetupOf(agent: Agent, machine: AgentMachineKind) {
  return Effect.gen(function* () {
    if (!takesWorkspaceSetup(agent, machine) || agent.repository === null) return undefined;

    const [install, repository] = yield* Effect.all(
      [
        readInstallScript(agent.organizationId),
        readRepositorySetup(agent.organizationId, agent.repository, REPOSITORY_SCRIPT_KIND.SETUP),
      ],
      { concurrency: "unbounded" },
    );

    if (Option.isNone(install) && Option.isNone(repository)) return undefined;

    return {
      install: Option.getOrUndefined(Option.map(install, (row) => row.script)),
      repository: Option.getOrUndefined(Option.map(repository, (row) => row.script)),
      environment: yield* workspaceEnvironmentOf(agent, machine),
    } satisfies SandboxSetup;
  }).pipe(
    Effect.catch((failure) =>
      Effect.as(
        Effect.logWarning(`A workspace's cloud setup was not read: ${failure._tag}`),
        undefined,
      ),
    ),
  );
}

const cloudSetupOf = (agent: Agent, machine: AgentMachineKind) =>
  Effect.map(Effect.context<DatabaseServices | HostedEnvironment>(), (services) =>
    Effect.provideContext(sandboxSetupOf(agent, machine), services),
  );

type HandoffPath = (typeof SERVER_HANDOFF_PATH)[keyof typeof SERVER_HANDOFF_PATH];

const LAUNCH_SPAN = "web/agentLaunch";

function resumedPath(created: boolean, wasUp: boolean): LaunchPath {
  if (created) return LAUNCH_PATH.FRESH;

  return wasUp ? LAUNCH_PATH.RELAUNCHED : LAUNCH_PATH.RESUMED;
}

function sandboxEnding(failure: { readonly _tag: string }): boolean {
  return Predicate.isTagged(failure, "SandboxEnding");
}

function sandboxGone(failure: { readonly _tag: string }): boolean {
  return Predicate.isTagged(failure, "SandboxGone");
}

const RESUME_WHILE_ENDING = {
  schedule: Schedule.spaced(CODER.RESUME_WHILE_ENDING.SPACING),
  times: CODER.RESUME_WHILE_ENDING.TRIES,
  while: sandboxEnding,
};

function isStoredRunnerFile(file: RunnerFile | RunnerLineFile): file is StoredRunnerLineFile {
  return "blobKey" in file;
}

function carriedFile(file: RunnerFile): RunnerLineFile {
  if (isStoredRunnerFile(file)) return file;

  return {
    path: file.path,
    contents: Buffer.from(file.contents).toString("base64"),
    mode: file.mode,
  };
}

function wordsMissed(words: string, missed: readonly string[]): string {
  return missed.reduce((text, path) => {
    const swap = missedFileSwap(path);

    return text.replaceAll(swap.written, swap.missed);
  }, words);
}

function contentMissed(
  content: readonly ContentBlock[],
  missed: readonly string[],
): ContentBlock[] {
  return content.map((block) =>
    block.type === "text" ? { ...block, text: wordsMissed(block.text, missed) } : block,
  );
}

function lineMissed(line: InputLine, missed: readonly string[]): InputLine {
  if (missed.length === 0 || line.type !== INPUT_LINE.MESSAGE) return line;

  return { ...line, content: contentMissed(line.content, missed) };
}

function messageMissed(message: RunnerMessage, missed: readonly string[]): RunnerMessage {
  if (missed.length === 0) return message;

  return {
    ...message,
    line: { ...message.line, content: contentMissed(message.line.content, missed) },
  };
}

function jsonWords(words: string): string {
  return JSON.stringify(words).slice(1, -1);
}

function jsonSwap(swap: FileWordsSwap): FileWordsSwap {
  return { written: jsonWords(swap.written), missed: jsonWords(swap.missed) };
}

function waitingFileOf(file: RunnerLineFile): RunnerFile {
  if (isStoredRunnerFile(file)) return file;

  return {
    path: file.path,
    contents: new Uint8Array(Buffer.from(file.contents, "base64")),
    mode: file.mode,
  };
}

const readBack = (file: StoredRunnerLineFile) =>
  Effect.gen(function* () {
    const store = yield* BlobStore;
    const bytes = yield* store.get(file.blobKey);

    if (Option.isNone(bytes)) {
      yield* Effect.logWarning(`a runner line's file is no longer kept: ${file.path}`);

      return Option.none<SandboxFile>();
    }

    return Option.some<SandboxFile>({ path: file.path, contents: bytes.value, mode: file.mode });
  });

function queuedFor(
  userId: string,
  agentId: string,
  launch: number,
  lines: readonly InputLine[],
  carried?: CarriedLine,
) {
  return Effect.forEach(
    lines,
    (each) =>
      Effect.flatMap(
        queueRunnerLine(userId, {
          agentId,
          launch,
          text: JSON.stringify(each),
          ...(each.type === INPUT_LINE.MESSAGE && each.uuid !== undefined
            ? {
                lineId: each.uuid,
                ...(carried === undefined
                  ? undefined
                  : {
                      files: carried.files.map(carriedFile),
                      ...(Option.isSome(carried.handed)
                        ? { handed: carried.handed.value }
                        : undefined),
                    }),
              }
            : undefined),
        }),
        (place) =>
          Option.isSome(place)
            ? Effect.void
            : Effect.fail(new LaunchRefused({ reason: "no agent" })),
      ),
    { discard: true },
  );
}

function deliveredTo(
  machine: MachineLifecycle,
  userId: string,
  agentId: string,
  runner: RecordedRunner,
  lines: readonly InputLine[],
): Effect.Effect<void, LaunchRefused | StoreFailure | SandboxError, DatabaseServices> {
  return runner.mark.linesRead === true
    ? queuedFor(userId, agentId, runner.mark.firstSequence, lines)
    : machine.writeLine(runner.handle, stdinText(lines));
}

const foundAwake = (machine: MachineLifecycle, userId: string, sessionId: string) =>
  Effect.gen(function* () {
    const found = yield* machine.findPlace(userId, sessionId);

    if (Option.isNone(found) || found.value.frozen !== true) return found;
    yield* machine.wake(found.value);

    return yield* machine.findPlace(userId, sessionId);
  });

function stopWritten(machine: MachineLifecycle, runner: RecordedRunner) {
  return machine.wrote(runner.handle, stdinText([stopLine(runner.mark.firstSequence)]));
}

function failedStatus(failure: { readonly _tag: string }): number {
  if (failure instanceof LaunchRefused) {
    return failure.planRefusal === PLAN_REFUSAL.UNREACHABLE
      ? FAILED_STATUS.UNAVAILABLE
      : FAILED_STATUS.REFUSED;
  }

  if (failure instanceof AgentImageMissing || isRefusedForGood(failure)) {
    return FAILED_STATUS.REFUSED;
  }

  return FAILED_STATUS.UNAVAILABLE;
}

function bootFailureOf(failure: { readonly _tag: string }): BootFailure {
  if (failure instanceof CheckoutRefused) return BOOT_FAILURE.CHECKOUT_FAILED;

  if (failure instanceof AgentImageMissing || isRefusedForGood(failure)) {
    return BOOT_FAILURE.SANDBOX_REFUSED;
  }

  if (
    (failure instanceof LaunchRefused && (failure.deviceAway || failure.deviceRemoved)) ||
    (failure instanceof SandboxUnavailable && (failure.hostOffline || failure.hostRemoved))
  ) {
    return BOOT_FAILURE.MAC_AWAY;
  }

  return BOOT_FAILURE.MACHINE_UNAVAILABLE;
}

function failureWords(failure: { readonly _tag: string }): string {
  if (failure instanceof LaunchRefused) return failure.reason;

  if (failure instanceof CheckoutRefused) {
    return failure.detail === undefined ? failure.reason : `${failure.reason} ${failure.detail}`;
  }

  return isSandboxError(failure) ? failure.message : failureKind(failure);
}

const SANDBOX_CHECKOUT_REFUSALS: readonly string[] = [
  REPOSITORY_REFUSAL.SANDBOX_UNAVAILABLE,
  REPOSITORY_REFUSAL.SANDBOX_REFUSED,
  REPOSITORY_REFUSAL.CHECKOUT_FAILED,
];

function sandboxFailed(failure: { readonly _tag: string }): boolean {
  if (!(failure instanceof CheckoutRefused)) return isSandboxError(failure);

  return SANDBOX_CHECKOUT_REFUSALS.some((refusal) => failure.reason.startsWith(refusal));
}

function namedOutcome(failure: { readonly _tag: string }): boolean {
  if (failure instanceof CheckoutRefused) return failure.reason === CODER_REFUSAL.NOT_REACHABLE;

  if (isRefusedForGood(failure)) return true;

  if (failure instanceof SandboxUnavailable) {
    return failure.hostOffline === true || failure.hostRemoved === true;
  }

  return (
    failure instanceof LaunchRefused &&
    (failure.planRefusal !== undefined ||
      failure.keyRefusal !== undefined ||
      failure.deviceRemoved === true ||
      failure.deviceAway === true ||
      failure.modesUnsupported === true ||
      failure.modeRefused === true)
  );
}

function launchRefusalsOf(failure: { readonly _tag: string }) {
  if (failure instanceof SandboxUnavailable) {
    return {
      ...(failure.hostRemoved === true
        ? { runtimeRefusal: RUNTIME_REFUSAL.DEVICE_REMOVED }
        : failure.hostOffline === true
          ? { runtimeRefusal: RUNTIME_REFUSAL.DEVICE_AWAY }
          : undefined),
    };
  }

  if (!(failure instanceof LaunchRefused)) return {};

  return {
    ...(failure.planRefusal !== undefined ? { planRefusal: failure.planRefusal } : undefined),
    ...(failure.planResetsAt !== undefined ? { planResetsAt: failure.planResetsAt } : undefined),
    ...(failure.planCapped === true ? { planCapped: failure.planCapped } : undefined),
    ...(failure.keyRefusal !== undefined ? { keyRefusal: failure.keyRefusal } : undefined),
    ...(failure.deviceRemoved === true
      ? { runtimeRefusal: RUNTIME_REFUSAL.DEVICE_REMOVED }
      : undefined),
    ...(failure.deviceAway === true ? { runtimeRefusal: RUNTIME_REFUSAL.DEVICE_AWAY } : undefined),
    ...(failure.modesUnsupported === true
      ? { runtimeRefusal: RUNTIME_REFUSAL.MODES_UNSUPPORTED }
      : undefined),
    ...(failure.modeRefused === true
      ? { runtimeRefusal: RUNTIME_REFUSAL.MODE_REFUSED }
      : undefined),
  };
}

const LAUNCH_GONE_CALLS: ReadonlySet<SandboxCall> = new Set([
  SANDBOX_CALL.GET_OR_CREATE,
  SANDBOX_CALL.RESUME,
  SANDBOX_CALL.FS_WRITE,
  SANDBOX_CALL.CMD,
]);

function mayTakeAgain(failure: { readonly _tag: string }): boolean {
  if (failure instanceof CheckoutRefused) {
    return failure.reason === CODER_REFUSAL.GITHUB_UNAVAILABLE;
  }

  if (failure instanceof ImageNotReady) return true;

  if (failure instanceof SandboxUnavailable) return failure.retryable === true;

  if (failure instanceof BlobStoreFailure) return failure.reason === BLOB_STORE_FAILURE.REQUEST;

  if (failure instanceof SandboxGone) {
    return failure.call !== undefined && LAUNCH_GONE_CALLS.has(failure.call);
  }

  return failure instanceof SqlError || failure instanceof EffectDrizzleQueryError;
}

function launchRetriesFor(agent: Agent, failure: { readonly _tag: string }): Duration.Duration {
  if (failure instanceof ImageNotReady) return TURN_DELIVERY.IMAGE_RETRIES_FOR;

  return runsOnHostVm(agent)
    ? TURN_DELIVERY.HOST_LAUNCH_RETRIES_FOR
    : TURN_DELIVERY.LAUNCH_RETRIES_FOR;
}

export const runnerSessions = <Turn extends SessionTurn = SessionTurn>(
  harness: LaunchAdapter,
  options: RunnerSessionsOptions,
): Effect.Effect<NativeSessions<Turn>, never, RunnerServices> =>
  Effect.gen(function* () {
    const context = yield* Effect.context<RunnerServices>();
    const machine: AgentMachineService = yield* AgentMachine;
    const { userId } = options;

    const agentOf = (conversationId: string) =>
      Effect.flatMap(readAgentOfConversation(userId, conversationId), (agent) =>
        Option.isSome(agent)
          ? Effect.succeed(agent.value)
          : Effect.fail(new LaunchRefused({ reason: "no agent" })),
      );

    const ownsPlace = (found: FoundPlace) =>
      found.agentId === undefined
        ? Effect.succeed(false)
        : Effect.map(readAgent(userId, found.agentId), Option.isSome);

    const signInRenewed = (agent: Agent, place: MachinePlace) =>
      Effect.gen(function* () {
        if (harness.signInFiles === undefined || place.machine === AGENT_MACHINE.DEVICE) return;
        const files = yield* harness.signInFiles(agent);

        if (files.length > 0) yield* machine.writeHomeFiles(place, files);
      });

    const renewCredential = (target: ConversationTarget, agent: Agent, place: MachinePlace) =>
      machine.writeGitHubCredential(place, agentGitHubCredential(target, agent));

    const installedSkillFiles = (
      target: ConversationTarget,
      agent: Agent,
      layout: MachineLayout,
    ) => {
      const upload = layout.skillsUpload;

      return upload === undefined
        ? Effect.succeed<readonly SandboxFile[]>([])
        : Effect.map(nativeSkills(target, agent), (skills) => nativeSkillFiles(skills, upload));
    };

    const writeInstalledSkills = (place: MachinePlace, files: readonly SandboxFile[]) =>
      (files.length === 0
        ? Effect.void
        : machine.writeFiles(place, files).pipe(launchStepTimed(LAUNCH_STEP.SKILLS_UPLOAD))
      ).pipe(
        Effect.catch((failure) =>
          Effect.logWarning(
            `The installed skills of a ${HARNESS_SPEC[harness.harness].name} agent were not written: ${keptFailureWords(failureWords(failure))}`,
          ),
        ),
      );

    const discardedWhereAgentGone = (agent: Agent, sessionId: string) =>
      Effect.gen(function* () {
        if (Option.isSome(yield* readAgent(userId, agent.id))) return;
        const found = yield* machine.findPlace(userId, sessionId);

        if (Option.isSome(found)) yield* machine.discard(found.value);
      }).pipe(
        Effect.catch((failure) =>
          Effect.logWarning(`a deleted agent's place was not discarded: ${failureKind(failure)}`),
        ),
      );

    const prepared = <FE, FR>(
      agent: Agent,
      sessionId: string,
      kind: AgentMachineKind,
      layout: MachineLayout,
      first: RunnerMessage | undefined,
      credential: PaidLaunch,
      from: Effect.Effect<ResumedSession, FE, FR>,
      queuedFirst?: OpenedLine,
      repositoryToken?: Effect.Effect<AgentRepositoryRead | undefined, CheckoutRefused>,
    ) =>
      Effect.gen(function* () {
        const bearer = randomBytes(BEARER_BYTES).toString("base64url");

        const handed = credentialEnv([
          ...(credential.credentials ?? []),
          { variable: RUNNER_ENV.BEARER, value: Redacted.make(bearer) },
        ]);

        const target: ConversationTarget = { userId, conversationId: agent.conversationId };

        const made = Effect.gen(function* () {
          const [[firstSequence, recordedLaunch], resumed] = yield* Effect.all(
            [
              Effect.all(
                [
                  options.nextSequence(agent.conversationId),
                  recordAgentRunnerLaunch(userId, agent.id, {
                    runnerTokenHash: runnerTokenDigest(bearer),
                    payer: credential.paidBy.payer,
                    subscriptionId: credential.paidBy.subscriptionId ?? null,
                  }),
                ],
                { concurrency: "unbounded" },
              ),
              from,
            ],
            { concurrency: "unbounded" },
          );

          if (Option.isNone(recordedLaunch))
            return yield* new LaunchRefused({ reason: "no agent" });
          const named = (url: string) => launchUrl(url, recordedLaunch.value);

          const read = Effect.gen(function* () {
            const rewind = Option.getOrUndefined(
              yield* readNativeRewind({ userId, conversationId: agent.conversationId }),
            );

            const rewindBefore = resumed.resume === undefined ? undefined : (resumed.cut ?? rewind);

            const { config, held } = yield* harness
              .config(agent, layout, resumed.resume, firstSequence, rewindBefore)
              .pipe(Effect.withSpan("web/runnerConfig"));

            yield* recordNativePromptHeld(target, held, resumed.resume === undefined);

            const warmForMs = !runsInSandbox(agent)
              ? Duration.toMillis(Duration.sum(CODER.RUNNER_WARM, CODER.RUNNER_WARM_SLACK))
              : (yield* agentPlacedSandbox(agent.id)).capabilities.pauseKeepsMemory
                ? Duration.toMillis(CODER.FROZEN_WARM)
                : agent.kind === AGENT_KIND.MANAGER
                  ? Duration.toMillis(CODER.MANAGER_WARM)
                  : undefined;

            return {
              config: {
                ...config,
                eventsUrl: named(config.eventsUrl),
                picturesUrl: named(options.picturesUrl),
                ...("tokenUrl" in config ? { tokenUrl: named(config.tokenUrl) } : undefined),
                ...(resumed.fromDisk !== true && harness.sessionsInPlace !== true
                  ? { transcriptsUrl: named(options.transcriptsUrl) }
                  : undefined),
                ...(resumed.fork === true ? { fork: true } : undefined),
                warm: true,
                ...(agent.kind === AGENT_KIND.MANAGER ? { manager: true as const } : undefined),
                ...(warmForMs === undefined ? undefined : { warmForMs }),
              },
              rewind,
              held,
            };
          });

          const readOnce = yield* Effect.cached(read);

          const opened =
            first === undefined
              ? Effect.succeed(undefined)
              : queuedFirst !== undefined
                ? Effect.succeed(queuedFirst)
                : openedLine(
                    agent,
                    sessionId,
                    first,
                    resumed.resume === undefined,
                    resumed.replay === true,
                    Effect.option(Effect.map(readOnce, (made) => made.held)),
                  );

          const [{ config, rewind }, opening] = yield* Effect.all([readOnce, opened], {
            concurrency: "unbounded",
          });

          const pull = layout.linesRead
            ? { [RUNNER_ENV.LINES_URL]: pulledFrom(named(options.linesUrl), firstSequence) }
            : undefined;

          return { firstSequence, config, rewind, opening, pull };
        });

        const variables = yield* environmentStampsOf(agent, kind);

        const githubMinting = yield* Effect.cached(
          Effect.exit(
            !runsInSandbox(agent)
              ? Effect.succeed(undefined)
              : repositoryToken !== undefined && agent.githubAccess === GITHUB_ACCESS.TOKEN
                ? Effect.flatMap(repositoryToken, (read) =>
                    read === undefined
                      ? launchGitHubCredential(target, agent)
                      : Effect.succeed(repositoryCredentialOf(read)),
                  )
                : launchGitHubCredential(target, agent),
          ),
        );

        const github = Effect.flatMap(githubMinting, (minted) => minted);

        const [launch, environment, integrations] = yield* Effect.all(
          [made, agentEnvironmentOf(agent, kind), options.integrations(agent)],
          { concurrency: "unbounded" },
        );

        return {
          ...launch,
          github,
          env: {
            ...besideHandedGateway(environment, credential.env),
            ...credential.env,
            ...handed,
            ...launch.pull,
          },
          fingerprint: launchFingerprint(
            credential,
            integrations,
            permissionModeOf(agent),
            variables,
            yield* resolvedInstructionsOf(agent),
          ),
        };
      }).pipe(Effect.withSpan("web/runnerLaunchPrepared"));

    type PreparedLaunch = Effect.Success<ReturnType<typeof prepared>>;

    const launch = <AE, AR>(
      agent: Agent,
      place: {
        readonly name: MachineName;
        readonly running: MachinePlace;
        readonly session: string;
      },
      layout: MachineLayout,
      first: RunnerMessage | undefined,
      made: PreparedLaunch,
      alongside: Effect.Effect<void, AE, AR>,
      path: LaunchPath | undefined,
    ) =>
      Effect.gen(function* () {
        const traced =
          place.running.machine === AGENT_MACHINE.VERCEL
            ? yield* Effect.sync(sentryRunnerTrace)
            : undefined;

        const trace: RunnerTrace | undefined =
          traced === undefined
            ? undefined
            : { ...traced, ...(path === undefined ? undefined : { path }) };

        const recorded = {
          machine: place.running.machine,
          session: place.running.session,
          name: place.name,
          userId,
          agentId: agent.id,
        };

        const launching = (firstSequence: number) =>
          machine.recordRunner(recorded, {
            kind: RUNNER_RECORD.LAUNCHED,
            mark: { firstSequence },
          });

        const started = Effect.all([launching(made.firstSequence), alongside], {
          concurrency: "unbounded",
          discard: true,
        }).pipe(Effect.withSpan("web/runnerStartReady"));

        const missedFiles = yield* Ref.make<readonly string[]>([]);

        const ready = Effect.all(
          [
            first === undefined
              ? Effect.void
              : Effect.flatMap(filesWritten(place.running, first, made.opening?.files), (missed) =>
                  Ref.set(missedFiles, missed),
                ),
            layout.linesRead
              ? waitingFilesWritten(agent, place.running, layout.fetchesFiles)
              : Effect.void,
            layout.linesRead ? clearRunnerLines(userId, agent.id) : Effect.void,
            machine
              .writeGitHubCredential(place.running, made.github)
              .pipe(launchStepTimed(LAUNCH_STEP.GITHUB_TOKEN)),
          ],
          { concurrency: "unbounded", discard: true },
        ).pipe(Effect.withSpan("web/runnerLaunchReady"));

        const { handle } = yield* machine.launchRunner(place.running, {
          env: made.env,
          userId,
          agentId: agent.id,
          name: place.name,
          started,
          ready,
          mark: {
            firstSequence: made.firstSequence,
            fingerprint: made.fingerprint,
            permissionMode: permissionModeOf(agent),
            ...(layout.linesRead ? { linesRead: true } : undefined),
          },
          firstLines: () =>
            Effect.gen(function* () {
              const config = { ...made.config, ...(trace === undefined ? undefined : { trace }) };
              const missed = yield* Ref.get(missedFiles);

              const opened =
                made.opening === undefined ? [] : [lineMissed(made.opening.line, missed)];

              if (layout.linesRead) {
                const configQueued = yield* queueRunnerLine(userId, {
                  agentId: agent.id,
                  launch: made.firstSequence,
                  text: JSON.stringify(config),
                });

                if (Option.isNone(configQueued)) {
                  return yield* new LaunchRefused({ reason: "no agent" });
                }

                yield* queued(agent, made.firstSequence, opened, {
                  files: [...(first?.files ?? []), ...(made.opening?.files ?? [])],
                  handed: made.opening?.handed ?? Option.none(),
                });

                return undefined;
              }

              return [config, ...opened].map(line).join("");
            }),
          abandon: () =>
            Effect.andThen(
              layout.linesRead && first !== undefined
                ? withdrawRunnerLine(userId, agent.id, first.line.uuid)
                : Effect.void,
              launching(made.firstSequence),
            ),
        });

        if (made.opening !== undefined && !layout.linesRead) yield* made.opening.taken;

        if (made.rewind !== undefined) {
          yield* clearNativeRewindHanded(agent.conversationId, made.rewind).pipe(
            Effect.tapError(() =>
              Effect.ignore(Effect.andThen(machine.kill(handle), launching(made.firstSequence))),
            ),
          );
        }
      }).pipe(
        Effect.withSpan(LAUNCH_SPAN, {
          attributes: {
            ...agentSpanAttributes({
              agentId: agent.id,
              userId: agent.userId,
              workspaceId: agent.organizationId,
              repository: agent.repository,
              harness: harness.harness,
            }),
            machine: place.running.machine,
            ...(path === undefined ? undefined : { path }),
          },
        }),
      );

    const queued = (
      agent: Agent,
      launch: number,
      lines: readonly InputLine[],
      carried?: CarriedLine,
    ) => queuedFor(userId, agent.id, launch, lines, carried);

    const delivered = (agent: Agent, runner: RecordedRunner, lines: readonly InputLine[]) =>
      deliveredTo(machine, userId, agent.id, runner, lines);

    const handoffCounted = (
      agent: Agent,
      path: HandoffPath,
      turnRunning: boolean,
      settledAt: Date | null,
      handedAt: number,
    ) =>
      Effect.andThen(
        Effect.annotateCurrentSpan("path", path),
        recordServerEvent(
          SERVER_EVENT.AGENT_HANDOFF,
          { userId, workspaceId: agent.organizationId },
          {
            harness: harness.harness,
            path,
            turn_running: turnRunning,
            ...(!turnRunning &&
              settledAt !== null && {
                idle_seconds: Math.max(0, Math.round((handedAt - settledAt.getTime()) / 1_000)),
              }),
          },
        ),
      );

    const messageLine = (message: SessionMessage<Turn>, layout: MachineLayout): RunnerMessage => {
      const uuid = message.lineId ?? randomUUID();

      const { content, files } = runnerContent(message.message, {
        harness: HARNESS_SPEC[harness.harness].name,
        lineId: uuid,
        attachments: layout.attachments,
        fetches: layout.fetchesFiles,
      });

      return {
        line: { type: INPUT_LINE.MESSAGE, uuid, content },
        files,
        fetches: layout.fetchesFiles,
        attachments: layout.attachments,
        turn: message.turn,
        spoken: message.spoken === true,
        timeZone: message.timeZone,
      };
    };

    const sourceMissedNoted = (agent: Agent, sessionId: string, awaited: Option.Option<string>) =>
      Effect.gen(function* () {
        if (!carriesSourceWork(agent.startedFrom)) return undefined;

        if (!(yield* sessionSourceMissed(sessionId))) return undefined;

        if (Option.isNone(awaited)) return undefined;
        const writer = yield* storeWriter({ tools: CODER_TOOL_SET });

        const noted = yield* writer.noteTurn(
          { userId, conversationId: agent.conversationId },
          {
            clientKey: sourceMissedKey(agent.id),
            text: SOURCE_MISSED_NOTE,
            sender: { kind: MESSAGE_SENDER.APP },
            metadata: SOURCE_MISSED_METADATA,
            turnId: awaited.value,
          },
        );

        if (Result.isFailure(noted) || noted.success === NOTE_STANDING.REACHED) return undefined;

        yield* Effect.logInfo("a fork whose source's work was missing was told so");

        return SOURCE_MISSED_NOTE;
      }).pipe(
        Effect.catchCause((cause) =>
          Effect.as(
            Effect.logWarning(`a fork's missing-work note was not written: ${causeKind(cause)}`),
            undefined,
          ),
        ),
      );

    const isNoteBlock = (note: string) => (block: ContentBlock) =>
      block.type === "text" && block.text === note;

    const awaitedBy = (agent: Agent, lineId: string) =>
      turnAwaitedByLine(agent.conversationId, lineId).pipe(
        Effect.tapError(logStoreFailure),
        Effect.orElseSucceed(() => Option.none<string>()),
      );

    const waitingNoted = (agent: Agent, sessionId: string) =>
      Effect.gen(function* () {
        const waiting = yield* firstWaitingRunnerLine(userId, agent.id);

        if (Option.isNone(waiting)) return;
        const lineId = waiting.value;
        const note = yield* sourceMissedNoted(agent, sessionId, yield* awaitedBy(agent, lineId));

        if (note !== undefined) yield* notedRunnerLine(userId, agent.id, { lineId, note });
      }).pipe(
        Effect.catchCause((cause) =>
          Effect.logWarning(`a fork's missing-work note was not queued: ${causeKind(cause)}`),
        ),
      );

    const noteFolded = (
      agent: Agent,
      sessionId: string,
      made: PreparedLaunch,
      sourceMissed: boolean | undefined,
    ) =>
      Effect.gen(function* () {
        const { opening } = made;

        if (sourceMissed !== true) return made;

        if (opening === undefined) {
          yield* waitingNoted(agent, sessionId);

          return made;
        }

        const { line } = opening;

        if (line.type !== INPUT_LINE.MESSAGE || line.uuid === undefined) return made;
        const note = yield* sourceMissedNoted(agent, sessionId, yield* awaitedBy(agent, line.uuid));

        if (note === undefined || line.content.some(isNoteBlock(note))) return made;
        const content: readonly ContentBlock[] = [{ type: "text", text: note }, ...line.content];

        return { ...made, opening: { ...opening, line: { ...line, content } } };
      });

    const openedLine = <R = never>(
      agent: Agent,
      sessionId: string,
      sent: RunnerMessage,
      fresh: boolean,
      replayed = false,
      prompt: Effect.Effect<Option.Option<PromptHeld>, never, R> = Effect.succeedNone,
    ): Effect.Effect<OpenedLine, StoreFailure, DatabaseServices | R> =>
      Effect.gen(function* () {
        const target: ConversationTarget = { userId, conversationId: agent.conversationId };
        const pending = yield* readPendingTurnHanded(target, agent.id);

        const handed = Option.isSome(pending)
          ? pending.value
          : fresh
            ? handedToFreshSession(yield* readNativeTurnHanded(target))
            : yield* readNativeTurnHanded(target);

        const admitted: AdmittedConversation = {
          caller: userId,
          target,
          runtimeSessionId: sessionId,
          timeZone: sent.timeZone,
        };

        const now = yield* Clock.currentTimeMillis;

        const awaited = yield* turnAwaitedByLine(agent.conversationId, sent.line.uuid).pipe(
          Effect.tapError(logStoreFailure),
          Effect.orElseSucceed(() => Option.none<string>()),
        );

        const { content } = sent.line;

        const turn = {
          kind: sent.turn,
          turnId: Option.getOrUndefined(awaited),
          spoken: sent.spoken,
          words: textOf(content),
          fresh: fresh && Option.isNone(pending),
        };

        const opened = yield* coderTurnMessage(admitted, agent, turn, handed, now, prompt);

        const switched = fresh ? handed.switched : undefined;
        const beside = besideBytes(opened.text, content);

        const replay =
          switched !== undefined
            ? yield* switchReplay(agent, switched, beside, sent)
            : replayed
              ? yield* restartReplay(agent, beside, sent.line.uuid)
              : undefined;

        const note = yield* sourceMissedNoted(agent, sessionId, awaited);
        const words = [replay, opened.text].filter((part) => part !== undefined);

        const ahead: readonly ContentBlock[] = [
          ...(note === undefined ? [] : [{ type: "text" as const, text: note }]),
          ...(words.length === 0 ? [] : [{ type: "text" as const, text: words.join("\n\n") }]),
        ];

        const route = commandRouteOf(harness, content, replay !== undefined);

        const read =
          route !== COMMAND_ROUTE.BARE &&
          route !== COMMAND_ROUTE.COMPACT &&
          route !== COMMAND_ROUTE.GOAL;

        const standing = { memoryOn: true, descriptionsOn: true };
        const kept = fresh && Option.isNone(pending) ? standing : (handed.experiments ?? standing);

        const next: TurnHanded = {
          ...(read ? opened.handed : handed),
          experiments: kept,
        };

        return {
          line: { ...sent.line, ...routedContent(route, ahead, content) },
          handed: handedValue(next),
          taken: landNativeTurnHanded(target, next),
          files: [],
        };
      });

    const switchReplay = (
      agent: Agent,
      switched: AgentSwitched,
      beside: number,
      sent: RunnerMessage,
    ) =>
      switchReplayOf(
        agent,
        {
          windowTokens: replayWindowTokens(
            contextWindowOf([], agent.model, agent.contextWindow),
            harness.harness,
          ),
          instructionsTokens: REPLAY_FIT.INSTRUCTIONS_FALLBACK_TOKENS,
          besideBytes: beside,
        },
        (cutSteps) => switchedWords(switched, agent.model, cutSteps),
        sent.line.uuid,
      ).pipe(Effect.tapError(logStoreFailure));

    const restartReplay = (agent: Agent, beside: number, sending: string) =>
      restartReplayOf(
        agent,
        {
          windowTokens: replayWindowTokens(
            contextWindowOf([], agent.model, agent.contextWindow),
            harness.harness,
          ),
          instructionsTokens: REPLAY_FIT.INSTRUCTIONS_FALLBACK_TOKENS,
          besideBytes: beside,
        },
        sending,
      ).pipe(
        Effect.tapError(logStoreFailure),
        Effect.orElseSucceed(() => undefined),
      );

    const experimentsChanged = (agent: Agent, turnRunning: boolean) =>
      Effect.gen(function* () {
        if (turnRunning) return false;
        const target = { userId, conversationId: agent.conversationId };
        const pending = yield* readPendingTurnHanded(target, agent.id);

        const handed = Option.isSome(pending) ? pending.value : yield* readNativeTurnHanded(target);

        if (handed.moved !== undefined || handed.switched !== undefined) return true;
        const opened = handed.experiments;

        if (opened === undefined) return false;

        return (
          opened.descriptionsOn === false ||
          opened.turnEndOn === true ||
          opened.replyButtonsOn === true ||
          opened.inboxOn === false
        );
      });

    const lostSessionMarked = (agent: Agent) =>
      Effect.gen(function* () {
        const routing = yield* readAgentRouting(userId, agent.id);

        const own = Option.getOrUndefined(
          Option.flatMapNullishOr(routing, (read) => read.nativeSession),
        );

        if (own !== undefined) yield* markSessionBroken(userId, agent.conversationId, own);
      });

    const runnerFilesWritten = (
      place: MachinePlace,
      files: readonly RunnerFile[],
      fetches: boolean,
    ) =>
      Effect.gen(function* () {
        const stored = files.filter(isStoredRunnerFile);
        const inline = files.filter((file): file is SandboxFile => !isStoredRunnerFile(file));

        if (!fetches) {
          const readBacks = yield* Effect.forEach(stored, readBack, { concurrency: "unbounded" });

          const unread = stored.filter((_, index) =>
            Option.isNone(readBacks[index] ?? Option.none()),
          );

          const written = [...inline, ...Arr.getSomes(readBacks)];

          if (written.length > 0) yield* machine.writeFiles(place, written);

          return unread.map((file) => file.path);
        }

        if (inline.length === 0) {
          return stored.length > 0 ? yield* machine.fetchFiles(place, stored) : [];
        }

        const staged = yield* withStagedFiles(
          inline,
          (stagedFiles) => machine.fetchFiles(place, [...stored, ...stagedFiles]),
          (keys, ttlSeconds) =>
            tombstoneUnwrittenUploads([{ id: randomUUID(), keys }], ttlSeconds).pipe(
              Effect.as(true),
              Effect.tapError(logStoreFailure),
              Effect.orElseSucceed(() => false),
            ),
        ).pipe(
          Effect.catchIf(
            (failure): failure is BlobStoreFailure =>
              Predicate.isTagged(failure, "BlobStoreFailure"),
            (failure) =>
              Effect.andThen(
                isBlobStoreUnconfigured(failure) ? Effect.void : logBlobStoreFailure(failure),
                Effect.succeedNone,
              ),
          ),
        );

        if (Option.isSome(staged)) return staged.value;
        yield* machine.writeFiles(place, inline);

        return stored.length > 0 ? yield* machine.fetchFiles(place, stored) : [];
      });

    const filesWritten = (
      place: MachinePlace,
      message: RunnerMessage,
      named: readonly RunnerFile[] = [],
    ) => runnerFilesWritten(place, [...message.files, ...named], message.fetches);

    const waitingFilesWritten = (agent: Agent, place: MachinePlace, fetches: boolean) =>
      Effect.gen(function* () {
        const kept = yield* waitingRunnerFiles(userId, agent.id);

        if (kept.length === 0) return;
        const missed = yield* runnerFilesWritten(place, kept.map(waitingFileOf), fetches);

        yield* Effect.forEach(
          missed,
          (path) => swapWaitingRunnerWords(userId, agent.id, jsonSwap(missedFileSwap(path))),
          { discard: true },
        );
      });

    const failed = (call: string) => (failure: { readonly _tag: string }) =>
      Effect.as(
        agentFailureSaid(
          `A ${HARNESS_SPEC[harness.harness].name} ${call} failed: ${keptFailureWords(failureWords(failure))}`,
          failureKind(failure),
          !namedOutcome(failure),
        ),
        {
          outcome: SESSION_SEND_OUTCOME.FAILED,
          status: failedStatus(failure),
          ...launchRefusalsOf(failure),
        } as const,
      );

    const unavailable = (call: string) => (failure: { readonly _tag: string }) =>
      Effect.as(
        Effect.logWarning(
          `A ${HARNESS_SPEC[harness.harness].name} ${call} failed: ${keptFailureWords(failureWords(failure))}`,
        ),
        {
          outcome: "failed" as const,
          status: failedStatus(failure),
        },
      );

    const movedSinceSession = (agent: Agent) =>
      Effect.gen(function* () {
        const target = { userId, conversationId: agent.conversationId };
        const pending = yield* readPendingTurnHanded(target, agent.id);
        const handed = Option.isSome(pending) ? pending.value : yield* heldNativeTurnHanded(target);

        return handed.moved !== undefined || handed.switched !== undefined;
      });

    const resumedSessionWhen = <CE, CR>(
      agent: Agent,
      layout: MachineLayout,
      created: Effect.Effect<boolean, CE, CR>,
    ) =>
      Effect.gen(function* () {
        const { conversationId } = agent;

        if (yield* movedSinceSession(agent)) return { replay: true } satisfies ResumedSession;

        if (harness.cutsSession === false) {
          const rewind = yield* readNativeRewind({ userId, conversationId });

          if (Option.isSome(rewind)) return { replay: true } satisfies ResumedSession;
        }

        const routing = yield* readAgentRouting(userId, agent.id);

        const own = Option.getOrUndefined(
          Option.flatMapNullishOr(routing, (read) => read.nativeSession),
        );

        if (own !== undefined) {
          if (yield* holdsSession(userId, conversationId, own)) {
            return { resume: own } satisfies ResumedSession;
          }

          const fromDisk =
            harness.sessionsOnDisk &&
            (layout.diskSessions || harness.sessionsInPlace === true) &&
            !(yield* created);

          return (fromDisk ? { resume: own, fromDisk } : { replay: true }) satisfies ResumedSession;
        }

        const source = agent.startedFrom?.session;

        if (source === undefined || !(yield* created)) return {};

        if (yield* holdsSessionClearedMark({ userId, conversationId })) return {};
        const held = yield* holdsSession(userId, conversationId, source);

        if (!held) return {} satisfies ResumedSession;
        const cut = agent.startedFrom?.cutBefore;

        return (
          cut === undefined ? { resume: source, fork: true } : { resume: source, fork: true, cut }
        ) satisfies ResumedSession;
      });

    const resumedSessionOf = (agent: Agent, layout: MachineLayout, created: boolean) =>
      resumedSessionWhen(agent, layout, Effect.succeed(created));

    const SEND_PLACE = {
      FOUND: "found",
      UNREACHED: "unreached",
      RETIRED: "retired",
    } as const;

    type SendPlace =
      | { readonly kind: typeof SEND_PLACE.FOUND; readonly found: Option.Option<FoundPlace> }
      | { readonly kind: typeof SEND_PLACE.UNREACHED }
      | { readonly kind: typeof SEND_PLACE.RETIRED };

    function cloudSandboxUnavailable(failure: { readonly _tag: string }): boolean {
      return (
        failure instanceof SandboxUnavailable &&
        failure.hostOffline !== true &&
        failure.hostRemoved !== true
      );
    }

    const queuedSessionOf = (agent: Agent, layout: MachineLayout, hasPlace: boolean) =>
      Effect.gen(function* () {
        const inPlace = harness.sessionsInPlace === true;

        const from = yield* resumedSessionOf(agent, layout, inPlace && !hasPlace);

        if (inPlace && from.replay === true) {
          yield* recordAgentNativeSession(userId, agent.id, null);
        }

        return from;
      });

    const openedPlace = (
      agent: Agent,
      sessionId: string,
      layout: MachineLayout,
      first: RunnerMessage | undefined,
      credential: PaidLaunch,
      queuedFirst?: OpenedLine,
      sandboxOpened: Effect.Effect<void> = Effect.void,
      path?: LaunchPath,
    ) =>
      Effect.scoped(
        Effect.gen(function* () {
          const target: ConversationTarget = { userId, conversationId: agent.conversationId };
          const kind = agent.machine ?? AGENT_MACHINE.VERCEL;

          const services = yield* Effect.context<
            DatabaseServices | HostedEnvironment | CheckoutServices
          >();

          const repositoryToken = yield* Effect.cached(
            Effect.provideContext(
              hasRepository(agent) ? agentRepositoryRead(target, agent) : Effect.succeed(undefined),
              services,
            ),
          );

          yield* machine.open(
            {
              session: sessionId,
              target,
              agent,
              harness: HARNESS_SPEC[harness.harness].name,
              repositoryToken,
              setup: Effect.provideContext(sandboxSetupOf(agent, kind), services),
              beside: Effect.all(
                [
                  installedSkillFiles(target, agent, layout),
                  Effect.exit(
                    prepared(
                      agent,
                      sessionId,
                      kind,
                      layout,
                      first,
                      credential,
                      resumedSessionOf(agent, layout, harness.sessionsInPlace !== true),
                      queuedFirst,
                      repositoryToken,
                    ),
                  ),
                ],
                { concurrency: "unbounded" },
              ),
            },
            (opened, [skills, made]) =>
              Effect.andThen(
                Effect.andThen(
                  Effect.logInfo(
                    `A ${HARNESS_SPEC[harness.harness].name} launch opened its sandbox`,
                  ),
                  sandboxOpened,
                ),
                Effect.flatMap(
                  Effect.flatMap(made, (ready) =>
                    noteFolded(agent, sessionId, ready, opened.sourceMissed),
                  ),
                  (ready) =>
                    launch(
                      agent,
                      { name: opened.name, running: opened.place, session: sessionId },
                      layout,
                      first,
                      ready,
                      Effect.all(
                        [opened.finishCheckout, writeInstalledSkills(opened.place, skills)],
                        {
                          concurrency: "unbounded",
                          discard: true,
                        },
                      ),
                      path ?? opened.path,
                    ),
                ).pipe(Effect.tapError(() => discardedWhereAgentGone(agent, sessionId))),
              ).pipe(Effect.annotateLogs(runningLogId(opened.place.running))),
          );
        }),
      );

    const relaunched = <PE, PR>(
      agent: Agent,
      sessionId: string,
      placed: Effect.Effect<
        { readonly place: MachinePlace; readonly created: boolean; readonly setUpDue?: boolean },
        PE,
        PR
      >,
      kind: AgentMachineKind,
      wasUp: boolean,
      layout: MachineLayout,
      sent: RunnerMessage | undefined,
      queuedFirst?: OpenedLine,
      replayed = false,
    ) =>
      Effect.scoped(
        Effect.gen(function* () {
          const target = { userId, conversationId: agent.conversationId };
          const created = yield* Deferred.make<boolean>();

          const [place, made] = yield* Effect.all(
            [
              placed.pipe(
                Effect.tap((place) =>
                  Deferred.succeed(created, harness.sessionsInPlace !== true && place.created),
                ),
              ),
              Effect.exit(
                Effect.flatMap(harness.launch(agent, layout), (credential) =>
                  prepared(
                    agent,
                    sessionId,
                    kind,
                    layout,
                    sent,
                    credential,
                    replayed
                      ? Effect.succeed({ replay: true } satisfies ResumedSession)
                      : resumedSessionWhen(agent, layout, Deferred.await(created)),
                    queuedFirst,
                  ),
                ),
              ),
            ],
            { concurrency: "unbounded" },
          );

          const running = place.place;

          if (kind === AGENT_MACHINE.VERCEL && !wasUp && !place.created) {
            yield* afterResponse(
              "An agent's kept run actions on wake",
              Effect.flatMap(agentPlacedSandbox(agent.id), (api) =>
                rerunKeptActions(api, running, agent),
              ),
            );
          }

          yield* Effect.flatMap(made, (ready) =>
            launch(
              agent,
              { name: running.name, running, session: sessionId },
              layout,
              sent,
              ready,
              Effect.all(
                [
                  Effect.flatMap(cloudSetupOf(agent, kind), (setup) =>
                    machine.checkOutMissing(running, target, agent, setup, place.setUpDue === true),
                  ),
                  place.created
                    ? Effect.flatMap(installedSkillFiles(target, agent, layout), (files) =>
                        writeInstalledSkills(running, files),
                      )
                    : Effect.void,
                ],
                { concurrency: "unbounded", discard: true },
              ),
              resumedPath(place.created, wasUp),
            ),
          ).pipe(Effect.tapError(() => discardedWhereAgentGone(agent, sessionId)));

          return place;
        }),
      );

    const staleWarm = (
      agent: Agent,
      layout: MachineLayout,
      kind: AgentMachineKind,
      runner: RunnerMark,
      turnRunning: boolean,
    ) =>
      Effect.gen(function* () {
        if (runner.fingerprint === undefined || turnRunning) return false;
        const credential = yield* harness.launch(agent, layout);

        const now = launchFingerprint(
          credential,
          yield* options.integrations(agent),
          permissionModeOf(agent),
          yield* environmentStampsOf(agent, kind),
          yield* resolvedInstructionsOf(agent),
        );

        return now !== runner.fingerprint;
      });

    const letGo = (found: FoundPlace, agentId: string, handle: RunnerHandle) =>
      Effect.gen(function* () {
        yield* machine.kill(handle);
        yield* recordAgentRunnerToken(userId, agentId, null);
        yield* machine.recordRunner(recordOf(found, userId, agentId), {
          kind: RUNNER_RECORD.NONE,
        });
      });

    const reachedInTime = Effect.timeoutOrElse({
      duration: CODER.SEND_REACH,
      orElse: () =>
        Effect.fail(
          new SandboxUnavailable({
            retryable: true,
            detail: `waking a sandbox for a send outlasted ${Duration.format(CODER.SEND_REACH)}`,
          }),
        ),
    });

    const placeForSend = (sessionId: string, agent: Agent, handsOn: boolean) =>
      foundAwake(machine, userId, sessionId).pipe(
        (found) => (handsOn ? reachedInTime(found) : found),
        Effect.map((found): SendPlace => ({ kind: SEND_PLACE.FOUND, found })),
        Effect.catchIf(
          (failure) => handsOn && cloudSandboxUnavailable(failure),
          (failure) =>
            Effect.gen(function* () {
              const stored = yield* sessionSandboxOf(sessionId);

              if (Option.isNone(stored)) return yield* Effect.fail(failure);

              if (stored.value.agentId !== agent.id) {
                return { kind: SEND_PLACE.RETIRED } satisfies SendPlace;
              }

              yield* Effect.logWarning(
                `A ${HARNESS_SPEC[harness.harness].name} send could not reach its sandbox and queued the line for delivery: ${keptFailureWords(failureWords(failure))}`,
              );

              return { kind: SEND_PLACE.UNREACHED } satisfies SendPlace;
            }),
        ),
      );

    const sendHolding = (
      sessionId: string,
      message: SessionMessage<Turn>,
      layout: MachineLayout,
      sent: RunnerMessage,
      handsOn: boolean,
      relaunch = false,
      replayed = false,
    ) =>
      Effect.gen(function* () {
        const agentRead = yield* Effect.exit(agentOf(message.conversationId));

        const lookup = Exit.isSuccess(agentRead)
          ? yield* placeForSend(sessionId, agentRead.value, handsOn)
          : ({
              kind: SEND_PLACE.FOUND,
              found: yield* machine.findPlace(userId, sessionId),
            } satisfies SendPlace);

        if (lookup.kind === SEND_PLACE.RETIRED) {
          return { outcome: SESSION_SEND_OUTCOME.RETIRED } as const;
        }

        const standing =
          lookup.kind === SEND_PLACE.FOUND ? Option.getOrUndefined(lookup.found) : undefined;

        const unreached = lookup.kind === SEND_PLACE.UNREACHED;

        const opening =
          !unreached &&
          standing === undefined &&
          handsOn &&
          Exit.isSuccess(agentRead) &&
          Option.isSome(yield* runnerLineWaitingSince(userId, agentRead.value.id));

        if (!unreached && standing === undefined && !opening) {
          return { outcome: SESSION_SEND_OUTCOME.RETIRED } as const;
        }

        const agent = yield* agentRead;

        if (standing !== undefined && standing.agentId !== agent.id) {
          return { outcome: SESSION_SEND_OUTCOME.RETIRED } as const;
        }

        const target = { userId, conversationId: agent.conversationId };

        const accepted = {
          outcome: SESSION_SEND_OUTCOME.ACCEPTED,
          sessionId,
          deliveryId: sent.line.uuid,
        } as const;

        const { conversationId } = agent;
        const turn = (yield* latestTurnsOfReached([conversationId])).get(conversationId);
        const turnRunning = turn?.status === TURN_STATUS.RUNNING;
        const restart = replayed || (yield* experimentsChanged(agent, turnRunning));

        if (replayed) yield* lostSessionMarked(agent);
        else if (restart) yield* recordAgentNativeSession(userId, agent.id, null);

        const restartLine = restart
          ? yield* openedLine(agent, sessionId, sent, true, true)
          : undefined;

        const handedAt = yield* Clock.currentTimeMillis;

        const handed = (path: HandoffPath) =>
          handoffCounted(agent, path, turnRunning, turn?.settledAt ?? null, handedAt);

        const queuedForDelivery = Effect.gen(function* () {
          const from = yield* queuedSessionOf(agent, layout, standing !== undefined || unreached);

          const opened =
            restartLine ??
            (yield* openedLine(
              agent,
              sessionId,
              sent,
              from.resume === undefined,
              from.replay === true,
            ));

          yield* queued(agent, ANY_LAUNCH, [opened.line], {
            files: [...sent.files, ...opened.files],
            handed: opened.handed,
          });

          return accepted;
        });

        const running = standing?.runner;

        if (standing !== undefined && running !== undefined) {
          const runnerPlace = placeOfHandle(running.handle);

          if (
            restart ||
            relaunch ||
            (standing.machine === AGENT_MACHINE.DEVICE &&
              pastWarmWindow(
                turnRunning,
                (yield* lastSettledTurnsOfReached([conversationId])).get(conversationId),
                handedAt,
              )) ||
            (yield* stopWritten(machine, running)) ||
            (yield* staleWarm(agent, layout, standing.machine, running.mark, turnRunning))
          ) {
            if (handsOn) {
              yield* letGo(standing, agent.id, running.handle);

              return yield* queuedForDelivery;
            }

            yield* machine.kill(running.handle);
            yield* relaunched(
              agent,
              sessionId,
              Effect.succeed({ place: runnerPlace, created: false }),
              runnerPlace.machine,
              true,
              layout,
              sent,
              restartLine,
              replayed,
            );
            yield* handed(SERVER_HANDOFF_PATH.RELAUNCHED);

            return accepted;
          }

          const reads = running.mark.linesRead === true;

          const [ahead, landed] = yield* Effect.all(
            [
              harness.ahead(agent),
              filesWritten(runnerPlace, sent).pipe(
                Effect.map(Option.some),
                Effect.catchIf(
                  (failure) => sandboxGone(failure) || sandboxEnding(failure),
                  () => Effect.succeedNone,
                ),
              ),
              signInRenewed(agent, runnerPlace).pipe(
                Effect.catch((failure) =>
                  Effect.logWarning(
                    `A ${HARNESS_SPEC[harness.harness].name} runner's sign-in was not renewed: ${keptFailureWords(failureWords(failure))}`,
                  ),
                ),
              ),
            ],
            { concurrency: "unbounded" },
          );

          const uploaded = Option.isSome(landed);

          const opened = yield* openedLine(
            agent,
            sessionId,
            messageMissed(
              sent,
              Option.getOrElse(landed, () => []),
            ),
            false,
          );

          const lines = [...ahead.lines, opened.line];

          const wrote =
            uploaded &&
            (reads
              ? yield* Effect.as(
                  queued(agent, running.mark.firstSequence, lines, {
                    files: sent.files,
                    handed: opened.handed,
                  }),
                  true,
                )
              : yield* machine.writeLine(running.handle, lines.map(line).join("")).pipe(
                  Effect.as(true),
                  Effect.catchIf(
                    (failure) => sandboxGone(failure) || sandboxEnding(failure),
                    () => Effect.succeed(false),
                  ),
                ));

          if (wrote) {
            if (!reads) yield* opened.taken;
            yield* afterResponse(
              `A ${HARNESS_SPEC[harness.harness].name} runner's credential renewal`,
              renewCredential(target, agent, runnerPlace).pipe(
                Effect.catch((failure) =>
                  Effect.logWarning(
                    `A ${HARNESS_SPEC[harness.harness].name} runner's credential was not renewed: ${keptFailureWords(failureWords(failure))}`,
                  ),
                ),
                Effect.annotateLogs(runningLogId(runnerPlace.running)),
              ),
            );
            yield* handed(SERVER_HANDOFF_PATH.WARM);

            return accepted;
          }
        }

        if (handsOn || standing === undefined) return yield* queuedForDelivery;
        const wasUp = standing.running !== undefined;
        yield* relaunched(
          agent,
          sessionId,
          machine.resume(standing, agent),
          standing.machine,
          wasUp,
          layout,
          sent,
          restartLine,
          replayed,
        );
        yield* handed(wasUp ? SERVER_HANDOFF_PATH.RELAUNCHED : SERVER_HANDOFF_PATH.RESUMED);

        return accepted;
      }).pipe(Effect.withSpan("web/runnerSend", { attributes: { harness: harness.harness } }));

    const cancelHolding = (sessionId: string, turnId: string, agent: Agent) =>
      Effect.gen(function* () {
        const found = yield* machine.findPlace(userId, sessionId);

        if (Option.isNone(found) || found.value.agentId !== agent.id) {
          return { outcome: SESSION_CANCEL_OUTCOME.NO_ACTIVE_TURN } as const;
        }

        const { conversationId } = agent;
        const turn = (yield* latestTurnsOfReached([conversationId])).get(conversationId);

        if (turn?.id !== turnId || !RUNNING_TURN_STATUSES.has(turn.status)) {
          return { outcome: SESSION_CANCEL_OUTCOME.NO_ACTIVE_TURN } as const;
        }

        const live = found.value.runner;

        if (live === undefined) return { outcome: SESSION_CANCEL_OUTCOME.ACCEPTED } as const;
        yield* delivered(agent, live, [stopLine(live.mark.firstSequence)]).pipe(
          Effect.catchIf(sandboxGone, () => Effect.void),
        );

        return {
          outcome: SESSION_CANCEL_OUTCOME.ACCEPTED,
          launch: live.mark.firstSequence,
        } as const;
      });

    const forcedStop = (
      sessionId: string,
      turnId: string,
      agent: Agent,
      launch: number | undefined,
    ) =>
      Effect.andThen(
        Effect.sleep(CODER.STOP_CONFIRM),
        holdingRunner(
          agent.id,
          Effect.gen(function* () {
            const { conversationId } = agent;
            const turn = (yield* latestTurnsOfReached([conversationId])).get(conversationId);

            if (turn?.id !== turnId || !RUNNING_TURN_STATUSES.has(turn.status)) return;

            if (turn.cancelRequestedAt === null) return;
            const found = yield* machine.findPlace(userId, sessionId);

            const live =
              Option.isSome(found) && found.value.agentId === agent.id
                ? found.value.runner
                : undefined;

            if (Option.isSome(found) && live !== undefined && live.mark.firstSequence === launch) {
              yield* Effect.logWarning(
                `A ${HARNESS_SPEC[harness.harness].name} runner did not end its turn on a Stop, and was ended`,
              );
              yield* letGo(found.value, agent.id, live.handle);
            }

            const writer = yield* storeWriter({ tools: CODER_TOOL_SET });
            const now = yield* Clock.currentTimeMillis;
            yield* settleRunnerLostTurns(writer, conversationId, now, undefined, new Set([turnId]));
          }),
        ),
      );

    const haltHolding = (
      sessionId: string,
      conversationId: string,
      bearer: typeof HALT_BEARER.KEEP | undefined,
    ) =>
      Effect.gen(function* () {
        const found = yield* foundAwake(machine, userId, sessionId);

        if (Option.isNone(found)) return;
        const agent = yield* agentOf(conversationId);

        if (found.value.agentId !== agent.id) return;
        const live = found.value.runner;

        if (live === undefined) return;
        const { handle } = live;
        yield* delivered(agent, live, [stopLine(live.mark.firstSequence)]);
        const exited = machine.runnerExit(handle, CODER.RUNNER_HALT);
        const stopped = yield* exited;

        if (stopped === null) {
          yield* machine.kill(handle);
          yield* exited;
        }

        if (bearer !== HALT_BEARER.KEEP) yield* recordAgentRunnerToken(userId, agent.id, null);
        yield* machine.recordRunner(recordOf(found.value, userId, agent.id), {
          kind: RUNNER_RECORD.NONE,
        });
      });

    const retuneHolding = (sessionId: string, conversationId: string) =>
      Effect.gen(function* () {
        const found = yield* machine.findPlace(userId, sessionId);

        if (Option.isNone(found)) return RUNNER_CHOICE.NOT_LIVE;
        const agent = yield* agentOf(conversationId);

        if (found.value.agentId !== agent.id) return RUNNER_CHOICE.NOT_LIVE;
        const live = found.value.runner;

        if (live === undefined) return RUNNER_CHOICE.NOT_LIVE;
        const ahead = yield* harness.ahead(agent);
        const model = ahead.lines.filter((each) => each.type === INPUT_LINE.MODEL);

        if (model.length === 0) return RUNNER_CHOICE.NOT_LIVE;
        yield* delivered(agent, live, model);

        return RUNNER_CHOICE.WRITTEN;
      });

    const answerHolding = (sessionId: string, conversationId: string, line: ApprovalLine) =>
      Effect.gen(function* () {
        const found = yield* machine.findPlace(userId, sessionId);

        if (Option.isNone(found)) return RUNNER_ANSWER.NOT_LIVE;
        const agent = yield* agentOf(conversationId);
        const live = found.value.runner;

        if (found.value.agentId !== agent.id || live === undefined) return RUNNER_ANSWER.NOT_LIVE;

        return yield* delivered(agent, live, [line]).pipe(
          Effect.as(RUNNER_ANSWER.WRITTEN),
          Effect.catchIf(sandboxGone, () => Effect.succeed(RUNNER_ANSWER.NOT_LIVE)),
        );
      });

    const launchedWithoutMessage = (
      sessionId: string,
      agent: Agent,
      standing?: Option.Option<FoundPlace>,
    ) =>
      Effect.gen(function* () {
        const found = standing ?? (yield* machine.findPlace(userId, sessionId));

        if (Option.isNone(found) || found.value.agentId !== agent.id) return undefined;

        if (found.value.runner !== undefined) return undefined;
        const layout = yield* machine.layout(agent);

        if (!layout.linesRead) return undefined;
        const wasUp = found.value.running !== undefined;

        const resumed = yield* relaunched(
          agent,
          sessionId,
          machine.resume(found.value, agent),
          found.value.machine,
          wasUp,
          layout,
          undefined,
        ).pipe(Effect.retry(RESUME_WHILE_ENDING));

        if (resumed.created) return SERVER_HANDOFF_PATH.FRESH;

        return wasUp ? SERVER_HANDOFF_PATH.RELAUNCHED : SERVER_HANDOFF_PATH.RESUMED;
      });

    const openedForWaiting = (sessionId: string, agent: Agent) =>
      Effect.gen(function* () {
        const layout = yield* machine.layout(agent);

        if (!layout.linesRead) return false;
        yield* openedPlace(
          agent,
          sessionId,
          layout,
          undefined,
          yield* harness.launch(agent, layout),
        );

        return true;
      });

    const revokeBeforePickupRetry = (agent: Agent) =>
      holdingAgentLines(
        agent.id,
        Effect.gen(function* () {
          const routing = yield* readAgentRouting(userId, agent.id);
          const bearer = Option.isSome(routing) ? routing.value.runnerTokenHash : null;
          yield* recordAgentRunnerToken(userId, agent.id, null);

          const waiting = yield* runnerLineWaitingSince(userId, agent.id);

          if (Option.isSome(waiting) && !(yield* turnRunningIn(agent.conversationId))) {
            return Option.some(bearer);
          }

          if (bearer !== null) yield* restoreAgentRunnerToken(userId, agent.id, bearer);

          return Option.none();
        }),
      );

    const deliveredHolding = (sessionId: string, delivered: Agent) =>
      Effect.gen(function* () {
        const waiting = yield* runnerLineWaitingSince(userId, delivered.id);

        if (Option.isNone(waiting)) return TURN_HANDOVER.HANDED;
        const read = yield* readAgentOfConversation(userId, delivered.conversationId);

        if (Option.isNone(read)) return TURN_HANDOVER.UNREACHED;
        const agent = read.value;
        const found = yield* machine.findPlace(userId, sessionId);

        const checkPickup =
          harness.harness === RUNNER_HARNESS.GEMINI && agent.machine === AGENT_MACHINE.VERCEL;

        if (Option.isNone(found)) {
          const opened = yield* openedForWaiting(sessionId, agent);

          if (opened && checkPickup) return TURN_HANDOVER.AWAITED;

          return yield* launchedHandover(agent);
        }

        const runner = found.value.agentId === agent.id ? found.value.runner : undefined;

        if (runner !== undefined) {
          const changedMode = onAnotherMode(runner.mark, agent);

          if (changedMode) {
            if (yield* turnRunningIn(agent.conversationId)) return TURN_HANDOVER.AWAITED;
          } else {
            const waited = (yield* Clock.currentTimeMillis) - waiting.value.getTime();

            if (waited < Duration.toMillis(TURN_DELIVERY.TAKE_GRACE)) return TURN_HANDOVER.AWAITED;
          }

          const retired =
            checkPickup && !changedMode ? yield* revokeBeforePickupRetry(agent) : Option.some(null);

          if (Option.isNone(retired)) return TURN_HANDOVER.AWAITED;
          const bearer = retired.value;

          yield* letGo(found.value, agent.id, runner.handle).pipe(
            Effect.onError(() =>
              bearer === null
                ? Effect.void
                : restoreAgentRunnerToken(userId, agent.id, bearer).pipe(
                    Effect.tapError(logStoreFailure),
                    Effect.ignore,
                  ),
            ),
          );

          if (!changedMode) {
            yield* Effect.logWarning(
              `A ${HARNESS_SPEC[harness.harness].name} runner left its line untaken past its grace and was stopped`,
            );
          }
        }

        const path = yield* launchedWithoutMessage(sessionId, agent);

        if (path !== undefined) {
          yield* handoffCounted(agent, path, false, null, yield* Clock.currentTimeMillis);

          if (checkPickup && runner === undefined) return TURN_HANDOVER.AWAITED;
        }

        return yield* launchedHandover(agent);
      });

    const launchedHandover = (agent: Agent) =>
      Effect.map(readAgentOfConversation(userId, agent.conversationId), (now) =>
        Option.isSome(now) && permissionModeOf(now.value) !== permissionModeOf(agent)
          ? TURN_HANDOVER.AWAITED
          : TURN_HANDOVER.HANDED,
      );

    const warmHolding = (sessionId: string, agent: Agent) =>
      Effect.gen(function* () {
        const { conversationId } = agent;
        const turn = (yield* latestTurnsOfReached([conversationId])).get(conversationId);

        if (turn?.status === TURN_STATUS.RUNNING) return;
        const found = yield* foundAwake(machine, userId, sessionId);

        if (Option.isNone(found) || found.value.agentId !== agent.id) return;

        if (found.value.machine === AGENT_MACHINE.VERCEL && found.value.running !== undefined) {
          yield* onSessionSandbox(sessionId, touchAgentSandbox(found.value.name));
        }

        const live = found.value.runner;

        if (live !== undefined) {
          return yield* deliveredTo(machine, userId, agent.id, live, [{ type: INPUT_LINE.WARM }]);
        }

        if ((yield* resumedSessionOf(agent, yield* machine.layout(agent), false)).replay) return;
        yield* launchedWithoutMessage(sessionId, agent, found);
      });

    const launchFailed =
      (agent: Agent, sessionId: string) => (failure: { readonly _tag: string }) =>
        Effect.gen(function* () {
          const words = keptFailureWords(failureWords(failure));

          const refused = refusedLineEnd({
            status: failedStatus(failure),
            ...launchRefusalsOf(failure),
          })?.refused;

          const turnFailure =
            refused?.failure === TURN_FAILURE.PLAN_LIMIT
              ? TURN_FAILURE.PLAN_LIMIT
              : sandboxFailed(failure)
                ? TURN_FAILURE.SANDBOX
                : TURN_FAILURE.MODEL;

          yield* agentFailureSaid(
            `A ${HARNESS_SPEC[harness.harness].name} launch failed on a turn's delivery: ${words}`,
            failureKind(failure),
            !namedOutcome(failure),
            turnFailure,
          );
          const writer = yield* storeWriter({ tools: CODER_TOOL_SET });

          const detail =
            refused !== undefined
              ? refused.failureDetail
              : failure instanceof CheckoutRefused
                ? words
                : failure instanceof LaunchRefused
                  ? `${REPOSITORY_REFUSAL.SANDBOX_UNAVAILABLE}: ${failure.reason}`
                  : isRefusedForGood(failure)
                    ? `${REPOSITORY_REFUSAL.SANDBOX_REFUSED} ${words}`
                    : `${REPOSITORY_REFUSAL.SANDBOX_UNAVAILABLE} ${words}`;

          yield* settleRunnerLostTurns(
            writer,
            agent.conversationId,
            yield* Clock.currentTimeMillis,
            detail,
            undefined,
            turnFailure,
          );
        }).pipe(
          Effect.catchCause((cause) =>
            Effect.logWarning(`A failed launch's turn was not written: ${causeKind(cause)}`),
          ),
          Effect.annotateLogs(agentLogIds(agent, sessionId)),
        );

    const launchRetriesLeft = (agent: Agent, failure: { readonly _tag: string }) =>
      Effect.gen(function* () {
        if (!mayTakeAgain(failure)) return false;
        const waiting = yield* runnerLineWaitingSince(userId, agent.id);

        if (Option.isNone(waiting)) return true;
        const waited = (yield* Clock.currentTimeMillis) - waiting.value.getTime();

        return waited < Duration.toMillis(launchRetriesFor(agent, failure));
      }).pipe(Effect.orElseSucceed(() => true));

    const settledIfDeviceAway = <E>(agent: Agent, failure: E) =>
      agent.machine !== AGENT_MACHINE.DEVICE
        ? Effect.fail(failure)
        : Effect.flatMap(reconciledBeforeWrite(agent), (settled) =>
            settled.length > 0 ? Effect.succeed(TURN_HANDOVER.FAILED) : Effect.fail(failure),
          );

    const heldForDevice = (agent: Agent, failure: { readonly _tag: string }) =>
      Effect.gen(function* () {
        if (launchRefusalsOf(failure).runtimeRefusal !== RUNTIME_REFUSAL.DEVICE_AWAY) return false;
        const writer = yield* storeWriter({ tools: CODER_TOOL_SET });

        const held = yield* writer.holdQueuedTurnsForDevice({
          userId,
          conversationId: agent.conversationId,
        });

        return Result.isSuccess(held) && held.success.length > 0;
      });

    const heldForReset = (agent: Agent, failure: { readonly _tag: string }) =>
      Effect.gen(function* () {
        if (
          !(failure instanceof LaunchRefused) ||
          failure.planRefusal !== PLAN_REFUSAL.LIMIT_REACHED ||
          failure.planResetsAt === undefined
        ) {
          return false;
        }

        const writer = yield* storeWriter({ tools: CODER_TOOL_SET });

        const held = yield* writer.holdQueuedTurns(
          { userId, conversationId: agent.conversationId },
          new Date(failure.planResetsAt),
          Duration.toMillis(TURN_DELIVERY.WAITED_PICKUP_WITHIN),
          failure.planCapped === true,
        );

        return Result.isSuccess(held) && held.success.length > 0;
      });

    const sentTo = (agent: Agent, sessionId: string, message: SessionMessage<Turn>) =>
      Effect.gen(function* () {
        const layout = yield* machine.layout(agent);
        const sent = messageLine(message, layout);
        const handsOn = layout.linesRead;

        const handed = yield* handsOn
          ? holdingRunnerIfFree(agent.id, sendHolding(sessionId, message, layout, sent, handsOn))
          : Effect.map(
              holdingRunner(
                agent.id,
                sendHolding(sessionId, message, layout, sent, handsOn),
                CODER.RUNNER_LEASE.SEND_WAIT,
              ),
              Option.some,
            );

        if (Option.isSome(handed)) return handed.value;
        const lookup = yield* placeForSend(sessionId, agent, handsOn);

        if (lookup.kind === SEND_PLACE.RETIRED) {
          return { outcome: SESSION_SEND_OUTCOME.RETIRED } as const;
        }

        const found = lookup.kind === SEND_PLACE.FOUND ? lookup.found : Option.none<FoundPlace>();
        const unreached = lookup.kind === SEND_PLACE.UNREACHED;

        if (Option.isSome(found) && found.value.agentId !== agent.id) {
          return { outcome: SESSION_SEND_OUTCOME.RETIRED } as const;
        }

        const recorded = Option.isSome(found) ? found.value.runner : undefined;

        const waitsForFiles =
          sent.files.length > 0 &&
          (recorded !== undefined ||
            Option.exists(
              yield* readAgentRouting(userId, agent.id),
              (routing) => routing.runnerTokenHash !== null,
            ));

        if ((recorded !== undefined && onAnotherMode(recorded.mark, agent)) || waitsForFiles) {
          return yield* holdingRunner(
            agent.id,
            sendHolding(sessionId, message, layout, sent, handsOn),
            CODER.RUNNER_LEASE.SEND_WAIT,
          );
        }

        const ahead = yield* harness.ahead(agent);

        const from =
          recorded === undefined
            ? yield* queuedSessionOf(agent, layout, Option.isSome(found) || unreached)
            : undefined;

        const opened = yield* openedLine(
          agent,
          sessionId,
          sent,
          from !== undefined && from.resume === undefined,
          from?.replay === true,
        );

        const carried = { files: [...sent.files, ...opened.files], handed: opened.handed };
        yield* recorded === undefined
          ? queued(agent, ANY_LAUNCH, [opened.line], carried)
          : queued(agent, recorded.mark.firstSequence, [...ahead.lines, opened.line], carried);

        return {
          outcome: SESSION_SEND_OUTCOME.ACCEPTED,
          sessionId,
          deliveryId: sent.line.uuid,
        } as const;
      });

    const recordClaimed = (agent: Agent, sessionId: string) =>
      Effect.gen(function* () {
        const target = { userId: agent.userId, conversationId: agent.conversationId };
        const now = yield* Clock.currentTimeMillis;

        if (yield* claimRuntimeSession(target, sessionId, new Date(now))) return sessionId;

        return yield* recordedRuntimeSession(target);
      });

    const deferredTo = (
      agent: Agent,
      recorded: string | undefined,
      message: SessionMessage<Turn>,
    ) =>
      Effect.gen(function* () {
        yield* Effect.logInfo("a native session found its record held by a later session");

        const unavailable = {
          outcome: SESSION_SEND_OUTCOME.FAILED,
          status: FAILED_STATUS.UNAVAILABLE,
        } as const;

        if (recorded === undefined) return unavailable;
        const sent = yield* sentTo(agent, recorded, message);

        return sent.outcome === SESSION_SEND_OUTCOME.ACCEPTED
          ? ({ outcome: SESSION_SEND_OUTCOME.ACCEPTED, sessionId: recorded } as const)
          : unavailable;
      });

    const sessions: NativeSessions<Turn> = {
      open: (message) =>
        Effect.gen(function* () {
          const agent = yield* agentOf(message.conversationId);

          const sessionId = sessionIdOf(
            NATIVE_SESSION_PREFIX[harness.harness],
            yield* Clock.currentTimeMillis,
          );

          return yield* Effect.gen(function* () {
            const layout = yield* machine.layout(agent);
            const credential = yield* harness.launch(agent, layout);
            const recorded = yield* recordClaimed(agent, sessionId);

            if (recorded !== sessionId) return yield* deferredTo(agent, recorded, message);
            const first = messageLine(message, layout);

            if (layout.linesRead) {
              const replayed = yield* movedSinceSession(agent);
              const opened = yield* openedLine(agent, sessionId, first, true, replayed);
              yield* queued(agent, ANY_LAUNCH, [opened.line], {
                files: [...first.files, ...opened.files],
                handed: opened.handed,
              });
            } else {
              yield* holdingRunner(
                agent.id,
                openedPlace(agent, sessionId, layout, first, credential),
                CODER.RUNNER_LEASE.SEND_WAIT,
              );
            }

            return { outcome: SESSION_SEND_OUTCOME.ACCEPTED, sessionId } as const;
          }).pipe(Effect.catch(failed("open")), Effect.annotateLogs(agentLogIds(agent, sessionId)));
        }).pipe(
          Effect.catch(failed("open")),
          Effect.annotateLogs(agentLogIds({ conversationId: message.conversationId })),
          Effect.provideContext(context),
        ),

      boot: (conversationId) =>
        Effect.gen(function* () {
          const agent = yield* agentOf(conversationId);

          const sessionId = sessionIdOf(
            NATIVE_SESSION_PREFIX[harness.harness],
            yield* Clock.currentTimeMillis,
          );

          return yield* Effect.gen(function* () {
            const layout = yield* machine.layout(agent);
            const credential = yield* harness.launch(agent, layout);
            const recorded = yield* recordClaimed(agent, sessionId);

            if (recorded !== sessionId) {
              return {
                outcome: SESSION_SEND_OUTCOME.FAILED,
                status: FAILED_STATUS.UNAVAILABLE,
              } as const;
            }

            const up = holdingRunner(
              agent.id,
              openedPlace(agent, sessionId, layout, undefined, credential),
              CODER.RUNNER_LEASE.SEND_WAIT,
            ).pipe(
              Effect.as(layout.linesRead ? MACHINE_UP.READY : MACHINE_UP.AWAITS_HOST),
              Effect.catch((failure) =>
                Effect.as(
                  agentFailureSaid(
                    `A ${HARNESS_SPEC[harness.harness].name} boot failed: ${keptFailureWords(failureWords(failure))}`,
                    failureKind(failure),
                    !namedOutcome(failure),
                  ),
                  bootFailureOf(failure),
                ),
              ),
              Effect.annotateLogs(agentLogIds(agent, sessionId)),
              Effect.provideContext(context),
            );

            return { outcome: SESSION_SEND_OUTCOME.ACCEPTED, sessionId, up } as const;
          }).pipe(Effect.catch(failed("boot")), Effect.annotateLogs(agentLogIds(agent, sessionId)));
        }).pipe(
          Effect.catch(failed("boot")),
          Effect.annotateLogs(agentLogIds({ conversationId })),
          Effect.provideContext(context),
        ),

      send: (sessionId, message) =>
        Effect.gen(function* () {
          const after = yield* Effect.serviceOption(AfterResponse);

          return yield* Effect.gen(function* () {
            const agent = yield* agentOf(message.conversationId);

            return yield* sentTo(agent, sessionId, message).pipe(
              Effect.catch(failed("send")),
              Effect.annotateLogs(agentLogIds(agent, sessionId)),
            );
          }).pipe(
            Effect.catch(failed("send")),
            Effect.annotateLogs(agentLogIds({ conversationId: message.conversationId }, sessionId)),
            Effect.provideContext(
              Option.isSome(after) ? Context.add(context, AfterResponse, after.value) : context,
            ),
          );
        }),

      retry: (sessionId, message, replayed = false) =>
        Effect.gen(function* () {
          const after = yield* Effect.serviceOption(AfterResponse);

          return yield* Effect.gen(function* () {
            const agent = yield* agentOf(message.conversationId);
            const layout = yield* machine.layout(agent);
            const first = messageLine(message, layout);
            const sent = { ...first, line: { ...first.line, resent: true } };

            return yield* holdingRunner(
              agent.id,
              Effect.andThen(
                layout.linesRead
                  ? requeueRunnerLine(userId, agent.id, sent.line.uuid)
                  : Effect.void,
                sendHolding(sessionId, message, layout, sent, false, true, replayed),
              ),
              CODER.RUNNER_LEASE.SEND_WAIT,
            ).pipe(
              Effect.catch(failed("retry")),
              Effect.annotateLogs(agentLogIds(agent, sessionId)),
            );
          }).pipe(
            Effect.catch(failed("retry")),
            Effect.annotateLogs(agentLogIds({ conversationId: message.conversationId }, sessionId)),
            Effect.provideContext(
              Option.isSome(after) ? Context.add(context, AfterResponse, after.value) : context,
            ),
          );
        }),

      cancel: (sessionId, turnId) =>
        Effect.gen(function* () {
          const after = yield* Effect.serviceOption(AfterResponse);

          return yield* Effect.gen(function* () {
            const found = yield* machine.findPlace(userId, sessionId);
            const agentId = Option.isSome(found) ? found.value.agentId : undefined;
            const agent = agentId === undefined ? Option.none() : yield* readAgent(userId, agentId);

            if (Option.isNone(agent)) {
              return { outcome: SESSION_CANCEL_OUTCOME.NO_ACTIVE_TURN } as const;
            }

            const canceled = yield* holdingRunner(
              agent.value.id,
              cancelHolding(sessionId, turnId, agent.value),
            );

            if (canceled.outcome !== SESSION_CANCEL_OUTCOME.ACCEPTED || Option.isNone(after)) {
              return { outcome: canceled.outcome } as const;
            }

            const launch = "launch" in canceled ? canceled.launch : undefined;
            yield* afterResponse(
              `A ${HARNESS_SPEC[harness.harness].name} Stop's force`,
              forcedStop(sessionId, turnId, agent.value, launch).pipe(
                Effect.annotateLogs(agentLogIds(agent.value, sessionId)),
              ),
            );

            return { outcome: canceled.outcome } as const;
          }).pipe(
            Effect.catch(unavailable("cancel")),
            Effect.annotateLogs(agentLogIds({}, sessionId)),
            Effect.provideContext(
              Option.isSome(after) ? Context.add(context, AfterResponse, after.value) : context,
            ),
          );
        }),

      reset: (sessionId) =>
        Effect.gen(function* () {
          const found = yield* machine.findPlace(userId, sessionId);

          if (Option.isNone(found) || !(yield* ownsPlace(found.value))) {
            return { outcome: SESSION_RESET_OUTCOME.NO_ACTIVE_SESSION } as const;
          }

          const { agentId } = found.value;

          const discard = Effect.gen(function* () {
            const latest = yield* machine.findPlace(userId, sessionId);

            if (Option.isNone(latest) || !(yield* ownsPlace(latest.value))) {
              return { outcome: SESSION_RESET_OUTCOME.NO_ACTIVE_SESSION } as const;
            }

            if (agentId !== undefined) yield* recordAgentRunnerToken(userId, agentId, null);
            yield* machine.discard(latest.value);

            return { outcome: SESSION_RESET_OUTCOME.RESET } as const;
          });

          return agentId === undefined
            ? yield* discard
            : yield* holdingRunner(agentId, discard, CODER.RUNNER_LEASE.SEND_WAIT);
        }).pipe(
          Effect.catch(unavailable("reset")),
          Effect.annotateLogs(agentLogIds({}, sessionId)),
          Effect.provideContext(context),
        ),

      halt: (sessionId, conversationId, bearer) =>
        Effect.gen(function* () {
          const { id } = yield* agentOf(conversationId);
          yield* holdingRunner(id, haltHolding(sessionId, conversationId, bearer));

          return true;
        }).pipe(
          Effect.catch((failure) =>
            Effect.as(
              Effect.logWarning(
                `A ${HARNESS_SPEC[harness.harness].name} halt failed: ${keptFailureWords(failureWords(failure))}`,
              ),
              false,
            ),
          ),
          Effect.annotateLogs(agentLogIds({ conversationId }, sessionId)),
          Effect.provideContext(context),
        ),

      deliverTurn: (sessionId, conversationId) =>
        Effect.gen(function* () {
          const agent = yield* agentOf(conversationId).pipe(
            Effect.map(Option.some),
            Effect.catchIf(
              (failure) => failure instanceof LaunchRefused,
              () => Effect.succeed(Option.none<Agent>()),
            ),
          );

          if (Option.isNone(agent)) return TURN_HANDOVER.UNREACHED;

          return yield* holdingRunnerIfFree(
            agent.value.id,
            deliveredHolding(sessionId, agent.value),
          ).pipe(
            Effect.map(Option.getOrElse((): TurnHandover => TURN_HANDOVER.BUSY)),
            Effect.catch((failure) =>
              Effect.flatMap(heldForDevice(agent.value, failure), (held) =>
                held
                  ? Effect.succeed(TURN_HANDOVER.WAITING)
                  : settledIfDeviceAway(agent.value, failure),
              ),
            ),
            Effect.catch((failure) =>
              Effect.flatMap(launchRetriesLeft(agent.value, failure), (left) =>
                left
                  ? Effect.fail(failure)
                  : Effect.flatMap(heldForReset(agent.value, failure), (held) =>
                      held
                        ? Effect.succeed(TURN_HANDOVER.WAITING)
                        : Effect.as(
                            launchFailed(agent.value, sessionId)(failure),
                            TURN_HANDOVER.FAILED,
                          ),
                    ),
              ),
            ),
            Effect.annotateLogs(agentLogIds(agent.value, sessionId)),
          );
        }).pipe(
          Effect.annotateLogs(agentLogIds({ conversationId }, sessionId)),
          Effect.provideContext(context),
        ),

      warm: (sessionId, conversationId) =>
        Effect.gen(function* () {
          const agent = yield* agentOf(conversationId);
          yield* afterResponse(
            `A ${HARNESS_SPEC[harness.harness].name} warm launch`,
            holdingRunnerIfFree(agent.id, warmHolding(sessionId, agent)).pipe(
              Effect.catch((failure) =>
                Effect.logWarning(
                  `A ${HARNESS_SPEC[harness.harness].name} warm launch failed: ${keptFailureWords(failureWords(failure))}`,
                ),
              ),
              Effect.annotateLogs(agentLogIds(agent, sessionId)),
            ),
          );
        }).pipe(
          Effect.catch((failure) =>
            Effect.logWarning(
              `A ${HARNESS_SPEC[harness.harness].name} warm call failed: ${keptFailureWords(failureWords(failure))}`,
            ),
          ),
          Effect.annotateLogs(agentLogIds({ conversationId }, sessionId)),
          Effect.provideContext(context),
        ),

      answer: (sessionId, conversationId, line) =>
        Effect.gen(function* () {
          const { id } = yield* agentOf(conversationId);

          return yield* holdingRunner(id, answerHolding(sessionId, conversationId, line));
        }).pipe(
          Effect.catch((failure) =>
            Effect.as(
              Effect.logWarning(
                `A ${HARNESS_SPEC[harness.harness].name} answer to an ask failed: ${keptFailureWords(failureWords(failure))}`,
              ),
              RUNNER_ANSWER.FAILED,
            ),
          ),
          Effect.annotateLogs(agentLogIds({ conversationId }, sessionId)),
          Effect.provideContext(context),
        ),

      retune: (sessionId, conversationId) =>
        Effect.gen(function* () {
          const { id } = yield* agentOf(conversationId);

          return yield* holdingRunner(id, retuneHolding(sessionId, conversationId));
        }).pipe(
          Effect.catch((failure) =>
            Effect.as(
              Effect.logWarning(
                `A ${HARNESS_SPEC[harness.harness].name} model change failed: ${keptFailureWords(failureWords(failure))}`,
              ),
              RUNNER_CHOICE.FAILED,
            ),
          ),
          Effect.annotateLogs(agentLogIds({ conversationId }, sessionId)),
          Effect.provideContext(context),
        ),
    };

    return sessions;
  });

export interface RunnerEnding {
  readonly target: ConversationTarget;
  readonly sessionId: string;
  readonly sequence: number;
  readonly reason?: RunnerEnd | undefined;
  readonly launch: number;
}

const runnerMayBeAtWork = (agentId: string) =>
  Effect.gen(function* () {
    const standing = yield* readNativeRunStanding(agentId);

    if (Option.isNone(standing)) return false;

    if (standing.value.endedAt === null) return true;

    return yield* hasOpenTurn(standing.value.conversationId);
  });

interface WarmRunner {
  readonly sessionId: string;
  readonly userId: string;
  readonly agentId: string;
  readonly running: string;
}

const retiredHolding = (machine: MachineLifecycle, retiring: WarmRunner) =>
  Effect.gen(function* () {
    if (yield* runnerMayBeAtWork(retiring.agentId)) return false;
    const found = yield* machine.findPlace(retiring.userId, retiring.sessionId);

    if (Option.isNone(found)) return false;
    const live = found.value.runner;

    if (live === undefined || live.handle.running !== retiring.running) return false;
    const retire: InputLine = { type: INPUT_LINE.RETIRE };
    yield* deliveredTo(machine, retiring.userId, retiring.agentId, live, [retire]);
    const { launch } = found.value;
    yield* machine.recordRunner(
      recordOf(found.value, retiring.userId, found.value.agentId ?? retiring.agentId),
      launch === undefined
        ? { kind: RUNNER_RECORD.NONE }
        : { kind: RUNNER_RECORD.LAUNCHED, mark: launch },
    );

    return true;
  });

const retireWarmRunner = Effect.fn("web/retireWarmRunner")(function* (retiring: WarmRunner) {
  const machine = yield* deploymentLifecycle;

  return yield* holdingRunner(retiring.agentId, retiredHolding(machine, retiring));
});

export interface UnheldSandbox {
  readonly userId: string;
  readonly agentId: string;
  readonly sessionId: string;
}

const STOP_HELD_BY = {
  ...AGENT_SANDBOX_BEAT_KIND,
  ...RUNNER_RETIRE_HOLD,
} as const;

type StopHeldBy = (typeof STOP_HELD_BY)[keyof typeof STOP_HELD_BY];

const stopDeclined = (sandboxName: string, heldBy: readonly StopHeldBy[]) =>
  Effect.logInfo(`a sandbox stop was declined: held by ${heldBy.join(", ")}`).pipe(
    Effect.annotateLogs({ sandbox: sandboxName }),
  );

const runnerRetiredIfIdle = (
  userId: string,
  agentId: string,
  token: (typeof IDLE_RUNNER_TOKEN)[keyof typeof IDLE_RUNNER_TOKEN],
  declined: (heldBy: readonly StopHeldBy[]) => Effect.Effect<void>,
) =>
  Effect.gen(function* () {
    const retirement = yield* retireIdleRunner(userId, agentId, token);

    if (!retirement.retired) {
      yield* declined([retirement.heldBy]);

      return Option.none<string | null>();
    }

    return Option.some(retirement.bearer);
  });

const putAwayHoldLogged = (sandboxName: string, now: Date, held: boolean) =>
  agentSandboxBeatsOf(sandboxName).pipe(
    Effect.flatMap((stored) => {
      const beatAgesMs: Partial<Record<AgentSandboxBeatKind, number>> = {};

      for (const each of stored) {
        const age = now.getTime() - each.beatAt.getTime();
        beatAgesMs[each.kind] = Math.min(beatAgesMs[each.kind] ?? age, age);
      }

      const ages = Object.entries(beatAgesMs)
        .map(([kind, age]) => `${kind} ${age} ms`)
        .join(", ");

      return Effect.logInfo(
        `a put-away's beats ${held ? "hold its sandbox up" : "hold nothing"}: newest beats ${ages || "none"}`,
      ).pipe(Effect.annotateLogs({ sandboxName, held, beatAgesMs }));
    }),
    Effect.catch((failure) =>
      Effect.logWarning(`a put-away's beats were not read: ${failure._tag}`),
    ),
  );

const keptForChat = (machine: MachineLifecycle, unheld: UnheldSandbox, sandboxName: string) =>
  Effect.gen(function* () {
    const now = new Date(yield* Clock.currentTimeMillis);

    if (!(yield* agentSandboxHeld(sandboxName, now, [AGENT_SANDBOX_BEAT_KIND.CHAT]))) return false;
    const after = yield* machine.findPlace(unheld.userId, unheld.sessionId);

    return (
      Option.isSome(after) && after.value.name === sandboxName && after.value.running !== undefined
    );
  }).pipe(Effect.orElseSucceed(() => false));

const stoppedHolding = (
  machine: MachineLifecycle,
  unheld: UnheldSandbox,
  beats?: readonly AgentSandboxBeatKind[],
  claimedSandboxName?: string,
) =>
  Effect.gen(function* () {
    const { userId, agentId, sessionId } = unheld;
    const found = yield* machine.findPlace(userId, sessionId);

    if (Option.isNone(found)) {
      if (claimedSandboxName !== undefined) {
        yield* recordedSessionSandboxPaused(sessionId, claimedSandboxName);
      }

      return false;
    }

    if (found.value.machine !== AGENT_MACHINE.VERCEL) return false;
    const { running, launch, runner } = found.value;

    if (running === undefined) {
      if (found.value.ended) {
        yield* recordedSessionSandboxPaused(sessionId, found.value.name);
      }

      return false;
    }

    const sandboxName = found.value.name;
    const recorded = yield* recordedSandboxName(sessionId);
    const now = new Date(yield* Clock.currentTimeMillis);

    const onHostVm = found.value.sandboxProvider === SANDBOX_PROVIDER.HOST;
    const holding = beats ?? (onHostVm ? undefined : WORK_BEATS);
    const freezes = runner !== undefined && found.value.pauseKeepsRunner === true;

    for (const held of new Set([sandboxName, recorded ?? sandboxName])) {
      const holds = yield* agentSandboxHeld(held, now, holding);
      yield* putAwayHoldLogged(held, now, holds);

      if (holds) {
        if (onHostVm) {
          yield* stopDeclined(sandboxName, yield* agentSandboxHolds(held, now, holding));
        }

        return false;
      }
    }

    const place = recordOf(found.value, userId, agentId);

    const stopped = yield* Effect.uninterruptibleMask((interruptible) =>
      Effect.gen(function* () {
        const retired = yield* runnerRetiredIfIdle(
          userId,
          agentId,
          freezes ? IDLE_RUNNER_TOKEN.KEPT : IDLE_RUNNER_TOKEN.CLEARED,
          (heldBy) => stopDeclined(sandboxName, heldBy),
        );

        if (Option.isNone(retired)) return false;
        const bearer = retired.value;

        if (freezes) {
          yield* interruptible(machine.stop(running));

          if (!(yield* runnerMayBeAtWork(agentId))) return true;

          yield* foundAwake(machine, userId, sessionId);

          return false;
        }

        const runnerRestored = Effect.andThen(
          runner === undefined
            ? Effect.void
            : machine
                .recordRunner(place, { kind: RUNNER_RECORD.RUNNING, runner })
                .pipe(Effect.tapError(logStoreFailureAmong), Effect.ignore),
          bearer === null
            ? Effect.void
            : restoreAgentRunnerToken(userId, agentId, bearer).pipe(
                Effect.tapError(logStoreFailure),
                Effect.ignore,
              ),
        );

        const killed = onHostVm ? undefined : runner;

        yield* interruptible(
          Effect.andThen(
            machine.recordRunner(
              place,
              launch === undefined
                ? { kind: RUNNER_RECORD.NONE }
                : { kind: RUNNER_RECORD.LAUNCHED, mark: launch },
            ),
            Effect.andThen(
              killed === undefined ? Effect.void : Effect.ignore(machine.kill(killed.handle)),
              machine.stop(running),
            ),
          ),
        ).pipe(Effect.onError(() => (killed === undefined ? runnerRestored : Effect.void)));

        if (!onHostVm || !(yield* keptForChat(machine, unheld, sandboxName))) return true;
        yield* runnerRestored;

        return false;
      }),
    );

    if (!stopped) return false;
    yield* recordedSandboxStopped(sandboxName);

    return true;
  });

export const sandboxStoppedIfUnheld = Effect.fn("web/sandboxStoppedIfUnheld")(function* (
  unheld: UnheldSandbox,
) {
  const machine = yield* deploymentLifecycle;

  return yield* holdingRunner(unheld.agentId, stoppedHolding(machine, unheld));
});

export const sandboxPutAwayClaimed = Effect.fn("web/sandboxPutAwayClaimed")(function* (
  unheld: UnheldSandbox & { readonly sandboxName?: string | undefined },
) {
  const machine = yield* deploymentLifecycle;

  return yield* stoppedHolding(machine, unheld, undefined, unheld.sandboxName);
});

const settledStopped = (sessionId: string) =>
  Effect.gen(function* () {
    const standing = yield* agentSandboxOf(yield* sessionPlacedSandbox(sessionId), sessionId);

    return ENDED_STATUSES.has(standing?.status);
  }).pipe(
    Effect.repeat({
      schedule: Schedule.spaced(CODER.RESUME_WHILE_ENDING.SPACING),
      times: CODER.RESUME_WHILE_ENDING.TRIES,
      until: (stopped) => stopped,
    }),
    Effect.orElseSucceed(() => false),
  );

export interface ResizedSandbox extends UnheldSandbox {
  readonly conversationId: string;
}

export const sandboxStoppedForSize = Effect.fn("web/sandboxStoppedForSize")(function* (
  resized: ResizedSandbox,
  size: SandboxResized,
) {
  const machine = yield* deploymentLifecycle;

  const target: ConversationTarget = {
    userId: resized.userId,
    conversationId: resized.conversationId,
  };

  return yield* holdingRunner(
    resized.agentId,
    Effect.gen(function* () {
      if (!(yield* stoppedHolding(machine, resized, WORK_BEATS))) return false;

      if (yield* settledStopped(resized.sessionId)) {
        const handed = yield* readNativeTurnHanded(target);
        yield* recordNativeTurnHanded(target, { ...handed, resized: size });
      }

      return true;
    }),
  );
});

export const sandboxLetGo = (sessionId: string) =>
  afterResponse(
    "a sandbox let go",
    Effect.gen(function* () {
      const sandboxName = yield* recordedSandboxName(sessionId);

      if (sandboxName === undefined) return;
      const row = yield* agentSandboxRelease(sandboxName);

      if (Option.isNone(row)) return;
      const { userId, agentId } = row.value;
      yield* sandboxStoppedIfUnheld({ userId, agentId, sessionId });
    }),
  );

export const RUNNER_ENDED = {
  LEFT: "left",
  STALE: "stale",
  LINES_WAITING: "lines_waiting",
} as const;

export const runnerEnded = Effect.fn("web/runnerEnded")(function* (ending: RunnerEnding) {
  const machine = yield* deploymentLifecycle;
  const found = yield* machine.findPlace(ending.target.userId, ending.sessionId);

  if (Option.isNone(found)) return RUNNER_ENDED.STALE;
  const { agentId } = found.value;

  if (agentId === undefined) return yield* leftAtEnd(machine, ending);
  const unheld = { userId: ending.target.userId, agentId, sessionId: ending.sessionId };

  return yield* holdingRunner(
    agentId,
    Effect.tap(leftAtEnd(machine, ending), (left) =>
      left === RUNNER_ENDED.LEFT ? stoppedHolding(machine, unheld) : Effect.void,
    ),
  );
});

const keptWarmForMember = Effect.fn("web/keptWarmForMember")(function* (
  target: ConversationTarget,
  sessionId: string,
  agentId: string,
  sandboxName: string,
) {
  const agent = yield* readAgent(target.userId, agentId);

  if (Option.isNone(agent) || agent.value.kind !== AGENT_KIND.MANAGER) return false;

  const turn = (yield* latestTurnsOf(target.userId, [target.conversationId])).get(
    target.conversationId,
  );

  if (turn === undefined || RUNNING_TURN_STATUSES.has(turn.status)) return false;

  const human = yield* turnTookMemberLine(
    { userId: target.userId, agentId, conversationId: target.conversationId },
    turn.id,
  );

  if (!human) return false;
  const now = yield* Clock.currentTimeMillis;

  const kept = Effect.gen(function* () {
    const sandbox = yield* Sandbox;
    yield* sandbox.touch(sandboxName, { until: now + Duration.toMillis(CODER.MANAGER_WARM) });
    yield* recordAgentSandboxUse({ sandboxName, at: new Date(now), writtenBefore: new Date(now) });
  });

  return yield* onSessionSandbox(sessionId, kept).pipe(
    Effect.as(true),
    Effect.catch((failure) =>
      Effect.as(Effect.logWarning(`a Manager's sandbox was not kept warm: ${failure._tag}`), false),
    ),
  );
});

export const runnerIdled = Effect.fn("web/runnerIdled")(function* (
  idle: Pick<RunnerEnding, "target" | "sessionId" | "sequence">,
) {
  const machine = yield* deploymentLifecycle;
  const found = yield* machine.findPlace(idle.target.userId, idle.sessionId);

  if (Option.isNone(found)) return false;
  const { agentId, launch, running } = found.value;

  if (agentId === undefined || running === undefined) return false;

  if (launch !== undefined && idle.sequence < launch.firstSequence) return false;

  if (found.value.machine === AGENT_MACHINE.VERCEL) {
    if (yield* keptWarmForMember(idle.target, idle.sessionId, agentId, found.value.name))
      return false;

    return yield* sandboxStoppedIfUnheld({
      userId: idle.target.userId,
      agentId,
      sessionId: idle.sessionId,
    });
  }

  if (!(yield* deviceAgentAwaitsUpdate(idle.target.userId, agentId))) return false;

  return yield* retireWarmRunner({
    sessionId: idle.sessionId,
    userId: idle.target.userId,
    agentId,
    running: running.running,
  });
});

const leftAtEnd = Effect.fn("web/leftAtEnd")(function* (
  machine: MachineLifecycle,
  ending: RunnerEnding,
) {
  const found = yield* machine.findPlace(ending.target.userId, ending.sessionId);

  if (Option.isNone(found)) return RUNNER_ENDED.STALE;
  const { launch, running, agentId } = found.value;

  if (agentId !== undefined && ending.launch !== (yield* runnerLaunchOf(agentId))) {
    return RUNNER_ENDED.STALE;
  }

  if (running === undefined) return RUNNER_ENDED.STALE;

  if (launch?.linesRead === true && agentId !== undefined) {
    const place = recordOf(found.value, ending.target.userId, agentId);
    yield* machine.recordRunner(place, { kind: RUNNER_RECORD.LAUNCHED, mark: launch });
  }

  if (
    launch?.linesRead === true &&
    agentId !== undefined &&
    Option.isSome(yield* runnerLineWaitingSince(ending.target.userId, agentId))
  ) {
    return RUNNER_ENDED.LINES_WAITING;
  }

  return RUNNER_ENDED.LEFT;
});
