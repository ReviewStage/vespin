import {
  type AgyToolListing,
  type Harness,
  type IntegrationServer,
  MCP_SERVER,
} from "@repo/agent-runner/protocol";
import { readMemberPreferences } from "@repo/database/models/account-store";
import { type Agent, hasRepository } from "@repo/database/models/agent-store";
import { readNativeSequence } from "@repo/database/models/native-projection-store";
import { readTaskHeader } from "@repo/database/models/task-store";
import { readAccountNames } from "@repo/database/models/workspace-store";
import { listWorkspaceTokenRepositories } from "@repo/database/models/workspace-token-repository-store";
import { TOOL_GATEWAY } from "@repo/features/agent-tools";
import { AGENT_KIND } from "@repo/features/agent-wire";
import type { IntegrationProvider } from "@repo/features/integration-wire";
import { githubWakesOffFrom, workingStyleFrom } from "@repo/settings";
import { Effect, Layer, Option } from "effect";
import { deploymentOrigin } from "../../deployment-origin.js";
import { GitHubApp } from "../../github/github-app.js";
import { logStoreFailure } from "../../http/store-failure.js";
import {
  type ConnectionDoorServices,
  nativeAgentConnections,
  nativeAgentUnconnected,
} from "../../integrations/connection-door.js";
import { GATEWAY_TOOL_LIST } from "../../integrations/tool-gateway.js";
import type { AgentMachine, MachineLayout } from "../machine/agent-machine.js";
import { agentMachinesLayer } from "../machine/agent-machines.js";
import type { SandboxRunner } from "../machine/sandbox-checkout.js";
import { RUNNER_EVENTS_PATH } from "../native-events/runner-events-app.js";
import { RUNNER_LINES_PATH } from "../native-events/runner-lines-app.js";
import { RUNNER_PICTURES_PATH } from "../native-events/runner-pictures-app.js";
import { RUNNER_TOKEN_PATH } from "../native-events/runner-token-app.js";
import { RUNNER_TRANSCRIPTS_PATH } from "../native-events/runner-transcripts-app.js";
import type { AdmittedConversation } from "../sessions/admitted-conversation.js";
import { offeredTools } from "../tool-catalog/catalog.js";
import { standingOfAgent } from "../tool-catalog/gates.js";
import {
  WORKSPACE_MCP_FUNCTION,
  WORKSPACE_MCP_PATH,
  workspaceGatewayMcpUrl,
} from "../workspace-mcp/app.js";
import { workspaceStepOf } from "../written-mentions.js";
import { agentAuthorship, type CommitAuthorship } from "./checkout.js";
import { HARNESS_ADAPTERS } from "./harness-adapter.js";
import { agentCoderInstructions } from "./instructions.js";
import { managerRosterOf } from "./manager-roster.js";
import { type HandedRule, pinnedMemoriesOf } from "./pinned-memory-lines.js";
import {
  type LaunchInstructions,
  type RunnerServices,
  type RunnerSessionsOptions,
  runnerSessions,
} from "./runner-sessions.js";
import { NativeAgentSessions } from "./runtime-sessions.js";

export interface NativeAgentSessionsOptions {
  readonly run: SandboxRunner;
  readonly origin?: () => string | undefined;
}

const agentTaskNumber = (userId: string, agent: Agent) =>
  agent.taskId === null
    ? Effect.succeed(undefined)
    : readTaskHeader(userId, agent.taskId).pipe(
        Effect.map((header) => Option.getOrUndefined(header)?.number),
        Effect.tapError(logStoreFailure),
        Effect.orElseSucceed(() => undefined),
      );

const agentDeveloperName = (agent: Agent) =>
  readAccountNames([agent.userId]).pipe(
    Effect.map((names) => names.get(agent.userId)),
    Effect.tapError(logStoreFailure),
    Effect.orElseSucceed(() => undefined),
  );

const pinnedRules = (agent: Agent) =>
  pinnedMemoriesOf(agent).pipe(
    Effect.tapError(logStoreFailure),
    Effect.orElseSucceed((): readonly HandedRule[] => []),
  );

const managerRoster = (agent: Agent) =>
  managerRosterOf(agent).pipe(
    Effect.tapError(logStoreFailure),
    Effect.orElseSucceed(() => undefined),
  );

const managerRepositories = (userId: string, agent: Agent) =>
  agent.kind !== AGENT_KIND.MANAGER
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
          Effect.logWarning(`a Manager's repositories were not read: ${failure._tag}`),
        ),
        Effect.orElseSucceed(() => undefined),
      );

interface OutsideInstructions {
  readonly authorship: CommitAuthorship | undefined;
  readonly unconnected: readonly IntegrationProvider[];
  readonly connections: readonly string[];
}

const nativeCoderInstructions = (
  userId: string,
  agent: Agent,
  harness: Harness,
  place: Pick<MachineLayout, "checkoutPath" | "sharedFiles">,
) =>
  coderInstructionsWith(
    userId,
    agent,
    harness,
    place,
    Effect.all({
      authorship: hasRepository(agent)
        ? agentAuthorship({ userId, conversationId: agent.conversationId }, agent)
        : Effect.succeed(undefined),
      unconnected: nativeAgentUnconnected(launchAdmitted(userId, agent)),
      connections: nativeAgentConnections(launchAdmitted(userId, agent)),
    }),
  );

export const coderInstructionsWith = <R>(
  userId: string,
  agent: Agent,
  harness: Harness,
  place: Pick<MachineLayout, "checkoutPath" | "sharedFiles">,
  outside: Effect.Effect<OutsideInstructions, never, R>,
) =>
  Effect.gen(function* () {
    const [
      { authorship, unconnected, connections },
      workspace,
      taskNumber,
      developerName,
      standing,
      preferences,
      repositories,
      rules,
      roster,
    ] = yield* Effect.all(
      [
        outside,
        workspaceStepOf(userId, agent.organizationId).pipe(
          Effect.tapError(logStoreFailure),
          Effect.orElseSucceed(() => agent.organizationId),
        ),
        agentTaskNumber(userId, agent),
        agentDeveloperName(agent),
        standingOfAgent(Option.some(agent)),
        readMemberPreferences(agent.userId, agent.organizationId).pipe(
          Effect.tapError(logStoreFailure),
          Effect.orElseSucceed(() => undefined),
        ),
        managerRepositories(userId, agent),
        pinnedRules(agent),
        managerRoster(agent),
      ],
      { concurrency: "unbounded" },
    );

    const workingStyle = workingStyleFrom(preferences?.preferences.workingStyle);

    const text = agentCoderInstructions(agent, {
      authorship,
      workspace,
      developerName,
      taskNumber,
      standing,
      harness,
      place,
      repositories,
      roster,
      unconnected,
      connections,
      rules: rules.map((rule) => rule.text),
      wakesOff: githubWakesOffFrom(preferences?.preferences.githubWakesOff),
      workingStyle,
    });

    const launched: LaunchInstructions = { text, held: { rules, workingStyle } };

    return launched;
  });

function launchAdmitted(userId: string, agent: Agent): AdmittedConversation {
  return {
    caller: userId,
    target: { userId, conversationId: agent.conversationId },
    runtimeSessionId: undefined,
    timeZone: undefined,
  };
}

export function handedIntegrations(
  connections: readonly string[],
  origin: string,
): readonly IntegrationServer[] {
  return connections.length === 0
    ? []
    : [{ name: TOOL_GATEWAY.SERVER, url: workspaceGatewayMcpUrl(origin, connections) }];
}

const nativeIntegrations = (userId: string, agent: Agent, origin: string) =>
  Effect.map(nativeAgentConnections(launchAdmitted(userId, agent)), (names) =>
    handedIntegrations(names, origin),
  );

const GATEWAY_LISTING: AgyToolListing = {
  names: GATEWAY_TOOL_LIST.map((tool) => tool.name),
  readOnly: GATEWAY_TOOL_LIST.flatMap((tool) =>
    tool.annotations?.readOnlyHint === true ? [tool.name] : [],
  ),
};

const agyToolLists = (agent: Agent, integrations: readonly IntegrationServer[]) =>
  Effect.map(standingOfAgent(Option.some(agent)), (standing) => {
    const ours: AgyToolListing = {
      names: offeredTools(standing).map((tool) => tool.name),
      readOnly: [],
    };

    const handed = integrations.some(({ name }) => name === TOOL_GATEWAY.SERVER);

    return Object.fromEntries([
      [MCP_SERVER, ours] as const,
      ...(handed ? [[TOOL_GATEWAY.SERVER, GATEWAY_LISTING] as const] : []),
    ]);
  });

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

      const optionsFor = (
        account: string,
        origin: string,
        harness: Harness,
      ): RunnerSessionsOptions => ({
        userId: account,
        eventsUrl: new URL(RUNNER_EVENTS_PATH, origin).href,
        linesUrl: new URL(RUNNER_LINES_PATH, origin).href,
        mcpUrl: new URL(WORKSPACE_MCP_PATH, origin).href,
        mcpToolTimeoutSeconds: WORKSPACE_MCP_FUNCTION.MAX_DURATION_SECONDS,
        transcriptsUrl: new URL(RUNNER_TRANSCRIPTS_PATH, origin).href,
        picturesUrl: new URL(RUNNER_PICTURES_PATH, origin).href,
        tokenUrl: new URL(RUNNER_TOKEN_PATH, origin).href,
        integrations: (agent) =>
          nativeIntegrations(account, agent, origin).pipe(
            Effect.provideContext(context),
            Effect.withSpan("web/nativeIntegrations"),
          ),
        agyToolLists: (agent, integrations) =>
          agyToolLists(agent, integrations).pipe(
            Effect.provideContext(context),
            Effect.withSpan("web/agyToolLists"),
          ),
        instructions: (agent, place) =>
          nativeCoderInstructions(account, agent, harness, place).pipe(
            Effect.provideContext(context),
            Effect.withSpan("web/nativeCoderInstructions"),
          ),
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
