import type { DatabaseServices } from "@repo/database/core/query";
import {
  claimCredentialRenewal,
  credentialRenewedAt,
  releaseCredentialRenewal,
} from "@repo/database/models/sandbox-terminal-lease";
import { AGENT_MACHINE } from "@repo/features/agent-wire";
import { GITHUB_ACCESS } from "@repo/features/github-repositories-wire";
import { type SandboxRegistry, SandboxUnavailable } from "@repo/sandbox";
import { Effect, Option } from "effect";
import type { HttpClient } from "effect/http";
import { recordedSandboxName } from "../agents/agent-sandbox-open.js";
import type { AgentImage } from "../agents/coder-host/agent-image.js";
import { agentRepositoryToken, repositoryCredentialOf } from "../agents/coder-host/checkout.js";
import { recordedSandboxUse } from "../agents/sandbox-use.js";
import { AgentSandbox, agentSandboxLayer } from "../agents/terminal/agent-sandbox.js";
import { relayReachedAgent } from "../agents/terminal/sandbox-reach.js";
import { workspaceEnvironmentOf } from "../agents/workspace-environment.js";
import type { HostedEnvironment } from "../environment.js";
import type { GitHubApp } from "../github/github-app.js";
import { logStoreFailure } from "../http/store-failure.js";
import type { RelayDependencies } from "./relay.js";

const TERMINAL_STREAM_UNAVAILABLE = "a sandbox's terminal has no stream to attach to";

export type RelayServices =
  | DatabaseServices
  | HostedEnvironment
  | HttpClient.HttpClient
  | GitHubApp
  | AgentImage
  | SandboxRegistry;

export const relayDependencies: Effect.Effect<RelayDependencies, never, RelayServices> = Effect.gen(
  function* () {
    const context = yield* Effect.context<RelayServices>();

    const run = <A, E>(effect: Effect.Effect<A, E, RelayServices>) =>
      Effect.provideContext(effect, context);

    const sandbox = yield* Effect.provide(
      Effect.gen(function* () {
        return yield* AgentSandbox;
      }),
      agentSandboxLayer,
    );

    return {
      reach: (userId, agentId) =>
        run(
          Effect.gen(function* () {
            const reached = yield* relayReachedAgent(userId, agentId);

            if (Option.isNone(reached)) return Option.none();
            const { agent, sessionId } = reached.value;
            const target = { userId: agent.userId, conversationId: agent.conversationId };

            return Option.some({
              userId: agent.userId,
              conversationId: agent.conversationId,
              sessionId,
              repositoryCredential: run(
                Effect.map(agentRepositoryToken(target, agent), repositoryCredentialOf),
              ),
              memberToken: agent.githubAccess === GITHUB_ACCESS.TOKEN,
              environment: run(workspaceEnvironmentOf(agent, AGENT_MACHINE.VERCEL)),
              machine: agent.machine ?? AGENT_MACHINE.VERCEL,
            });
          }),
        ),
      sandbox,
      connect: () => Effect.fail(new SandboxUnavailable({ detail: TERMINAL_STREAM_UNAVAILABLE })),
      touch: (sessionId) =>
        run(
          Effect.flatMap(recordedSandboxName(sessionId), (sandboxName) =>
            sandboxName === undefined ? Effect.void : recordedSandboxUse(sandboxName),
          ),
        ),
      claimRenewal: (conversationId, sandboxSessionId, now, renewedBefore) =>
        run(claimCredentialRenewal(conversationId, sandboxSessionId, now, renewedBefore)).pipe(
          Effect.tapError(logStoreFailure),
          Effect.orElseSucceed(() => false),
        ),
      renewedAt: (conversationId, sandboxSessionId) =>
        run(credentialRenewedAt(conversationId, sandboxSessionId)).pipe(
          Effect.catch(() =>
            Effect.as(
              Effect.logWarning("a terminal's credential renewal was not read"),
              Option.none(),
            ),
          ),
        ),
      releaseRenewal: (conversationId, sandboxSessionId, claimedAt) =>
        run(releaseCredentialRenewal(conversationId, sandboxSessionId, claimedAt)).pipe(
          Effect.catch(() => Effect.logWarning("a terminal's credential claim was not given back")),
        ),
    };
  },
);
