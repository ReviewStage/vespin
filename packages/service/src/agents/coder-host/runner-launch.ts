import { createHash, randomBytes } from "node:crypto";
import {
  type ContentBlock,
  GATEWAY_ENV,
  INPUT_LINE,
  type IntegrationServer,
  type LaunchPath,
  RUNNER_ENV,
  RUNNER_GATEWAY,
  RUNNER_LINES,
  type RunnerTrace,
} from "@repo/agent-runner/protocol";
import type { DatabaseServices, StoreFailure } from "@repo/database/core/query";
import { type Agent, recordAgentRunnerLaunch } from "@repo/database/models/agent-store";
import {
  clearNativeRewindHanded,
  readNativeRewind,
} from "@repo/database/models/conversation-rewind";
import {
  clearRunnerLines,
  queueRunnerLine,
  withdrawRunnerLine,
} from "@repo/database/models/runner-line-store";
import { readAccountName } from "@repo/database/models/workspace-store";
import type { ConversationTarget } from "@repo/database/models/writer";
import {
  AGENT_PERMISSION_MODE,
  type AgentPermissionMode,
} from "@repo/features/agent-approval-wire";
import {
  AGENT_KIND,
  AGENT_MACHINE,
  type AgentMachineKind,
  MANAGER_ROLE,
} from "@repo/features/agent-wire";
import { GITHUB_ACCESS } from "@repo/features/github-repositories-wire";
import { HARNESS_SPEC } from "@repo/features/harness-spec";
import { resolvedManagerInstructions } from "@repo/features/manager-templates";
import type { SandboxFile } from "@repo/sandbox";
import { Duration, Effect, Option, Redacted, Ref } from "effect";
import { logStoreFailure } from "../../http/store-failure.js";
import { agentSpanAttributes, sentryRunnerTrace } from "../../observability/sentry.js";
import type { RepositoryCredential } from "../github-credential.js";
import {
  LaunchRefused,
  type MachineLayout,
  type MachineName,
  type MachinePlace,
  RUNNER_RECORD,
  type RunnerCredential,
  type RunnerDigests,
  type RunnerMark,
} from "../machine/agent-machine.js";
import { runsInSandbox } from "../machine/in-sandbox.js";
import { LAUNCH_STEP, launchStepTimed } from "../machine/launch-steps.js";
import { agentPlacedSandbox } from "../sandbox-placement.js";
import {
  agentEnvironmentOf,
  environmentStampsOf,
  type VariableStamp,
} from "../workspace-environment.js";
import { launchUrl, runnerTokenDigest } from "../workspace-mcp/bearer.js";
import { CODER } from "./bounds.js";
import {
  type AgentRepositoryRead,
  agentGitHubCredentials,
  type CheckoutRefused,
  type CheckoutServices,
  launchGitHubCredential,
  repositoryCredentialOf,
} from "./checkout.js";
import { permissionModeOf } from "./permission-mode.js";
import type { HarnessLaunch, PaidLaunch, RunnerContext } from "./runner-context.js";
import { filesWritten, waitingFilesWritten } from "./runner-files.js";
import { line, type OpenedLine, queued } from "./runner-lines.js";
import { lineMissed, type RunnerMessage } from "./runner-message.js";
import {
  awaitedBy,
  isNoteBlock,
  openedLine,
  sourceMissedNoted,
  waitingNoted,
} from "./runner-opening.js";
import type { ResumedSession } from "./runner-resume.js";
import { recordNativePromptHeld } from "./turn-message.js";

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

const BEARER_BYTES = 32;

function credentialEnv(credentials: readonly RunnerCredential[]): Record<string, string> {
  return Object.fromEntries(credentials.map((each) => [each.variable, Redacted.value(each.value)]));
}

function pulledFrom(url: string, launch: number): string {
  const pull = new URL(url);
  pull.searchParams.set(RUNNER_LINES.QUERY.LAUNCH, String(launch));

  return pull.href;
}

function resolvedInstructionsOf(agent: Agent) {
  if (
    agent.kind === AGENT_KIND.MANAGER &&
    agent.managerRole === MANAGER_ROLE.CHIEF_OF_STAFF &&
    agent.instructions === null
  ) {
    return readAccountName(agent.userId).pipe(
      Effect.map((name) => resolvedManagerInstructions(agent, name)),
      Effect.tapError(logStoreFailure),
      Effect.orElseSucceed(() => resolvedManagerInstructions(agent)),
    );
  }

  return Effect.succeed(resolvedManagerInstructions(agent));
}

const parallelTurnsOf = (ctx: RunnerContext, agent: Agent, { paidBy }: PaidLaunch) =>
  ctx.harness.parallelTurns?.(agent, paidBy) ?? Effect.succeed(false);

function launchFingerprint(
  credential: HarnessLaunch,
  integrations: readonly IntegrationServer[],
  mode: AgentPermissionMode,
  variables: readonly VariableStamp[],
  instructions: string | null | undefined,
  parallelTurns: boolean,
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
  const parallel = parallelTurns ? true : undefined;

  return createHash("sha256")
    .update(JSON.stringify({ env, names, mode: asks, variables: stamps, told, parallel }))
    .digest("hex")
    .slice(0, FINGERPRINT_CHARS);
}

export const launchCredentials = (
  ctx: RunnerContext,
  agent: Agent,
  repositoryToken?: Effect.Effect<AgentRepositoryRead | undefined, CheckoutRefused>,
) => {
  const target: ConversationTarget = { userId: ctx.userId, conversationId: agent.conversationId };

  if (!runsInSandbox(agent)) return Effect.succeed([]);

  if (repositoryToken === undefined || agent.githubAccess !== GITHUB_ACCESS.TOKEN) {
    return agentGitHubCredentials(agent, launchGitHubCredential(target, agent));
  }

  return agentGitHubCredentials(
    agent,
    Effect.flatMap(repositoryToken, (read) =>
      read === undefined
        ? launchGitHubCredential(target, agent)
        : Effect.succeed(repositoryCredentialOf(read)),
    ),
  );
};

const LAUNCH_SPAN = "web/agentLaunch";

export const prepared = <FE, FR>(
  ctx: RunnerContext,
  agent: Agent,
  sessionId: string,
  kind: AgentMachineKind,
  layout: MachineLayout,
  first: RunnerMessage | undefined,
  credential: PaidLaunch,
  from: Effect.Effect<ResumedSession, FE, FR>,
  queuedFirst?: OpenedLine,
  github: Effect.Effect<
    readonly RepositoryCredential[],
    CheckoutRefused,
    CheckoutServices
  > = launchCredentials(ctx, agent),
) =>
  Effect.gen(function* () {
    const bearer = randomBytes(BEARER_BYTES).toString("base64url");

    const handed = credentialEnv([
      ...(credential.credentials ?? []),
      { variable: RUNNER_ENV.BEARER, value: Redacted.make(bearer) },
    ]);

    const target: ConversationTarget = { userId: ctx.userId, conversationId: agent.conversationId };
    const parallelTurns = yield* parallelTurnsOf(ctx, agent, credential);

    const made = Effect.gen(function* () {
      const [[firstSequence, recordedLaunch], resumed] = yield* Effect.all(
        [
          Effect.all(
            [
              ctx.options.nextSequence(agent.conversationId),
              recordAgentRunnerLaunch(ctx.userId, agent.id, {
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

      if (Option.isNone(recordedLaunch)) return yield* new LaunchRefused({ reason: "no agent" });
      const named = (url: string) => launchUrl(url, recordedLaunch.value);

      const read = Effect.gen(function* () {
        const rewind = Option.getOrUndefined(
          yield* readNativeRewind({ userId: ctx.userId, conversationId: agent.conversationId }),
        );

        const rewindBefore = resumed.resume === undefined ? undefined : (resumed.cut ?? rewind);

        const { config, held } = yield* ctx.harness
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
            ...(layout.checkoutPath === layout.cwd ? undefined : { checkout: layout.checkoutPath }),
            eventsUrl: named(config.eventsUrl),
            picturesUrl: named(ctx.options.picturesUrl),
            ...("tokenUrl" in config ? { tokenUrl: named(config.tokenUrl) } : undefined),
            ...(resumed.fromDisk !== true && !HARNESS_SPEC[ctx.harness.harness].sessions.inPlace
              ? { transcriptsUrl: named(ctx.options.transcriptsUrl) }
              : undefined),
            ...(resumed.fork === true ? { fork: true } : undefined),
            warm: true,
            ...(agent.kind === AGENT_KIND.MANAGER ? { manager: true as const } : undefined),
            ...(parallelTurns ? { parallelTurns: true as const } : undefined),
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
                ctx,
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
        ? { [RUNNER_ENV.LINES_URL]: pulledFrom(named(ctx.options.linesUrl), firstSequence) }
        : undefined;

      return { firstSequence, config, rewind, opening, pull };
    });

    const variables = yield* environmentStampsOf(agent, kind);

    const githubMinted = yield* Effect.cached(github);

    const [launch, environment, integrations] = yield* Effect.all(
      [made, agentEnvironmentOf(agent, kind), ctx.options.integrations(agent)],
      { concurrency: "unbounded" },
    );

    return {
      ...launch,
      github: githubMinted,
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
        parallelTurns,
      ),
    };
  }).pipe(Effect.withSpan("web/runnerLaunchPrepared"));

type PreparedLaunch = Effect.Success<ReturnType<typeof prepared>>;

export const launch = <AE, AR>(
  ctx: RunnerContext,
  agent: Agent,
  place: {
    readonly name: MachineName;
    readonly running: MachinePlace;
    readonly runnerDigests?: RunnerDigests | undefined;
    readonly booted?: boolean | undefined;
  },
  layout: MachineLayout,
  first: RunnerMessage | undefined,
  made: PreparedLaunch,
  alongside: Effect.Effect<void, AE, AR>,
  skills: Effect.Effect<readonly SandboxFile[], StoreFailure, DatabaseServices>,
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
      userId: ctx.userId,
      agentId: agent.id,
    };

    const launching = (firstSequence: number) =>
      ctx.machine.recordRunner(recorded, {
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
          : Effect.flatMap(filesWritten(ctx, place.running, first), (missed) =>
              Ref.set(missedFiles, missed),
            ),
        layout.linesRead
          ? waitingFilesWritten(ctx, agent, place.running, layout.fetchesFiles)
          : Effect.void,
        layout.linesRead ? clearRunnerLines(ctx.userId, agent.id) : Effect.void,
        place.booted === true
          ? Effect.void
          : ctx.machine
              .writeGitHubCredentials(place.running, made.github)
              .pipe(launchStepTimed(LAUNCH_STEP.GITHUB_TOKEN)),
      ],
      { concurrency: "unbounded", discard: true },
    ).pipe(Effect.withSpan("web/runnerLaunchReady"));

    const { handle } = yield* ctx.machine.launchRunner(place.running, {
      env: made.env,
      userId: ctx.userId,
      agentId: agent.id,
      name: place.name,
      runnerDigests: place.runnerDigests,
      layout,
      skills,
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

          const opened = made.opening === undefined ? [] : [lineMissed(made.opening.line, missed)];

          if (layout.linesRead) {
            const configQueued = yield* queueRunnerLine(ctx.userId, {
              agentId: agent.id,
              launch: made.firstSequence,
              text: JSON.stringify(config),
            });

            if (Option.isNone(configQueued)) {
              return yield* new LaunchRefused({ reason: "no agent" });
            }

            yield* queued(ctx, agent, made.firstSequence, opened, {
              files: first?.files ?? [],
              handed: made.opening?.handed ?? Option.none(),
            });

            return undefined;
          }

          return [config, ...opened].map(line).join("");
        }),
      abandon: () =>
        Effect.andThen(
          layout.linesRead && first !== undefined
            ? withdrawRunnerLine(ctx.userId, agent.id, first.line.uuid)
            : Effect.void,
          launching(made.firstSequence),
        ),
    });

    if (made.opening !== undefined && !layout.linesRead) yield* made.opening.taken;

    if (made.rewind !== undefined) {
      yield* clearNativeRewindHanded(agent.conversationId, made.rewind).pipe(
        Effect.tapError(() =>
          Effect.ignore(Effect.andThen(ctx.machine.kill(handle), launching(made.firstSequence))),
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
          repository: agent.homeRepository,
          harness: ctx.harness.harness,
        }),
        machine: place.running.machine,
        ...(path === undefined ? undefined : { path }),
      },
    }),
  );

export const noteFolded = (
  ctx: RunnerContext,
  agent: Agent,
  sessionId: string,
  made: PreparedLaunch,
  sourceMissed: boolean | undefined,
) =>
  Effect.gen(function* () {
    const { opening } = made;

    if (sourceMissed !== true) return made;

    if (opening === undefined) {
      yield* waitingNoted(ctx, agent, sessionId);

      return made;
    }

    const { line } = opening;

    if (line.type !== INPUT_LINE.MESSAGE || line.uuid === undefined) return made;

    const note = yield* sourceMissedNoted(
      ctx,
      agent,
      sessionId,
      yield* awaitedBy(agent, line.uuid),
    );

    if (note === undefined || line.content.some(isNoteBlock(note))) return made;
    const content: readonly ContentBlock[] = [{ type: "text", text: note }, ...line.content];

    return { ...made, opening: { ...opening, line: { ...line, content } } };
  });

export const staleWarm = (
  ctx: RunnerContext,
  agent: Agent,
  layout: MachineLayout,
  kind: AgentMachineKind,
  runner: RunnerMark,
  turnRunning: boolean,
) =>
  Effect.gen(function* () {
    if (runner.fingerprint === undefined || turnRunning) return false;
    const credential = yield* ctx.harness.launch(agent, layout);

    const now = launchFingerprint(
      credential,
      yield* ctx.options.integrations(agent),
      permissionModeOf(agent),
      yield* environmentStampsOf(agent, kind),
      yield* resolvedInstructionsOf(agent),
      yield* parallelTurnsOf(ctx, agent, credential),
    );

    return now !== runner.fingerprint;
  });
