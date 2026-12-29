import { LAUNCH_PATH, type LaunchPath } from "@repo/agent-runner/protocol";
import type { DatabaseServices } from "@repo/database/core/query";
import { readAgentRepositories } from "@repo/database/models/agent-repositories";
import { type Agent, hasRepository, readAgent } from "@repo/database/models/agent-store";
import { readInstallScript } from "@repo/database/models/workspace-sandbox-script-store";
import type { ConversationTarget } from "@repo/database/models/writer";
import { AGENT_KIND, AGENT_MACHINE, type AgentMachineKind } from "@repo/features/agent-wire";
import { HARNESS_SPEC } from "@repo/features/harness-spec";
import { failureKind } from "@repo/runtime/effect";
import type { SandboxFile } from "@repo/sandbox";
import { sameRepository } from "@repo/wire";
import { Deferred, Effect, Option } from "effect";
import type { HostedEnvironment } from "../../environment.js";
import {
  recordServerEvent,
  SERVER_EVENT,
  type SERVER_HANDOFF_PATH,
} from "../../events/server-events.js";
import { afterResponse } from "../../http/after-response.js";
import { copiesInBackground } from "../agent-repository-copy.js";
import type { MachineLayout, ResumedPlace, SandboxSetup } from "../machine/agent-machine.js";
import { takesWorkspaceSetup } from "../machine/in-sandbox.js";
import { repositoryFolderOf } from "../repository-folder.js";
import { agentPlacedSandbox } from "../sandbox-placement.js";
import { recordedSandboxBootFailed } from "../sandbox-use.js";
import { rerunKeptActions } from "../terminal/agent-sandbox.js";
import { savedSetups } from "../worked-repositories.js";
import { connectedRepositories } from "../workspace-drive.js";
import { workspaceEnvironmentOf } from "../workspace-environment.js";
import { runningLogId } from "./agent-log.js";
import { agentRepositoryRead, type CheckoutServices } from "./checkout.js";
import { nativeSkillFiles } from "./native-skills.js";
import type { PaidLaunch, RunnerContext } from "./runner-context.js";
import { launch, launchCredentials, noteFolded, prepared } from "./runner-launch.js";
import type { OpenedLine } from "./runner-lines.js";
import type { RunnerMessage } from "./runner-message.js";
import { type ResumedSession, resumedSessionOf, resumedSessionWhen } from "./runner-resume.js";
import { nativeSkills, relaunchedSkills } from "./skills.js";

const repositorySetupsOf = (userId: string, agent: Agent) =>
  Effect.gen(function* () {
    const { organizationId: workspaceId } = agent;

    const [recorded, copied, saved] = yield* Effect.all(
      [readAgentRepositories(userId, agent.id), copiesInBackground, savedSetups(agent)],
      { concurrency: "unbounded" },
    );

    const connected = copied
      ? yield* connectedRepositories({ workspaceId, userId: agent.userId }).pipe(
          Effect.catch((failure) =>
            Effect.as(
              Effect.logWarning(
                `an agent's boot runs its own repositories' setup alone: ${failure._tag}`,
              ),
              [],
            ),
          ),
        )
      : [];

    const own = recorded.map(({ repository }) => repository);

    const others = connected
      .map(({ fullName }) => fullName)
      .filter((fullName) => !own.some((each) => sameRepository(each, fullName)));

    return [...own, ...others].flatMap((repository) =>
      saved
        .filter((setup) => sameRepository(setup.repository, repository))
        .map(({ script }) => ({
          repository,
          folder: repositoryFolderOf(agent, repository),
          script,
        })),
    );
  });

function sandboxSetupOf(userId: string, agent: Agent, machine: AgentMachineKind) {
  return Effect.gen(function* () {
    if (!takesWorkspaceSetup(agent, machine) || agent.kind === AGENT_KIND.MANAGER) return undefined;

    const [install, repositories] = yield* Effect.all(
      [readInstallScript(agent.organizationId), repositorySetupsOf(userId, agent)],
      { concurrency: "unbounded" },
    );

    if (Option.isNone(install) && repositories.length === 0) return undefined;

    return {
      install: Option.getOrUndefined(Option.map(install, (row) => row.script)),
      repositories,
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

const cloudSetupOf = (userId: string, agent: Agent, machine: AgentMachineKind) =>
  Effect.map(Effect.context<CheckoutServices | HostedEnvironment>(), (services) =>
    Effect.provideContext(sandboxSetupOf(userId, agent, machine), services),
  );

function resumedPath(created: boolean, wasUp: boolean): LaunchPath {
  if (created) return LAUNCH_PATH.FRESH;

  return wasUp ? LAUNCH_PATH.RELAUNCHED : LAUNCH_PATH.RESUMED;
}

const installedSkillFiles = (target: ConversationTarget, agent: Agent, layout: MachineLayout) => {
  const upload = layout.skillsUpload;

  return upload === undefined
    ? Effect.succeed<readonly SandboxFile[]>([])
    : Effect.map(nativeSkills(target, agent), (skills) =>
        skills.length === 0 ? [] : nativeSkillFiles(skills, upload),
      );
};

const relaunchedSkillFiles = (target: ConversationTarget, agent: Agent, layout: MachineLayout) => {
  const upload = layout.skillsUpload;

  return upload === undefined
    ? Effect.succeed<readonly SandboxFile[]>([])
    : Effect.map(
        relaunchedSkills(target, agent),
        Option.match({ onNone: () => [], onSome: (skills) => nativeSkillFiles(skills, upload) }),
      );
};

const discardedWhereAgentGone = (ctx: RunnerContext, agent: Agent, sessionId: string) =>
  Effect.gen(function* () {
    if (Option.isSome(yield* readAgent(ctx.userId, agent.id))) return;
    const found = yield* ctx.machine.findPlace(ctx.userId, sessionId);

    if (Option.isSome(found)) yield* ctx.machine.discard(found.value);
  }).pipe(
    Effect.catch((failure) =>
      Effect.logWarning(`a deleted agent's place was not discarded: ${failureKind(failure)}`),
    ),
  );

export const openedPlace = (
  ctx: RunnerContext,
  agent: Agent,
  sessionId: string,
  layout: MachineLayout,
  first: RunnerMessage | undefined,
  paid: PaidLaunch,
) =>
  Effect.scoped(
    Effect.gen(function* () {
      const target: ConversationTarget = {
        userId: ctx.userId,
        conversationId: agent.conversationId,
      };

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

      const skillFiles = yield* Effect.cached(
        Effect.provideContext(installedSkillFiles(target, agent, layout), services),
      );

      const credentials = yield* Effect.cached(
        Effect.provideContext(launchCredentials(ctx, agent, repositoryToken), services),
      );

      yield* ctx.machine.open(
        {
          session: sessionId,
          target,
          agent,
          harness: HARNESS_SPEC[ctx.harness.harness].name,
          repositoryToken,
          setup: Effect.provideContext(sandboxSetupOf(ctx.userId, agent, kind), services),
          skills: skillFiles,
          credentials,
          beside: Effect.all(
            [
              skillFiles,
              Effect.exit(
                prepared(
                  ctx,
                  agent,
                  sessionId,
                  kind,
                  layout,
                  first,
                  paid,
                  resumedSessionOf(
                    ctx,
                    agent,
                    layout,
                    !HARNESS_SPEC[ctx.harness.harness].sessions.inPlace,
                  ),
                  undefined,
                  credentials,
                ),
              ),
            ],
            { concurrency: "unbounded" },
          ),
        },
        (opened, [skills, made]) =>
          Effect.andThen(
            Effect.logInfo(`A ${HARNESS_SPEC[ctx.harness.harness].name} launch opened its sandbox`),
            Effect.flatMap(
              Effect.flatMap(made, (ready) =>
                noteFolded(ctx, agent, sessionId, ready, opened.sourceMissed),
              ),
              (ready) =>
                launch(
                  ctx,
                  agent,
                  {
                    name: opened.name,
                    running: opened.place,
                    booted: opened.booted,
                  },
                  layout,
                  first,
                  ready,
                  opened.finishCheckout,
                  Effect.succeed(opened.booted === true ? [] : skills),
                  opened.path,
                ),
            ).pipe(Effect.tapError(() => discardedWhereAgentGone(ctx, agent, sessionId))),
          ).pipe(Effect.annotateLogs(runningLogId(opened.place.running))),
      );
    }),
  );

export const relaunched = <PE, PR>(
  ctx: RunnerContext,
  agent: Agent,
  sessionId: string,
  placed: Effect.Effect<ResumedPlace, PE, PR>,
  kind: AgentMachineKind,
  wasUp: boolean,
  layout: MachineLayout,
  sent: RunnerMessage | undefined,
  queuedFirst?: OpenedLine,
  replayed = false,
) =>
  Effect.scoped(
    Effect.gen(function* () {
      const target = { userId: ctx.userId, conversationId: agent.conversationId };
      const created = yield* Deferred.make<boolean>();
      const credential = yield* ctx.harness.launch(agent, layout);

      const [place, made] = yield* Effect.all(
        [
          placed.pipe(
            Effect.tap((place) =>
              Deferred.succeed(
                created,
                !HARNESS_SPEC[ctx.harness.harness].sessions.inPlace && place.created,
              ),
            ),
          ),
          Effect.exit(
            prepared(
              ctx,
              agent,
              sessionId,
              kind,
              layout,
              sent,
              credential,
              replayed
                ? Effect.succeed({ replay: true } satisfies ResumedSession)
                : resumedSessionWhen(ctx, agent, layout, Deferred.await(created)),
              queuedFirst,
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
            rerunKeptActions(api, running, ctx.userId, agent),
          ),
        );
      }

      const readied = made.pipe(Effect.tapError(() => recordedSandboxBootFailed(running.name)));

      yield* Effect.flatMap(readied, (ready) =>
        launch(
          ctx,
          agent,
          {
            name: running.name,
            running,
            runnerDigests: place.runnerDigests,
          },
          layout,
          sent,
          ready,
          Effect.flatMap(cloudSetupOf(ctx.userId, agent, kind), (setup) =>
            ctx.machine.checkOutMissing(running, target, agent, setup, place.setUpDue === true),
          ),
          place.created
            ? installedSkillFiles(target, agent, layout)
            : relaunchedSkillFiles(target, agent, layout),
          resumedPath(place.created, wasUp),
        ),
      ).pipe(Effect.tapError(() => discardedWhereAgentGone(ctx, agent, sessionId)));

      return place;
    }),
  );

export type HandoffPath = (typeof SERVER_HANDOFF_PATH)[keyof typeof SERVER_HANDOFF_PATH];

export const handoffCounted = (
  ctx: RunnerContext,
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
      { userId: ctx.userId, workspaceId: agent.organizationId },
      {
        harness: ctx.harness.harness,
        path,
        turn_running: turnRunning,
        ...(!turnRunning &&
          settledAt !== null && {
            idle_seconds: Math.max(0, Math.round((handedAt - settledAt.getTime()) / 1_000)),
          }),
      },
    ),
  );
