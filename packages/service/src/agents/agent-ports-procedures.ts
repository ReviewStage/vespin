import type { DatabaseServices } from "@repo/database/core/query";
import { AGENT_PORTS_FORWARDING, hostedOperations } from "@repo/features/contract";
import type { SandboxRegistry } from "@repo/sandbox";
import { Effect, type Layer } from "effect";
import type { HttpClient } from "effect/http";
import type { HostedEnvironment } from "../environment.js";
import { HOSTED_REFUSAL, type UserIdResolver } from "../http/http-effect.js";
import { accountMiddleware, hosted } from "../orpc/base.js";
import { handle } from "../orpc/handle.js";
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
  const resource = hosted.agentPorts.use(accountMiddleware(seams.resolveUserId));

  return resource.router({
    list: handle(hostedOperations["agentPorts.list"], function* ({ input, db }) {
      const answer = yield* Effect.provide(
        input.forwarding === undefined || input.forwarder === undefined
          ? listAgentPorts(db, input.id)
          : forwardedAgentPorts(db, input.id, {
              forwarding: input.forwarding,
              forwarder: input.forwarder,
            }),
        seams.sandbox,
      );

      if (input.forwarding === AGENT_PORTS_FORWARDING.OFF && answer.running) {
        const { sessionId } = yield* reachedAgentSession(db, input.id);

        if (sessionId !== undefined) yield* sandboxLetGo(sessionId);
      }

      return answer;
    }),
    share: handle(hostedOperations["agentPorts.share"], function* ({ input, db }) {
      return yield* Effect.provide(
        shareAgentPort(db, input.params.id, input.body.port).pipe(
          Effect.catchTag("PortsUnrouted", () => Effect.fail(HOSTED_REFUSAL.UPSTREAM_ERROR)),
          Effect.catchTag("PreviewLinksMissing", () => Effect.fail(HOSTED_REFUSAL.NOT_PERMITTED)),
        ),
        seams.sandbox,
      );
    }),
    unshare: handle(hostedOperations["agentPorts.unshare"], function* ({ input, db }) {
      return yield* Effect.provide(
        unshareAgentPort(db, input.id).pipe(
          Effect.catchTag("PortsUnrouted", () => Effect.fail(HOSTED_REFUSAL.UPSTREAM_ERROR)),
        ),
        seams.sandbox,
      );
    }),
    shared: handle(hostedOperations["agentPorts.shared"], function* ({ input, db }) {
      return yield* Effect.provide(sharedAgentPort(db, input.id), seams.sandbox);
    }),
  });
}
