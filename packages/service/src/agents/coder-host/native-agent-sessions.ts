/**
 * native-agent-sessions.ts -- the native harnesses a web function launches and writes to, as the service the router reads (`runtime-sessions.ts`).
 *
 * Composed by the web functions that ship the runner's bundle
 * (`apps/web/server/native-agents.ts`): each harness's sessions acting for
 * an account, over the function's own services. A launch's runner posts
 * its events to the events route and calls our tools at the MCP server,
 * both under the deployment's own origin; numbers its events from one past
 * the last the store applied of its conversation (`readNativeSequence`);
 * asks the token route for the plan's token, on Codex; is handed each
 * integration its starter's conversation is handed, as an MCP server of its
 * own beside ours (`../workspace-mcp/app.ts`);
 * and runs under our coder instructions, worded for the harness, which
 * names the tools it owns by its own names (`instructions.ts`): Claude
 * Code's appended to its prompt, Codex's as its `developer_instructions`.
 */

import type { Harness } from "@repo/agent-runner/protocol";
import { readAccountPreferences } from "@repo/database/models/account-store";
import { readAgentRepositories } from "@repo/database/models/agent-repositories";
import { type Agent, hasRepository } from "@repo/database/models/agent-store";
import { readNativeSequence } from "@repo/database/models/native-projection-store";
import { readTaskHeader } from "@repo/database/models/task-store";
import { readAccountNames } from "@repo/database/models/workspace-store";
import { listWorkspaceTokenRepositories } from "@repo/database/models/workspace-token-repository-store";
import { AGENT_KIND } from "@repo/features/agent-wire";
import { isChiefOfStaff } from "@repo/features/workspace-managers-model";
import { githubWakesOffFrom } from "@repo/settings";
import { Effect, Layer, Option } from "effect";
import { deploymentOrigin } from "../../deployment-origin.js";
import { GitHubApp } from "../../github/github-app.js";
import { logStoreFailure } from "../../http/store-failure.js";
import {
  type ConnectionDoorServices,
  nativeAgentConnections,
} from "../../integrations/connection-door.js";
import type { AgentMachine, MachineLayout } from "../machine/agent-machine.js";
import { agentMachinesLayer } from "../machine/agent-machines.js";
import type { SandboxRunner } from "../machine/sandbox-checkout.js";
import { RUNNER_EVENTS_PATH } from "../native-events/runner-events-app.js";
import { RUNNER_LINES_PATH } from "../native-events/runner-lines-app.js";
import { RUNNER_PICTURES_PATH } from "../native-events/runner-pictures-app.js";
import { RUNNER_TOKEN_PATH } from "../native-events/runner-token-app.js";
import { RUNNER_TRANSCRIPTS_PATH } from "../native-events/runner-transcripts-app.js";
import { standingOfAgent } from "../tool-catalog/gates.js";
import { WORKSPACE_MCP_PATH, workspaceIntegrationMcpUrl } from "../workspace-mcp/app.js";
import { workspaceStepOf } from "../written-mentions.js";
import { agentAuthorship } from "./checkout.js";
import { HARNESS_ADAPTERS } from "./harness-adapter.js";
import { agentCoderInstructions } from "./instructions.js";
import {
  type RunnerServices,
  type RunnerSessionsOptions,
  runnerSessions,
} from "./runner-sessions.js";
import { NativeAgentSessions } from "./runtime-sessions.js";

export interface NativeAgentSessionsOptions {
  /** Runs one effect on the function's runtime, which the checkout reaches the agent's machine through. */
  readonly run: SandboxRunner;
  /** The deployment's own origin, which the runner reaches us at; none opens no harness. */
  readonly origin?: () => string | undefined;
}

/** The number the agent's task goes by in its workspace, which its link names it by; none where it is not read, and the link names the task's id, or where it stands on no task. */
const agentTaskNumber = (userId: string, agent: Agent) =>
  agent.taskId === null
    ? Effect.succeed(undefined)
    : readTaskHeader(userId, agent.taskId).pipe(
        Effect.map((header) => Option.getOrUndefined(header)?.number),
        Effect.tapError(logStoreFailure),
        Effect.orElseSucceed(() => undefined),
      );

/** The name the agent's starter goes by, which its instructions name them by; none where it is not read, and they are named by id alone. */
const agentDeveloperName = (agent: Agent) =>
  readAccountNames([agent.userId]).pipe(
    Effect.map((names) => names.get(agent.userId)),
    Effect.tapError(logStoreFailure),
    Effect.orElseSucceed(() => undefined),
  );

/** Every repository a Manager works in, its own first, which it is told to make its tasks in; none read for a coder, nor where the read fails, and its row's alone is told. */
const managerRepositories = (userId: string, agent: Agent) =>
  agent.kind !== AGENT_KIND.MANAGER
    ? Effect.succeed(undefined)
    : readAgentRepositories(userId, agent.id).pipe(
        Effect.map((entries) => entries.map((entry) => entry.repository)),
        Effect.tapError(logStoreFailure),
        Effect.orElseSucceed(() => undefined),
      );

/**
 * The repositories a member's Chief of Staff may offer to read: its
 * workspace's own, those its installations reach and those its members
 * added on their tokens, each once whatever its case, never another its
 * member's GitHub reaches; none read for every other agent, nor where
 * GitHub or the store does not answer, and its instructions say so
 * generally.
 */
const chiefOfStaffRepositories = (userId: string, agent: Agent) =>
  !isChiefOfStaff(agent)
    ? Effect.succeed(undefined)
    : Effect.gen(function* () {
        const app = yield* GitHubApp;

        const [throughApp, onTokens] = yield* Effect.all(
          [
            app.workspaceRepositories(agent.organizationId),
            listWorkspaceTokenRepositories(userId, agent.organizationId),
          ],
          { concurrency: "unbounded" },
        );

        const names = [
          ...Option.getOrElse(throughApp, () => []).map((one) => one.fullName),
          ...onTokens.map((row) => row.repository),
        ];

        return names.filter(
          (name, at) =>
            names.findIndex((other) => other.toLowerCase() === name.toLowerCase()) === at,
        );
      }).pipe(
        Effect.tapError((failure) =>
          Effect.logWarning(`a Chief of Staff's repositories were not read: ${failure._tag}`),
        ),
        Effect.orElseSucceed(() => undefined),
      );

/**
 * Our coder instructions for an agent on the harness given, composed on
 * what its row names (`instructions.ts`'s `agentCoderInstructions`): whose its commits are and the
 * co-author trailer where its starter's choice credits one, the workspace its links are written under, the number
 * its task goes by there, its starter's name, and where it stands against our tools' gates, read once (`standingOfAgent`).
 */
const nativeCoderInstructions = (
  userId: string,
  agent: Agent,
  harness: Harness,
  place: Pick<MachineLayout, "checkoutPath" | "sharedFiles">,
) =>
  Effect.gen(function* () {
    const target = { userId, conversationId: agent.conversationId };

    // Note that we read these together, because none waits on another.
    const [
      authorship,
      workspace,
      taskNumber,
      developerName,
      standing,
      preferences,
      repositories,
      workspaceRepositories,
    ] = yield* Effect.all(
      [
        hasRepository(agent) ? agentAuthorship(target, agent) : Effect.succeed(undefined),
        workspaceStepOf(userId, agent.organizationId).pipe(
          Effect.tapError(logStoreFailure),
          Effect.orElseSucceed(() => agent.organizationId),
        ),
        agentTaskNumber(userId, agent),
        agentDeveloperName(agent),
        standingOfAgent(Option.some(agent)),
        // A read that fails leaves every kind on, as an account that chose nothing has them.
        readAccountPreferences(agent.userId).pipe(
          Effect.tapError(logStoreFailure),
          Effect.orElseSucceed(() => undefined),
        ),
        managerRepositories(userId, agent),
        chiefOfStaffRepositories(userId, agent),
      ],
      { concurrency: "unbounded" },
    );

    return agentCoderInstructions(agent, {
      authorship,
      workspace,
      developerName,
      taskNumber,
      standing,
      harness,
      place,
      repositories,
      workspaceRepositories,
      wakesOff: githubWakesOffFrom(preferences?.preferences.githubWakesOff),
    });
  });

/** The integrations an agent is handed as its launch starts, each an MCP server of its own at the service, read as its starter's conversation reads them. */
const nativeIntegrations = (userId: string, agent: Agent, origin: string) =>
  Effect.map(
    nativeAgentConnections({
      caller: userId,
      target: { userId, conversationId: agent.conversationId },
      runtimeSessionId: undefined,
      timeZone: undefined,
    }),
    (names) => names.map((name) => ({ name, url: workspaceIntegrationMcpUrl(origin, name) })),
  );

/** The native harnesses over the function's services, as above, each agent's runner on the machine its row names (`agent-machines.ts`): a cloud sandbox, or its starter's Mac. */
export function nativeAgentSessionsLayer(
  options: NativeAgentSessionsOptions,
): Layer.Layer<
  NativeAgentSessions,
  never,
  Exclude<RunnerServices, AgentMachine> | ConnectionDoorServices
> {
  return Layer.effect(
    NativeAgentSessions,
    Effect.gen(function* () {
      const context = yield* Effect.context<RunnerServices | ConnectionDoorServices>();
      const originOf = options.origin ?? deploymentOrigin;

      /** What every harness's sessions are handed, for the account given and worded for the harness. */
      const optionsFor = (
        account: string,
        origin: string,
        harness: Harness,
      ): RunnerSessionsOptions => ({
        userId: account,
        eventsUrl: new URL(RUNNER_EVENTS_PATH, origin).href,
        linesUrl: new URL(RUNNER_LINES_PATH, origin).href,
        mcpUrl: new URL(WORKSPACE_MCP_PATH, origin).href,
        transcriptsUrl: new URL(RUNNER_TRANSCRIPTS_PATH, origin).href,
        picturesUrl: new URL(RUNNER_PICTURES_PATH, origin).href,
        tokenUrl: new URL(RUNNER_TOKEN_PATH, origin).href,
        integrations: (agent) =>
          nativeIntegrations(account, agent, origin).pipe(
            Effect.provideContext(context),
            Effect.withSpan("web/nativeIntegrations"),
          ),
        instructions: (agent, place) =>
          nativeCoderInstructions(account, agent, harness, place).pipe(
            Effect.provideContext(context),
            Effect.withSpan("web/nativeCoderInstructions"),
          ),
        // One past the last event the store applied, so a relaunch goes on numbering where the last launch stopped.
        nextSequence: (conversationId) =>
          readNativeSequence({ userId: account, conversationId }).pipe(
            Effect.map(Option.match({ onNone: () => 0, onSome: (last) => last + 1 })),
            Effect.provideContext(context),
          ),
      });

      return {
        sessions: (runtime, account) => {
          const origin = originOf();

          if (origin === undefined) return Option.none();
          const options = optionsFor(account, origin, runtime);

          return Option.some(
            runnerSessions(HARNESS_ADAPTERS[runtime](options), options).pipe(
              Effect.provideContext(context),
            ),
          );
        },
      };
    }),
  ).pipe(Layer.provide(agentMachinesLayer({ run: options.run })));
}
