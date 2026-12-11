import type { DatabaseServices } from "@repo/database/core/query";
import {
  claimCredentialRenewal,
  credentialRenewedAt,
  releaseCredentialRenewal,
} from "@repo/database/models/sandbox-terminal-lease";
import { AGENT_SANDBOX_BEAT_KIND } from "@repo/database/schemas/agent-sandbox";
import { AGENT_MACHINE } from "@repo/features/agent-wire";
import { GITHUB_ACCESS } from "@repo/features/github-repositories-wire";
import { Sandbox } from "@repo/sandbox";
import { Effect, Option } from "effect";
import type { HttpClient } from "effect/http";
import { agentSandboxName } from "../agents/agent-sandbox-open.js";
import type { AgentImage } from "../agents/coder-host/agent-image.js";
import { agentRepositoryToken, repositoryCredentialOf } from "../agents/coder-host/checkout.js";
import { connectPty } from "../agents/sandbox-pty.js";
import { recordedSandboxBeat, recordedSandboxBeatReleased } from "../agents/sandbox-use.js";
import { AgentSandbox, agentSandboxLayer } from "../agents/terminal/agent-sandbox.js";
import { hostsNoShell, relayReachedAgent } from "../agents/terminal/sandbox-reach.js";
import { workspaceEnvironmentOf } from "../agents/workspace-environment.js";
import type { HostedEnvironment } from "../environment.js";
import type { GitHubApp } from "../github/github-app.js";
import { HOSTED_REFUSAL } from "../http/http-effect.js";
import { logStoreFailure } from "../http/store-failure.js";
import type { RelayDependencies } from "./relay.js";

export type RelayServices =
  | DatabaseServices
  | HostedEnvironment
  | HttpClient.HttpClient
  | GitHubApp
  | AgentImage
  | Sandbox;

export const relayDependencies: Effect.Effect<RelayDependencies, never, RelayServices> = Effect.gen(
  function* () {
    const context = yield* Effect.context<RelayServices>();
    const sandboxes = yield* Sandbox;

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

            if (hostsNoShell(agent)) return yield* Effect.fail(HOSTED_REFUSAL.NOT_FOUND);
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
            });
          }),
        ),
      sandbox,
      connect: (shell) => connectPty(sandboxes, shell),
      holdSandbox: (sessionId, holder) =>
        run(
          recordedSandboxBeat(agentSandboxName(sessionId), {
            kind: AGENT_SANDBOX_BEAT_KIND.TERMINAL,
            holder,
          }),
        ),
      releaseSandbox: (sessionId, holder) =>
        run(
          recordedSandboxBeatReleased(agentSandboxName(sessionId), {
            kind: AGENT_SANDBOX_BEAT_KIND.TERMINAL,
            holder,
          }),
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
