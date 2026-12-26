import { homeWorkspaceOf } from "@repo/database/models/home-workspace";
import { parseKeyRing, sealProviderKey } from "@repo/database/models/provider-key-seal";
import { saveProviderKey } from "@repo/database/models/provider-key-store";
import { memberWorkspaceIds } from "@repo/database/models/workspace-store";
import {
  type FastAccess,
  PROVIDER_KEY_KIND,
  PROVIDER_KEY_PROVIDER,
  type ProviderKeyProvider,
} from "@repo/features/provider-key-wire";
import { Effect, Redacted, Result } from "effect";

const FIXTURE_RING = `1:${Buffer.alloc(32, 3).toString("base64")}`;

export const AGENT_KEY_RING = Redacted.make(FIXTURE_RING);

const agentKeyFixture = (provider: ProviderKeyProvider) => `${provider}-agent-key-fixture`;

export const homeWorkspaceIdOf = (userId: string) =>
  Effect.flatMap(homeWorkspaceOf(userId), (workspaceId) =>
    workspaceId === undefined
      ? Effect.die(new Error("the account belongs to no workspace"))
      : Effect.succeed(workspaceId),
  );

interface AgentKeysSaved {
  readonly workspaceId?: string;
  readonly providers?: readonly ProviderKeyProvider[];
  readonly anthropicFast?: FastAccess | null;
}

export const connectAgentApiKeys = (userId: string, saved: AgentKeysSaved = {}) =>
  Effect.gen(function* () {
    const ring = parseKeyRing(AGENT_KEY_RING);

    if (Result.isFailure(ring)) return yield* Effect.die(new Error("the fixture ring is no ring"));
    const providers = saved.providers ?? Object.values(PROVIDER_KEY_PROVIDER);

    const workspaces =
      saved.workspaceId === undefined ? yield* memberWorkspaceIds(userId) : [saved.workspaceId];

    if (workspaces.length === 0) {
      return yield* Effect.die(new Error("the account belongs to no workspace to save keys in"));
    }

    for (const workspaceId of workspaces) {
      for (const provider of providers) {
        const owner = { userId, provider, kind: PROVIDER_KEY_KIND.API_KEY };
        yield* saveProviderKey({
          userId,
          workspaceId,
          provider,
          kind: owner.kind,
          sealed: sealProviderKey(ring.success, owner, Redacted.make(agentKeyFixture(provider))),
          hint: "sk-…ture",
          fastAccess:
            provider === PROVIDER_KEY_PROVIDER.ANTHROPIC ? (saved.anthropicFast ?? null) : null,
          now: new Date(0),
        });
      }
    }
  });
