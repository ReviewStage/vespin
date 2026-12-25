import type { DatabaseServices } from "@repo/database/core/query";
import { AGENT_PORTS_FORWARDING } from "@repo/features/contract";
import type { SandboxRegistry } from "@repo/sandbox";
import { Effect, type Layer } from "effect";
import type { HttpClient } from "effect/http";
import type { HostedEnvironment } from "../environment.js";
import { HOSTED_REFUSAL, type UserIdResolver } from "../http/http-effect.js";
import { accountMiddleware, hosted } from "../orpc/base.js";
import {
  forwardedAgentPorts,
  listAgentPorts,
  shareAgentPort,
  sharedAgentPort,
  unshareAgentPort,
} from "./agent-ports.js";
import { sandboxLetGo } from "./coder-host/runner-sessions.js";
import type { AgentSandbox } from "./terminal/agent-sandbox.js";
import { reachedAgentSession } from "./terminal/sandbox-reach.js";

export interface AgentPortsProcedureSeams {
  resolveUserId: UserIdResolver;
  readonly sandbox: Layer.Layer<
    AgentSandbox,
    never,
    HttpClient.HttpClient | DatabaseServices | HostedEnvironment | SandboxRegistry
  >;
}

export function agentPortsProcedures(seams: AgentPortsProcedureSeams) {
  const signedIn = hosted.agentPorts.use(accountMiddleware(seams.resolveUserId));

  return {
    list: signedIn.list.effect(function* ({ input, context }) {
      const answer = yield* Effect.provide(
        input.forwarding === undefined || input.forwarder === undefined
          ? listAgentPorts(context.userId, input.id)
          : forwardedAgentPorts(context.userId, input.id, {
              forwarding: input.forwarding,
              forwarder: input.forwarder,
            }),
        seams.sandbox,
      );

      if (input.forwarding === AGENT_PORTS_FORWARDING.OFF && answer.running) {
        const { sessionId } = yield* reachedAgentSession(context.userId, input.id);

        if (sessionId !== undefined) yield* sandboxLetGo(sessionId);
      }

      return answer;
    }),
    share: signedIn.share.effect(function* ({ input, context }) {
      return yield* Effect.provide(
        shareAgentPort(context.userId, input.params.id, input.body.port).pipe(
          Effect.catchTag("PortsUnrouted", () => Effect.fail(HOSTED_REFUSAL.UPSTREAM_ERROR)),
          Effect.catchTag("PreviewLinksMissing", () => Effect.fail(HOSTED_REFUSAL.NOT_PERMITTED)),
        ),
        seams.sandbox,
      );
    }),
    unshare: signedIn.unshare.effect(function* ({ input, context }) {
      return yield* Effect.provide(
        unshareAgentPort(context.userId, input.id).pipe(
          Effect.catchTag("PortsUnrouted", () => Effect.fail(HOSTED_REFUSAL.UPSTREAM_ERROR)),
        ),
        seams.sandbox,
      );
    }),
    shared: signedIn.shared.effect(function* ({ input, context }) {
      return yield* Effect.provide(sharedAgentPort(context.userId, input.id), seams.sandbox);
    }),
  };
}
