import {
  type AgyToolListing,
  type Harness,
  type IntegrationServer,
  MCP_SERVER,
} from "@repo/agent-runner/protocol";
import { memberDb } from "@repo/database/core/scoped-db";
import { readMemberPreferences } from "@repo/database/models/account-store";
import type { AgentRepositoryEntry } from "@repo/database/models/agent-repositories";
import { type Agent, hasRepository, worksAcrossWorkspace } from "@repo/database/models/agent-store";
import { readNativeSequence } from "@repo/database/models/native-projection-store";
import { readTaskHeader } from "@repo/database/models/task-store";
import { readAccountName } from "@repo/database/models/workspace-store";
import { TOOL_GATEWAY } from "@repo/features/agent-tools";
import type { IntegrationProvider } from "@repo/features/integration-wire";
import { githubWakesOffFrom, workingStyleFrom } from "@repo/settings";
import { Effect, Layer, Option } from "effect";
import { HostedEnvironment } from "../../environment.js";
import { logWorkspaceReadFailure } from "../../github/github-refusal.js";
import { logStoreFailure } from "../../http/store-failure.js";
import {
  type ConnectionDoorServices,
  nativeAgentConnections,
  nativeAgentUnconnected,
} from "../../integrations/connection-door.js";
import { GATEWAY_TOOL_LIST } from "../../integrations/tool-gateway.js";
import { gitProxyUrl } from "../github-credential.js";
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
import { LISTED_GATES, standingOfAgent } from "../tool-catalog/gates.js";
import { workedRepositories } from "../worked-repositories.js";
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
import { prefixTokensOf } from "./prefix-tokens.js";
import {
  type LaunchInstructions,
  type RunnerServices,
  type RunnerSessionsOptions,
  runnerSessions,
} from "./runner-sessions.js";
import { NativeAgentSessions } from "./runtime-sessions.js";

export interface NativeAgentSessionsOptions {
  readonly run: SandboxRunner;
}

const agentTaskNumber = (userId: string, { taskId }: Agent) =>
  taskId === null
    ? Effect.succeed(undefined)
    : Effect.flatMap(memberDb(userId), (db) => readTaskHeader(db, taskId)).pipe(
        Effect.map((header) => Option.getOrUndefined(header)?.number),
        Effect.tapError(logStoreFailure),
        Effect.orElseSucceed(() => undefined),
      );

const agentDeveloperName = (agent: Agent) =>
  readAccountName(agent.userId).pipe(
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

interface OutsideInstructions {
  readonly authorship: CommitAuthorship | undefined;
  readonly unconnected: readonly IntegrationProvider[];
  readonly connections: readonly string[];
  readonly repositories: readonly AgentRepositoryEntry[];
}

const nativeCoderInstructions = (
  userId: string,
  agent: Agent,
  harness: Harness,
  place: Pick<MachineLayout, "cwd" | "checkoutPath" | "sharedFiles">,
) =>
  coderInstructionsWith(
    userId,
    agent,
    harness,
    place,
    Effect.all({
      authorship:
        hasRepository(agent) || worksAcrossWorkspace(agent)
          ? agentAuthorship({ userId, conversationId: agent.conversationId }, agent)
          : Effect.succeed(undefined),
      repositories: workedRepositories(userId, agent).pipe(
        Effect.tapError(logWorkspaceReadFailure),
        Effect.orElseSucceed((): readonly AgentRepositoryEntry[] => []),
      ),
      unconnected: nativeAgentUnconnected(launchAdmitted(userId, agent)),
      connections: nativeAgentConnections(launchAdmitted(userId, agent)),
    }),
  );

export const coderInstructionsWith = <R>(
  userId: string,
  agent: Agent,
  harness: Harness,
  place: Pick<MachineLayout, "cwd" | "checkoutPath" | "sharedFiles">,
  outside: Effect.Effect<OutsideInstructions, never, R>,
) =>
  Effect.gen(function* () {
    const [
      { authorship, unconnected, connections, repositories },
      workspace,
      taskNumber,
      developerName,
      standing,
      preferences,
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
        Effect.flatMap(memberDb(agent.userId), (db) =>
          readMemberPreferences(db, agent.organizationId),
        ).pipe(
          Effect.tapError(logStoreFailure),
          Effect.orElseSucceed(() => undefined),
        ),
        pinnedRules(agent),
        managerRoster(agent),
      ],
      { concurrency: "unbounded" },
    );

    const workingStyle = workingStyleFrom(preferences?.preferences.workingStyle);
    const { deploymentOrigin: origin } = yield* HostedEnvironment;

    const text = agentCoderInstructions(agent, {
      authorship,
      workspace,
      developerName,
      gitProxy: origin === undefined ? undefined : gitProxyUrl(origin),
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
      defaultModel: preferences?.agent,
    });

    const tokens = prefixTokensOf(text, harness, standing, connections.length > 0);
    const launched: LaunchInstructions = { text, held: { rules, workingStyle, tokens } };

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
  Effect.map(standingOfAgent(Option.some(agent), LISTED_GATES), (standing) => {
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
      const { deploymentOrigin: origin } = yield* HostedEnvironment;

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
          if (origin === undefined) return Option.none();
          const options = optionsFor(account, origin, runtime);

          return Option.some(
            runnerSessions(HARNESS_ADAPTERS[runtime].adapter(options), options).pipe(
              Effect.provideContext(context),
            ),
          );
        },
      };
    }),
  ).pipe(Layer.provide(agentMachinesLayer({ run: options.run })));
}
