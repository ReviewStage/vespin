import { RUNNER_ENV, SECRET_NAMES_SEPARATOR } from "@repo/agent-runner/protocol";
import { memberDb } from "@repo/database/core/scoped-db";
import {
  agentVariableStamps,
  type OpenedAgentEnvironment,
  openAgentEnvironment,
} from "@repo/database/models/agent-environment-store";
import { managerIdOf } from "@repo/database/models/agent-forks";
import type { Agent } from "@repo/database/models/agent-store";
import { parseKeyRing } from "@repo/database/models/provider-key-seal";
import { taskKeyOfAgent } from "@repo/database/models/task-number-store";
import {
  listWorkspaceVariables,
  openWorkspaceEnvironmentNamingSecrets,
} from "@repo/database/models/workspace-environment-store";
import { AGENT_KIND, type AgentMachineKind } from "@repo/features/agent-wire";
import { isChiefOfStaff } from "@repo/features/workspace-managers-model";
import { Effect, Option, Result } from "effect";
import { HostedEnvironment } from "../environment.js";
import { PageLinks } from "../pages/page-links.js";
import { previewNameOfAgent, previewOrigin } from "../previews/preview-links.js";
import { takesPreviews, takesWorkspaceSetup } from "./machine/in-sandbox.js";
import { PREVIEW_ORIGIN_VARIABLE } from "./terminal/preview-relay.js";

const NO_ENVIRONMENT: Readonly<Record<string, string>> = {};

const NO_VARIABLES: OpenedAgentEnvironment = { environment: {}, secrets: [] };

const withoutHandoff = (sealed: Readonly<Record<string, string>>) =>
  Object.fromEntries(Object.entries(sealed).filter(([name]) => name !== RUNNER_ENV.GATEWAY));

const holdsVariables = (agent: Agent) =>
  agent.kind === AGENT_KIND.MANAGER && !isChiefOfStaff(agent);

function sealedEnvironmentOf(agent: Agent, withOwnVariables: boolean) {
  return Effect.gen(function* () {
    const keys = (yield* HostedEnvironment).providerKeyEncryptionKeys;
    const ring = parseKeyRing(keys);

    if (Result.isFailure(ring)) return {};

    const opened = yield* openWorkspaceEnvironmentNamingSecrets(ring.success, agent.organizationId);

    const own =
      withOwnVariables && holdsVariables(agent)
        ? yield* openAgentEnvironment(ring.success, agent.organizationId, managerIdOf(agent))
        : NO_VARIABLES;

    const inherited = opened.secrets.filter((name) => !Object.hasOwn(own.environment, name));

    return withSecretNames({ ...opened.environment, ...own.environment }, [
      ...inherited,
      ...own.secrets,
    ]);
  });
}

function withSecretNames(
  environment: Readonly<Record<string, string>>,
  secrets: readonly string[],
): Readonly<Record<string, string>> {
  const { [RUNNER_ENV.SECRET_NAMES]: _posed, ...rest } = environment;
  const named = secrets.filter((name) => Object.hasOwn(rest, name));

  return named.length === 0
    ? rest
    : { ...rest, [RUNNER_ENV.SECRET_NAMES]: named.join(SECRET_NAMES_SEPARATOR) };
}

function previewEnvironmentOf(agent: Agent) {
  return Effect.gen(function* () {
    const sandbox = Option.getOrUndefined(yield* Effect.serviceOption(PageLinks))?.sandbox;

    if (sandbox === undefined) return NO_ENVIRONMENT;
    const task = yield* taskKeyOfAgent(yield* memberDb(agent.userId), agent.id);

    return {
      [PREVIEW_ORIGIN_VARIABLE]: previewOrigin(sandbox, previewNameOfAgent(agent.id, task)),
    };
  });
}

function environmentOf(agent: Agent, machine: AgentMachineKind, withOwnVariables: boolean) {
  return Effect.gen(function* () {
    if (!takesWorkspaceSetup(agent, machine)) return NO_ENVIRONMENT;

    const [sealed, preview] = yield* Effect.all(
      [
        sealedEnvironmentOf(agent, withOwnVariables),
        takesPreviews(agent, machine)
          ? previewEnvironmentOf(agent)
          : Effect.succeed(NO_ENVIRONMENT),
      ],
      { concurrency: "unbounded" },
    );

    return { ...withoutHandoff(sealed), ...preview };
  });
}

export function workspaceEnvironmentOf(agent: Agent, machine: AgentMachineKind) {
  return environmentOf(agent, machine, false);
}

export function agentEnvironmentOf(agent: Agent, machine: AgentMachineKind) {
  return environmentOf(agent, machine, true);
}

export type VariableStamp = readonly [name: string, setAt: number];

export function environmentStampsOf(agent: Agent, machine: AgentMachineKind) {
  return Effect.gen(function* () {
    if (!takesWorkspaceSetup(agent, machine)) return [];
    const listed = yield* listWorkspaceVariables(agent.organizationId);
    const own = holdsVariables(agent) ? yield* agentVariableStamps(managerIdOf(agent)) : [];

    return [...listed, ...own].map((each): VariableStamp => [each.name, each.updatedAt.getTime()]);
  });
}
