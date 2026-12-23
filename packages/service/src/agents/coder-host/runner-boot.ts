import { LAUNCH_PATH, type LaunchPath } from "@repo/agent-runner/protocol";
import type { DatabaseServices } from "@repo/database/core/query";
import { type Agent, hasRepository, readAgent } from "@repo/database/models/agent-store";
import {
  readInstallScript,
  readRepositorySetup,
} from "@repo/database/models/workspace-sandbox-script-store";
import type { ConversationTarget } from "@repo/database/models/writer";
import { AGENT_MACHINE, type AgentMachineKind } from "@repo/features/agent-wire";
import { HARNESS_SPEC } from "@repo/features/harness-spec";
import { REPOSITORY_SCRIPT_KIND } from "@repo/features/workspace-sandbox-setup-wire";
import { failureKind } from "@repo/runtime/effect";
import type { SandboxFile } from "@repo/sandbox";
import { Deferred, Effect, Option } from "effect";
import type { HostedEnvironment } from "../../environment.js";
import {
  recordServerEvent,
  SERVER_EVENT,
  type SERVER_HANDOFF_PATH,
} from "../../events/server-events.js";
import { afterResponse } from "../../http/after-response.js";
import type { MachineLayout, MachinePlace, SandboxSetup } from "../machine/agent-machine.js";
import { takesWorkspaceSetup } from "../machine/in-sandbox.js";
import { LAUNCH_STEP, launchStepTimed } from "../machine/launch-steps.js";
import { agentPlacedSandbox } from "../sandbox-placement.js";
import { rerunKeptActions } from "../terminal/agent-sandbox.js";
import { workspaceEnvironmentOf } from "../workspace-environment.js";
import { keptFailureWords, runningLogId } from "./agent-log.js";
import { agentRepositoryRead, type CheckoutServices } from "./checkout.js";
import { nativeSkillFiles } from "./native-skills.js";
import type { PaidLaunch, RunnerContext } from "./runner-context.js";
import { failureWords } from "./runner-failure.js";
import { launch, noteFolded, prepared } from "./runner-launch.js";
import type { OpenedLine } from "./runner-lines.js";
import type { RunnerMessage } from "./runner-message.js";
import { type ResumedSession, resumedSessionOf, resumedSessionWhen } from "./runner-resume.js";
import { nativeSkills } from "./skills.js";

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

function resumedPath(created: boolean, wasUp: boolean): LaunchPath {
  if (created) return LAUNCH_PATH.FRESH;

  return wasUp ? LAUNCH_PATH.RELAUNCHED : LAUNCH_PATH.RESUMED;
}

const installedSkillFiles = (target: ConversationTarget, agent: Agent, layout: MachineLayout) => {
  const upload = layout.skillsUpload;

  return upload === undefined
    ? Effect.succeed<readonly SandboxFile[]>([])
    : Effect.map(nativeSkills(target, agent), (skills) => nativeSkillFiles(skills, upload));
};

const writeInstalledSkills = (
  ctx: RunnerContext,
  place: MachinePlace,
  files: readonly SandboxFile[],
) =>
  (files.length === 0
    ? Effect.void
    : ctx.machine.writeFiles(place, files).pipe(launchStepTimed(LAUNCH_STEP.SKILLS_UPLOAD))
  ).pipe(
    Effect.catch((failure) =>
      Effect.logWarning(
        `The installed skills of a ${HARNESS_SPEC[ctx.harness.harness].name} agent were not written: ${keptFailureWords(failureWords(failure))}`,
      ),
    ),
  );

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
  credential: PaidLaunch,
  queuedFirst?: OpenedLine,
  sandboxOpened: Effect.Effect<void> = Effect.void,
  path?: LaunchPath,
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

      yield* ctx.machine.open(
        {
          session: sessionId,
          target,
          agent,
          harness: HARNESS_SPEC[ctx.harness.harness].name,
          repositoryToken,
          setup: Effect.provideContext(sandboxSetupOf(agent, kind), services),
          beside: Effect.all(
            [
              installedSkillFiles(target, agent, layout),
              Effect.exit(
                prepared(
                  ctx,
                  agent,
                  sessionId,
                  kind,
                  layout,
                  first,
                  credential,
                  resumedSessionOf(ctx, agent, layout, ctx.harness.sessionsInPlace !== true),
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
                `A ${HARNESS_SPEC[ctx.harness.harness].name} launch opened its sandbox`,
              ),
              sandboxOpened,
            ),
            Effect.flatMap(
              Effect.flatMap(made, (ready) =>
                noteFolded(ctx, agent, sessionId, ready, opened.sourceMissed),
              ),
              (ready) =>
                launch(
                  ctx,
                  agent,
                  { name: opened.name, running: opened.place, session: sessionId },
                  layout,
                  first,
                  ready,
                  Effect.all(
                    [opened.finishCheckout, writeInstalledSkills(ctx, opened.place, skills)],
                    {
                      concurrency: "unbounded",
                      discard: true,
                    },
                  ),
                  path ?? opened.path,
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
      const target = { userId: ctx.userId, conversationId: agent.conversationId };
      const created = yield* Deferred.make<boolean>();

      const [place, made] = yield* Effect.all(
        [
          placed.pipe(
            Effect.tap((place) =>
              Deferred.succeed(created, ctx.harness.sessionsInPlace !== true && place.created),
            ),
          ),
          Effect.exit(
            Effect.flatMap(ctx.harness.launch(agent, layout), (credential) =>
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
          ctx,
          agent,
          { name: running.name, running, session: sessionId },
          layout,
          sent,
          ready,
          Effect.all(
            [
              Effect.flatMap(cloudSetupOf(agent, kind), (setup) =>
                ctx.machine.checkOutMissing(running, target, agent, setup, place.setUpDue === true),
              ),
              place.created
                ? Effect.flatMap(installedSkillFiles(target, agent, layout), (files) =>
                    writeInstalledSkills(ctx, running, files),
                  )
                : Effect.void,
            ],
            { concurrency: "unbounded", discard: true },
          ),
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
