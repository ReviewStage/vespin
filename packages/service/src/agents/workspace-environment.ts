import type { Agent } from "@repo/database/models/agent-store";
import { parseKeyRing } from "@repo/database/models/provider-key-seal";
import { taskKeyOfAgent } from "@repo/database/models/task-number-store";
import { openWorkspaceEnvironment } from "@repo/database/models/workspace-environment-store";
import { AGENT_MACHINE, type AgentMachineKind } from "@repo/features/agent-wire";
import { Effect, Option, Result } from "effect";
import { HostedEnvironment } from "../environment.js";
import { PageLinks } from "../pages/page-links.js";
import { previewNameOf, previewOrigin } from "../previews/preview-links.js";
import { takesWorkspaceSetup } from "./machine/in-sandbox.js";
import { PREVIEW_ORIGIN_VARIABLE } from "./terminal/preview-relay.js";

const NO_ENVIRONMENT: Readonly<Record<string, string>> = {};

function sealedEnvironmentOf(agent: Agent) {
  return Effect.gen(function* () {
    const keys = (yield* HostedEnvironment).providerKeyEncryptionKeys;
    const ring = keys === undefined ? undefined : parseKeyRing(keys);

    if (ring === undefined || Result.isFailure(ring)) return {};

    return yield* openWorkspaceEnvironment(ring.success, agent.organizationId);
  });
}

function previewEnvironmentOf(agent: Agent) {
  return Effect.gen(function* () {
    const sandbox = Option.getOrUndefined(yield* Effect.serviceOption(PageLinks))?.sandbox;

    if (sandbox === undefined) return NO_ENVIRONMENT;
    const key = yield* taskKeyOfAgent(agent.userId, agent.id);

    return Option.match(key, {
      onNone: () => NO_ENVIRONMENT,
      onSome: ({ slug, number }) => ({
        [PREVIEW_ORIGIN_VARIABLE]: previewOrigin(sandbox, previewNameOf(slug, number, agent.id)),
      }),
    });
  });
}

export function workspaceEnvironmentOf(agent: Agent, machine: AgentMachineKind) {
  return Effect.gen(function* () {
    if (!takesWorkspaceSetup(agent, machine)) return NO_ENVIRONMENT;

    const [sealed, preview] = yield* Effect.all(
      [
        sealedEnvironmentOf(agent),
        machine === AGENT_MACHINE.VERCEL
          ? previewEnvironmentOf(agent)
          : Effect.succeed(NO_ENVIRONMENT),
      ],
      { concurrency: "unbounded" },
    );

    return { ...sealed, ...preview };
  });
}
