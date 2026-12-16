import {
  type AgyToolListing,
  type Harness,
  type IntegrationServer,
  MCP_SERVER,
} from "@repo/agent-runner/protocol";
import { readAccountPreferences } from "@repo/database/models/account-store";
import { type Agent, hasRepository } from "@repo/database/models/agent-store";
import { readNativeSequence } from "@repo/database/models/native-projection-store";
import { readTaskHeader } from "@repo/database/models/task-store";
import { listPinnedWorkspaceRules } from "@repo/database/models/workspace-rule-store";
import { readAccountNames } from "@repo/database/models/workspace-store";
import { listWorkspaceTokenRepositories } from "@repo/database/models/workspace-token-repository-store";
import { AGENT_KIND } from "@repo/features/agent-wire";
import { githubWakesOffFrom, workingStyleFrom } from "@repo/settings";
import { Effect, Layer, Option } from "effect";
import { deploymentOrigin } from "../../deployment-origin.js";
import { GitHubApp } from "../../github/github-app.js";
import { logStoreFailure } from "../../http/store-failure.js";
import {
  type ConnectionDoorServices,
  listConnectionTools,
  nativeAgentConnections,
  nativeAgentUnconnected,
} from "../../integrations/connection-door.js";
import type { McpToolSchema } from "../../integrations/mcp-tools.js";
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
  workspaceIntegrationMcpUrl,
} from "../workspace-mcp/app.js";
import { workspaceStepOf } from "../written-mentions.js";
import { agentAuthorship } from "./checkout.js";
import { HARNESS_ADAPTERS } from "./harness-adapter.js";
import { agentCoderInstructions } from "./instructions.js";
import {
  type LaunchInstructions,
  type RunnerServices,
  type RunnerSessionsOptions,
  runnerSessions,
} from "./runner-sessions.js";
import { NativeAgentSessions } from "./runtime-sessions.js";
import type { HandedRule } from "./workspace-rules-lines.js";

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
  listPinnedWorkspaceRules(agent.organizationId).pipe(
    Effect.map((rules): readonly HandedRule[] => rules.map(({ id, text }) => ({ id, text }))),
    Effect.tapError(logStoreFailure),
    Effect.orElseSucceed((): readonly HandedRule[] => []),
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

const nativeCoderInstructions = (
  userId: string,
  agent: Agent,
  harness: Harness,
  place: Pick<MachineLayout, "checkoutPath" | "sharedFiles">,
) =>
  Effect.gen(function* () {
    const target = { userId, conversationId: agent.conversationId };

    const [
      authorship,
      workspace,
      taskNumber,
      developerName,
      standing,
      preferences,
      repositories,
      unconnected,
      rules,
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
        readAccountPreferences(agent.userId).pipe(
          Effect.tapError(logStoreFailure),
          Effect.orElseSucceed(() => undefined),
        ),
        managerRepositories(userId, agent),
        nativeAgentUnconnected(launchAdmitted(userId, agent)),
        pinnedRules(agent),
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
      unconnected,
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

const nativeIntegrations = (userId: string, agent: Agent, origin: string) =>
  Effect.map(nativeAgentConnections(launchAdmitted(userId, agent)), (names) =>
    names.map((name) => ({ name, url: workspaceIntegrationMcpUrl(origin, name) })),
  );

function listingOf(tools: readonly McpToolSchema[]): AgyToolListing {
  return {
    names: tools.map((tool) => tool.name),
    readOnly: tools.flatMap((tool) => (tool.annotations?.readOnlyHint === true ? [tool.name] : [])),
  };
}

const agyToolLists = (userId: string, agent: Agent, integrations: readonly IntegrationServer[]) =>
  Effect.gen(function* () {
    const admitted = launchAdmitted(userId, agent);
    const standing = yield* standingOfAgent(Option.some(agent));

    const listed = yield* Effect.forEach(
      integrations.filter(({ name }) => name !== MCP_SERVER),
      ({ name }) =>
        Effect.map(listConnectionTools(admitted, name), (tools) => [name, tools] as const),
      { concurrency: "unbounded" },
    );

    const ours: AgyToolListing = {
      names: offeredTools(standing).map((tool) => tool.name),
      readOnly: [],
    };

    return Object.fromEntries([
      [MCP_SERVER, ours] as const,
      ...listed.map(([name, tools]) => [name, listingOf(tools)] as const),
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
          agyToolLists(account, agent, integrations).pipe(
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
