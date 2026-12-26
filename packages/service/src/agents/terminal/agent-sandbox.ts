import type { DatabaseServices } from "@repo/database/core/query";
import {
  type Agent,
  hasRepository,
  readAgent,
  readAgentStarter,
} from "@repo/database/models/agent-store";
import { AGENT_MACHINE } from "@repo/features/agent-wire";
import type { ListeningPortsAnswer } from "@repo/features/listening-ports-wire";
import {
  SANDBOX_STATE,
  type SandboxState,
  type TerminalSummary,
  type TerminalsAnswer,
} from "@repo/features/terminal-wire";
import {
  type ListedSandbox,
  SANDBOX_GIT_CREDENTIAL,
  Sandbox,
  type SandboxError,
  type SandboxRegistry,
  type SandboxRunning,
  type SandboxService,
  SandboxUnavailable,
} from "@repo/sandbox";
import { Context, Duration, Effect, Layer, Option, Redacted, Result, Schema } from "effect";
import { HostedEnvironment } from "../../environment.js";
import { FAN_OUT } from "../../fan-out.js";
import { afterResponse } from "../../http/after-response.js";
import { cloudRunActionsOf } from "../agent-run-actions.js";
import {
  agentSandboxOf,
  openAgentSandboxPromptly,
  recordedSandbox,
  recordedSandboxName,
  reopenedOf,
  snapshotTakingStands,
  withNoSnapshotTaking,
} from "../agent-sandbox-open.js";
import { AgentImage, type AgentImageService } from "../coder-host/agent-image.js";
import {
  type GitHubCredentialFile,
  githubCredentialSetup,
  githubHeaderFiles,
  type RepositoryCredential,
} from "../github-credential.js";
import { droppedPortProxy, heldPortProxy, sessionRouteLock } from "../held-port-proxy.js";
import { listedState, SANDBOX_KNOWN } from "../machine/sandbox-state.js";
import { agentCwdOf, foldersOfSession } from "../repository-folder.js";
import { boxGitCredential } from "../sandbox-git-credential-token.js";
import { githubSetupRan } from "../sandbox-github-setup.js";
import { sessionPlacedSandbox } from "../sandbox-placement.js";
import type { PortProxy, PortProxyRefused } from "../sandbox-port-proxy.js";
import { recordedTerminalEnded, recordedTerminalOpened } from "../sandbox-use.js";
import { workspaceEnvironmentOf } from "../workspace-environment.js";
import { listeningPortsOf, readSocketTables } from "./listening-ports.js";
import {
  FORGET_RECORD,
  PREVIEW_RELAY_PORT,
  READ_RECORD,
  recordingRelay,
  restoringRelay,
  STOP_RELAY,
} from "./preview-relay.js";
import {
  claimedPendingOf,
  claimedRun,
  commandOf,
  endRecorded,
  forgetKeptRunActions,
  forgottenRun,
  holdsRun,
  isNativeRun,
  keptRunActionsOf,
  type ListedRun,
  listKeptRunActions,
  listRuns,
  logReadOf,
  nativeStandingOf,
  preparedRun,
  RUN_LOG_EXIT,
  type RunActionRead,
  type RunActionStart,
  type RunPending,
  type RunStanding,
  readLog,
  recordedCommand,
  releasedClaim,
  runProcess,
  runsOf,
  stoppedShellTierRun,
} from "./run-action-log.js";
import {
  holdsTerminal,
  killTerminal,
  listTerminals,
  renameTerminal,
  startTerminal,
  TMUX_EXIT,
  terminalsOf,
} from "./tmux.js";

const TERMINAL_HOME = "/vercel";

const TERMINAL_CREDENTIAL_MODE = 0o600;

export const SHELL_REFUSAL = {
  NOT_RUNNING: "not-running",
  NOT_FOUND: "not-found",
} as const;

export type ShellRefusal =
  | { readonly kind: typeof SHELL_REFUSAL.NOT_RUNNING; readonly sandbox: SandboxState }
  | { readonly kind: typeof SHELL_REFUSAL.NOT_FOUND };

type ShellEffect<A> = Effect.Effect<Result.Result<A, ShellRefusal>, SandboxError>;

type SandboxAttach =
  | {
      readonly state: typeof SANDBOX_STATE.RUNNING;
      readonly sandboxName: string;
      readonly sandboxSessionId: string;
      readonly readOnly: boolean;
    }
  | { readonly state: typeof SANDBOX_STATE.STOPPED | typeof SANDBOX_STATE.STARTING };

export type SandboxOpen =
  | { readonly state: typeof SANDBOX_STATE.RUNNING; readonly running: SandboxRunning }
  | { readonly state: typeof SANDBOX_STATE.STOPPED | typeof SANDBOX_STATE.STARTING };

export const PREVIEW_STANDING = { READY: "ready", WAKING: "waking", NONE: "none" } as const;

export type PreviewUnready =
  | { readonly kind: typeof PREVIEW_STANDING.WAKING; readonly state: SandboxState }
  | { readonly kind: typeof PREVIEW_STANDING.NONE };

export type PreviewStanding =
  | {
      readonly kind: typeof PREVIEW_STANDING.READY;
      readonly proxy: PortProxy;
      readonly port: number;
    }
  | PreviewUnready;

export interface AgentSandboxService {
  readonly terminals: (sessionId: string) => Effect.Effect<TerminalsAnswer, SandboxError>;
  readonly listeningPorts: (sessionId: string) => Effect.Effect<ListeningPortsAnswer, SandboxError>;
  readonly share: (sessionId: string, port: number) => Effect.Effect<boolean, SandboxError>;
  readonly unshare: (sessionId: string) => Effect.Effect<void, SandboxError>;
  readonly shared: (sessionId: string) => Effect.Effect<number | null, SandboxError>;
  readonly preview: (
    sessionId: string,
  ) => Effect.Effect<PreviewStanding, SandboxError | PortProxyRefused>;
  readonly revivePreview: (
    sessionId: string,
    stale: boolean,
  ) => Effect.Effect<PreviewUnready, SandboxError | PortProxyRefused>;
  readonly start: (
    sessionId: string,
    terminalId: string,
    title: string | undefined,
    environment: Readonly<Record<string, string>>,
  ) => ShellEffect<TerminalSummary>;
  readonly run: (sessionId: string, run: RunActionStart) => ShellEffect<TerminalSummary>;
  readonly stop: (sessionId: string, actionId: string) => ShellEffect<void>;
  readonly output: (
    sessionId: string,
    actionId: string,
    at: number | undefined,
  ) => ShellEffect<RunActionRead>;
  readonly rename: (sessionId: string, terminalId: string, title: string) => ShellEffect<void>;
  readonly kill: (sessionId: string, terminalId: string) => ShellEffect<void>;
  readonly resume: (sessionId: string) => Effect.Effect<SandboxState, SandboxError>;
  readonly attach: (
    sessionId: string,
    terminalId: string,
    environment: Readonly<Record<string, string>>,
  ) => Effect.Effect<SandboxAttach, SandboxError>;
  readonly open: (sessionId: string) => Effect.Effect<SandboxOpen, SandboxError>;
  readonly setCredential: (
    session: TerminalSession,
    credential: RepositoryCredential,
  ) => Effect.Effect<void, SandboxError>;
}

interface TerminalSession {
  readonly sessionId: string;
  readonly name: string;
  readonly sandboxSessionId: string;
}

export class AgentSandbox extends Context.Service<AgentSandbox, AgentSandboxService>()(
  "AgentSandbox",
) {}

function terminalFiles(files: readonly GitHubCredentialFile[]) {
  return files.flatMap(({ path, contents }) =>
    contents === undefined
      ? []
      : [
          {
            path: `${TERMINAL_HOME}/${path}`,
            contents: new TextEncoder().encode(Redacted.value(contents)),
            mode: TERMINAL_CREDENTIAL_MODE,
          },
        ],
  );
}

function wireStateOf(sandbox: ListedSandbox | undefined): SandboxState {
  if (sandbox === undefined) return SANDBOX_STATE.STARTING;
  const state = listedState(sandbox);

  if (state.kind !== SANDBOX_KNOWN.UP) return SANDBOX_STATE.STOPPED;

  return state.starting ? SANDBOX_STATE.STARTING : SANDBOX_STATE.RUNNING;
}

const PreviewRecordJson = Schema.fromJsonString(Schema.Struct({ port: Schema.Int }));

function recordedPortOf(record: string): number | undefined {
  const read = Schema.decodeUnknownOption(PreviewRecordJson)(record);

  return Option.isSome(read) ? read.value.port : undefined;
}

function standingIn(
  api: SandboxService,
  running: SandboxRunning,
  pending: RunPending,
): Effect.Effect<RunStanding, SandboxError> {
  return isNativeRun(pending)
    ? Effect.map(api.commandExit(running, pending.commandId, Duration.zero), nativeStandingOf)
    : Effect.succeed(pending);
}

function listedIn(api: SandboxService, running: SandboxRunning) {
  return Effect.flatMap(api.run(running, listRuns()), (listed) => {
    const read = runsOf(listed);

    return read === undefined ? Effect.fail(new SandboxUnavailable({})) : Effect.succeed(read);
  });
}

function summaryIn(api: SandboxService, running: SandboxRunning, listed: ListedRun) {
  return Effect.map(
    standingIn(api, running, listed.pending),
    (standing): TerminalSummary => ({ ...listed.summary, ...standing }),
  );
}

function runsIn(api: SandboxService, running: SandboxRunning) {
  return Effect.flatMap(listedIn(api, running), (listed) =>
    Effect.forEach(listed, (each) => summaryIn(api, running, each), {
      concurrency: FAN_OUT.SANDBOX,
    }),
  );
}

function runIn(api: SandboxService, running: SandboxRunning, actionId: string) {
  return Effect.flatMap(listedIn(api, running), (listed) => {
    const found = listed.find((each) => each.summary.id === actionId);

    return found === undefined ? Effect.succeed(undefined) : summaryIn(api, running, found);
  });
}

function endedLogIn(
  api: SandboxService,
  running: SandboxRunning,
  actionId: string,
  at: number | undefined,
  standing: RunStanding,
) {
  return Effect.flatMap(api.run(running, readLog(actionId, at)), (read) => {
    const log = logReadOf(read);

    if (log === undefined) return Effect.fail(new SandboxUnavailable({}));
    const settled = isNativeRun(log.pending) ? standing : log.pending;

    return Effect.succeed({ ...log.read, ...settled });
  });
}

function tmuxRunsEnded(api: SandboxService, running: SandboxRunning, actionId: string) {
  return Effect.gen(function* () {
    const listed = terminalsOf(yield* api.run(running, listTerminals())) ?? [];
    const runs = listed.filter((each) => each.runAction === actionId);
    yield* Effect.forEach(runs, (each) => api.run(running, killTerminal(each.id)), {
      discard: true,
    });

    return runs.length > 0;
  });
}

function standingRun(
  api: SandboxService,
  running: SandboxRunning,
  actionId: string,
): ShellEffect<TerminalSummary> {
  return Effect.flatMap(runIn(api, running, actionId), (standing) =>
    standing === undefined
      ? Effect.fail(new SandboxUnavailable({}))
      : Effect.succeed(Result.succeed(standing)),
  );
}

function launchedRun(api: SandboxService, running: SandboxRunning, run: RunActionStart) {
  return Effect.gen(function* () {
    const prepared = yield* api.run(running, preparedRun(run));

    if (prepared.exitCode !== 0) return yield* Effect.fail(new SandboxUnavailable({}));
    const forgotten = Effect.ignore(api.run(running, forgottenRun(run.actionId)));

    const commandId = yield* api
      .start(running, runProcess(run))
      .pipe(Effect.onError(() => forgotten));

    yield* api.run(running, recordedCommand(run.actionId, commandId)).pipe(
      Effect.flatMap((recorded) =>
        recorded.exitCode === 0 ? Effect.void : Effect.fail(new SandboxUnavailable({})),
      ),
      Effect.onError(() => Effect.andThen(Effect.ignore(api.kill(running, commandId)), forgotten)),
    );
  });
}

function startedUnderClaim(
  api: SandboxService,
  running: SandboxRunning,
  run: RunActionStart,
  pending: RunPending,
): ShellEffect<TerminalSummary> {
  return Effect.gen(function* () {
    if ((yield* standingIn(api, running, pending)).running) {
      return yield* standingRun(api, running, run.actionId);
    }

    yield* launchedRun(api, running, run);
    const shell = yield* runIn(api, running, run.actionId);

    return shell === undefined
      ? Result.fail({ kind: SHELL_REFUSAL.NOT_FOUND })
      : Result.succeed(shell);
  });
}

function startedRunAction(
  api: SandboxService,
  running: SandboxRunning,
  run: RunActionStart,
): ShellEffect<TerminalSummary> {
  return Effect.gen(function* () {
    yield* tmuxRunsEnded(api, running, run.actionId);

    return yield* Effect.acquireUseRelease(
      api.run(running, claimedRun(run.actionId)),
      (claimed) => {
        if (claimed.exitCode === RUN_LOG_EXIT.CLAIMED) {
          return standingRun(api, running, run.actionId);
        }

        const pending = claimedPendingOf(claimed);

        return pending === undefined
          ? Effect.fail(new SandboxUnavailable({}))
          : startedUnderClaim(api, running, run, pending);
      },
      (claimed) =>
        claimed.exitCode === 0
          ? Effect.ignore(api.run(running, releasedClaim(run.actionId)))
          : Effect.void,
    );
  });
}

export const rerunKeptActions = /* @__PURE__ */ Effect.fnUntraced(function* (
  api: SandboxService,
  running: SandboxRunning,
  userId: string,
  agent: Agent,
) {
  if (!hasRepository(agent)) return;
  const kept = keptRunActionsOf(yield* api.run(running, listKeptRunActions()));

  if (kept.length === 0) return;

  const saved = (yield* cloudRunActionsOf(userId, agent)).filter((action) =>
    kept.includes(action.id),
  );

  const gone = kept.filter((id) => !saved.some((action) => action.id === id));

  if (gone.length > 0) yield* api.run(running, forgetKeptRunActions(gone));

  if (saved.length === 0) return;
  const runs = yield* runsIn(api, running);
  const due = saved.filter((action) => !runs.some((each) => each.id === action.id && each.running));

  if (due.length === 0) return;
  const environment = yield* workspaceEnvironmentOf(agent, AGENT_MACHINE.VERCEL);

  yield* Effect.forEach(
    due,
    (action) => {
      const run = {
        actionId: action.id,
        label: action.label,
        command: action.command,
        cwd: action.cwd,
        environment,
      };

      return startedRunAction(api, running, run).pipe(
        Effect.flatMap((ran) =>
          Result.isSuccess(ran)
            ? recordedTerminalOpened(running.name, ran.success.id)
            : Effect.void,
        ),
        Effect.catchCause((cause) =>
          Effect.logWarning("a kept run action was not run again on wake", cause),
        ),
      );
    },
    { concurrency: "unbounded", discard: true },
  );
});

const sessionAgentOf = (api: SandboxService, sessionId: string) =>
  Effect.gen(function* () {
    const recorded = yield* Effect.provideService(recordedSandbox(sessionId), Sandbox, api);
    const agentId = recorded?.agentId;

    if (agentId === undefined) return Option.none();
    const starter = yield* readAgentStarter(agentId);

    if (Option.isNone(starter)) return Option.none();
    const userId = starter.value;

    return Option.map(yield* readAgent(userId, agentId), (agent) => ({ userId, agent }));
  });

const rerunOnWake = (api: SandboxService, sessionId: string, woken: ListedSandbox) =>
  Effect.gen(function* () {
    if (woken.running === undefined) return;
    const found = yield* sessionAgentOf(api, sessionId);

    const hosted = yield* Effect.serviceOption(HostedEnvironment);

    if (Option.isNone(found) || Option.isNone(hosted)) return;
    const { userId, agent } = found.value;

    if (agent.archivedAt !== null) return;
    yield* rerunKeptActions(api, { name: woken.name, running: woken.running }, userId, agent).pipe(
      Effect.provideService(HostedEnvironment, hosted.value),
    );
  }).pipe(
    Effect.catchCause((cause) =>
      Effect.logWarning("an agent's kept run actions were not run again on wake", cause),
    ),
  );

function agentSandboxOver(
  api: SandboxService,
  context: Context.Context<DatabaseServices | HostedEnvironment | SandboxRegistry>,
  image: AgentImageService,
): AgentSandboxService {
  const standing = (sessionId: string) =>
    Effect.gen(function* () {
      const sandbox = yield* Effect.provideContext(agentSandboxOf(api, sessionId), context);
      const listed = wireStateOf(sandbox);

      const state =
        listed === SANDBOX_STATE.RUNNING &&
        (yield* Effect.provideContext(snapshotTakingStands(api, sessionId), context))
          ? SANDBOX_STATE.STOPPED
          : listed;

      const sandboxSessionId = state === SANDBOX_STATE.RUNNING ? sandbox?.running : undefined;

      const running: SandboxRunning | undefined =
        sandbox === undefined || sandboxSessionId === undefined
          ? undefined
          : { name: sandbox.name, running: sandboxSessionId };

      return { sandbox, state, sandboxSessionId, running };
    });

  const resumed = (sessionId: string) =>
    Effect.gen(function* () {
      const { sandbox, state } = yield* standing(sessionId);

      if (sandbox === undefined || state === SANDBOX_STATE.RUNNING) return state;

      const opened = yield* Effect.flatMap(reopenedOf(sessionId, sandbox), (of) =>
        openAgentSandboxPromptly(of),
      ).pipe(
        Effect.provideContext(context),
        Effect.provideService(AgentImage, image),
        Effect.provideService(Sandbox, api),
        Effect.catchTag("ImageNotReady", () => Effect.succeed(undefined)),
      );

      if (opened === undefined) return SANDBOX_STATE.STARTING;
      const woken = wireStateOf(opened.sandbox);

      if (woken === SANDBOX_STATE.RUNNING) {
        yield* afterResponse(
          "An agent's kept run actions on wake",
          Effect.provideContext(rerunOnWake(api, sessionId, opened.sandbox), context),
        );
      }

      return woken;
    });

  const cwdOf = (sessionId: string) =>
    Effect.provideContext(Effect.map(foldersOfSession(sessionId), agentCwdOf), context);

  const inRunning = <A>(
    sessionId: string,
    then: (running: SandboxRunning) => Effect.Effect<Result.Result<A, ShellRefusal>, SandboxError>,
  ): ShellEffect<A> =>
    Effect.flatMap(standing(sessionId), ({ state, running }) =>
      running === undefined
        ? Effect.succeed(Result.fail({ kind: SHELL_REFUSAL.NOT_RUNNING, sandbox: state }))
        : then(running),
    );

  const onShell = (sessionId: string, ask: ReturnType<typeof renameTerminal>): ShellEffect<void> =>
    inRunning(sessionId, (running) =>
      Effect.map(api.run(running, ask), (run) =>
        run.exitCode === 0
          ? Result.succeed(undefined)
          : Result.fail({ kind: SHELL_REFUSAL.NOT_FOUND }),
      ),
    );

  const killedRun = (running: SandboxRunning, actionId: string) =>
    Effect.gen(function* () {
      const shellTier = yield* api.run(running, stoppedShellTierRun(actionId));

      if (shellTier.exitCode !== RUN_LOG_EXIT.NATIVE) return shellTier.exitCode === 0;
      const commandId = (yield* api.run(running, commandOf(actionId))).stdout.trim();

      if (commandId === "") return false;
      yield* api.kill(running, commandId);
      const exit = yield* api.commandExit(running, commandId, Duration.zero);
      yield* api.run(running, endRecorded(actionId, exit));

      return true;
    });

  const shellsIn = (running: SandboxRunning) =>
    Effect.gen(function* () {
      const [listed, runs] = yield* Effect.all(
        [api.run(running, listTerminals()), runsIn(api, running)],
        { concurrency: 2 },
      );

      const shells = terminalsOf(listed);

      if (shells === undefined) return yield* Effect.fail(new SandboxUnavailable({}));

      return [...shells, ...runs];
    });

  return {
    terminals: (sessionId) =>
      Effect.gen(function* () {
        const { state, running } = yield* standing(sessionId);

        if (running === undefined) return { sandbox: state, terminals: [] };

        return { sandbox: state, terminals: yield* shellsIn(running) };
      }),
    listeningPorts: (sessionId) =>
      Effect.gen(function* () {
        const { running } = yield* standing(sessionId);

        if (running === undefined) return { running: false, ports: [], labels: [] };
        const listed = listeningPortsOf(yield* api.run(running, readSocketTables()));

        if (listed === undefined) return yield* Effect.fail(new SandboxUnavailable({}));

        return { running: true, ...listed };
      }),
    share: (sessionId, port) =>
      Effect.gen(function* () {
        const { running } = yield* standing(sessionId);

        if (running === undefined) return false;
        yield* api.run(running, STOP_RELAY);
        yield* api.start(running, recordingRelay(port));

        return true;
      }),
    unshare: (sessionId) =>
      Effect.gen(function* () {
        const { running } = yield* standing(sessionId);

        if (running === undefined) return;
        yield* api.run(running, STOP_RELAY);
        yield* api.run(running, FORGET_RECORD);
      }),
    preview: (sessionId) =>
      Effect.gen(function* () {
        const { sandbox, state, running } = yield* standing(sessionId);

        if (sandbox === undefined) return { kind: PREVIEW_STANDING.NONE };

        if (running === undefined) return { kind: PREVIEW_STANDING.WAKING, state };

        return {
          kind: PREVIEW_STANDING.READY,
          proxy: yield* heldPortProxy(api, running, sessionRouteLock(sessionId, context)),
          port: PREVIEW_RELAY_PORT,
        };
      }),
    revivePreview: (sessionId, stale) =>
      Effect.gen(function* () {
        const { sandbox, state, running } = yield* standing(sessionId);

        if (sandbox === undefined) return { kind: PREVIEW_STANDING.NONE };

        if (running === undefined) return { kind: PREVIEW_STANDING.WAKING, state };
        const port = recordedPortOf((yield* api.run(running, READ_RECORD)).stdout);

        if (stale || port !== undefined) {
          yield* droppedPortProxy(running);
          yield* heldPortProxy(api, running, sessionRouteLock(sessionId, context));
        }

        if (port === undefined) return { kind: PREVIEW_STANDING.NONE };
        yield* api.start(running, restoringRelay());

        return { kind: PREVIEW_STANDING.WAKING, state };
      }),
    shared: (sessionId) =>
      Effect.gen(function* () {
        const { running } = yield* standing(sessionId);

        if (running === undefined) return null;

        return recordedPortOf((yield* api.run(running, READ_RECORD)).stdout) ?? null;
      }),
    start: (sessionId, terminalId, title, environment) =>
      inRunning(sessionId, (running) =>
        Effect.gen(function* () {
          const cwd = yield* cwdOf(sessionId);

          const started = yield* api.run(
            running,
            startTerminal(terminalId, cwd, title, environment),
          );

          if (started.exitCode !== 0) return yield* Effect.fail(new SandboxUnavailable({}));
          const listed = terminalsOf(yield* api.run(running, listTerminals()));

          if (listed === undefined) return yield* Effect.fail(new SandboxUnavailable({}));
          const shell = listed.find((terminal) => terminal.id === terminalId);

          return shell === undefined
            ? Result.fail({ kind: SHELL_REFUSAL.NOT_FOUND })
            : Result.succeed(shell);
        }),
      ),
    run: (sessionId, run) => inRunning(sessionId, (running) => startedRunAction(api, running, run)),
    stop: (sessionId, actionId) =>
      inRunning(sessionId, (running) =>
        Effect.gen(function* () {
          const shell = yield* runIn(api, running, actionId);

          if (shell === undefined) {
            return (yield* tmuxRunsEnded(api, running, actionId))
              ? Result.succeed(undefined)
              : Result.fail({ kind: SHELL_REFUSAL.NOT_FOUND });
          }

          if (!shell.running) return Result.succeed(undefined);

          if (!(yield* killedRun(running, actionId))) {
            return yield* Effect.fail(new SandboxUnavailable({}));
          }

          yield* api.run(running, forgetKeptRunActions([actionId]));

          return Result.succeed(undefined);
        }),
      ),
    output: (sessionId, actionId, at) =>
      inRunning(sessionId, (running) =>
        Effect.gen(function* () {
          const read = yield* api.run(running, readLog(actionId, at));

          if (read.exitCode === RUN_LOG_EXIT.NO_RUN) {
            return Result.fail({ kind: SHELL_REFUSAL.NOT_FOUND });
          }

          const log = logReadOf(read);

          if (log === undefined) return yield* Effect.fail(new SandboxUnavailable({}));
          const standing = yield* standingIn(api, running, log.pending);

          if (!isNativeRun(log.pending) || standing.running) {
            return Result.succeed({ ...log.read, ...standing });
          }

          return Result.succeed(yield* endedLogIn(api, running, actionId, at, standing));
        }),
      ),
    rename: (sessionId, terminalId, title) => onShell(sessionId, renameTerminal(terminalId, title)),
    kill: (sessionId, terminalId) =>
      inRunning(sessionId, (running) =>
        Effect.gen(function* () {
          const held = yield* api.run(running, holdsRun(terminalId));

          if (held.exitCode === RUN_LOG_EXIT.NO_RUN) {
            const killed = yield* api.run(running, killTerminal(terminalId));

            return killed.exitCode === 0
              ? Result.succeed(undefined)
              : Result.fail({ kind: SHELL_REFUSAL.NOT_FOUND });
          }

          yield* killedRun(running, terminalId);
          yield* api.run(running, forgottenRun(terminalId));
          yield* api.run(running, forgetKeptRunActions([terminalId]));

          return Result.succeed(undefined);
        }),
      ),
    attach: (sessionId, terminalId, environment) =>
      Effect.gen(function* () {
        const recorded = recordedSandboxName(sessionId).pipe(
          Effect.provideService(Sandbox, api),
          Effect.provideContext(context),
        );

        const heldIn = (sandboxName: string | undefined) =>
          sandboxName === undefined
            ? Effect.void
            : Effect.provideContext(recordedTerminalOpened(sandboxName, terminalId), context);

        const found = yield* standing(sessionId);
        const heldBefore = yield* recorded;
        yield* heldIn(heldBefore);

        const woken =
          found.sandbox !== undefined && found.state === SANDBOX_STATE.STOPPED
            ? yield* Effect.andThen(resumed(sessionId), standing(sessionId))
            : found;

        const { sandbox, state, sandboxSessionId, running } = woken;
        const sandboxName = woken === found ? heldBefore : yield* recorded;

        if (sandbox === undefined || running === undefined || sandboxSessionId === undefined) {
          if (sandboxName !== undefined) {
            yield* Effect.provideContext(recordedTerminalEnded(sandboxName, terminalId), context);
          }

          return {
            state: state === SANDBOX_STATE.STOPPED ? SANDBOX_STATE.STOPPED : SANDBOX_STATE.STARTING,
          };
        }

        const logged = (yield* api.run(running, holdsRun(terminalId))).exitCode === 0;

        if (logged) {
          if (sandboxName !== undefined) {
            yield* Effect.provideContext(recordedTerminalOpened(sandboxName, terminalId), context);
          }

          return {
            state: SANDBOX_STATE.RUNNING,
            sandboxName: sandbox.name,
            sandboxSessionId,
            readOnly: true,
          };
        }

        const standingShell = yield* api.run(running, holdsTerminal(terminalId));

        if (standingShell.exitCode !== 0 && standingShell.exitCode !== TMUX_EXIT.NO_SESSION) {
          return yield* Effect.fail(new SandboxUnavailable({}));
        }

        if (standingShell.exitCode === TMUX_EXIT.NO_SESSION) {
          const cwd = yield* cwdOf(sessionId);
          yield* api.run(running, startTerminal(terminalId, cwd, undefined, environment));
        }

        yield* heldIn(sandboxName);
        const readOnly = standingShell.exitCode === 0 && standingShell.stdout.trim() !== "";

        return {
          state: SANDBOX_STATE.RUNNING,
          sandboxName: sandbox.name,
          sandboxSessionId,
          readOnly,
        };
      }),
    open: (sessionId) =>
      Effect.gen(function* () {
        const { state, running } = yield* standing(sessionId);

        if (running === undefined) {
          return {
            state:
              state === SANDBOX_STATE.STARTING ? SANDBOX_STATE.STARTING : SANDBOX_STATE.STOPPED,
          };
        }

        return { state: SANDBOX_STATE.RUNNING, running };
      }),
    setCredential: (session, credential) =>
      withNoSnapshotTaking(
        api,
        session.sessionId,
        Effect.gen(function* () {
          const place = { name: session.name, running: session.sandboxSessionId };

          if (api.gitCredential === SANDBOX_GIT_CREDENTIAL.HEADER_FILE) {
            return yield* api.writeFiles(place, terminalFiles(githubHeaderFiles([credential])));
          }

          const helper = yield* boxGitCredential({
            session: session.sessionId,
            name: session.name,
            running: session.sandboxSessionId,
          });

          const setup = githubCredentialSetup(credential, helper);

          yield* api.writeFiles(place, terminalFiles(setup.files));

          yield* githubSetupRan(api, place, setup);
        }),
      ).pipe(Effect.provideContext(context)),
    resume: resumed,
  };
}

function agentSandboxPlaced(
  context: Context.Context<DatabaseServices | HostedEnvironment | SandboxRegistry>,
  image: AgentImageService,
): AgentSandboxService {
  const on = <A, E>(
    sessionId: string,
    call: (placed: AgentSandboxService) => Effect.Effect<A, E>,
  ) =>
    Effect.flatMap(Effect.provideContext(sessionPlacedSandbox(sessionId), context), (api) =>
      call(agentSandboxOver(api, context, image)),
    );

  return {
    terminals: (sessionId) => on(sessionId, (placed) => placed.terminals(sessionId)),
    listeningPorts: (sessionId) => on(sessionId, (placed) => placed.listeningPorts(sessionId)),
    share: (sessionId, port) => on(sessionId, (placed) => placed.share(sessionId, port)),
    unshare: (sessionId) => on(sessionId, (placed) => placed.unshare(sessionId)),
    shared: (sessionId) => on(sessionId, (placed) => placed.shared(sessionId)),
    preview: (sessionId) => on(sessionId, (placed) => placed.preview(sessionId)),
    revivePreview: (sessionId, stale) =>
      on(sessionId, (placed) => placed.revivePreview(sessionId, stale)),
    start: (sessionId, terminalId, title, environment) =>
      on(sessionId, (placed) => placed.start(sessionId, terminalId, title, environment)),
    run: (sessionId, run) => on(sessionId, (placed) => placed.run(sessionId, run)),
    stop: (sessionId, actionId) => on(sessionId, (placed) => placed.stop(sessionId, actionId)),
    output: (sessionId, actionId, at) =>
      on(sessionId, (placed) => placed.output(sessionId, actionId, at)),
    rename: (sessionId, terminalId, title) =>
      on(sessionId, (placed) => placed.rename(sessionId, terminalId, title)),
    kill: (sessionId, terminalId) => on(sessionId, (placed) => placed.kill(sessionId, terminalId)),
    resume: (sessionId) => on(sessionId, (placed) => placed.resume(sessionId)),
    attach: (sessionId, terminalId, environment) =>
      on(sessionId, (placed) => placed.attach(sessionId, terminalId, environment)),
    open: (sessionId) => on(sessionId, (placed) => placed.open(sessionId)),
    setCredential: (session, credential) =>
      on(session.sessionId, (placed) => placed.setCredential(session, credential)),
  };
}

export const agentSandboxLayer: Layer.Layer<
  AgentSandbox,
  never,
  DatabaseServices | AgentImage | HostedEnvironment | SandboxRegistry
> = Layer.effect(
  AgentSandbox,
  Effect.gen(function* () {
    return agentSandboxPlaced(
      yield* Effect.context<DatabaseServices | HostedEnvironment | SandboxRegistry>(),
      yield* AgentImage,
    );
  }),
);
