import type { DatabaseServices } from "@repo/database/core/query";
import { AGENT_PLACE } from "@repo/database/models/agent-place";
import {
  type AgentSandboxSite,
  agentSandboxSiteOf,
  placedCloudAgentSandboxProvider,
  sessionSandboxProviderOf,
} from "@repo/database/models/agent-sandbox-placement";
import { sessionAgentOf, sessionSandboxOf } from "@repo/database/models/agent-session-sandboxes";
import { readWorkspaceSandboxProvider } from "@repo/database/models/workspace-sandbox-provider-store";
import { FEATURE_FLAG } from "@repo/features/feature-flags";
import {
  SANDBOX_PLACEMENT,
  Sandbox,
  type SandboxPlacement,
  SandboxRegistry,
  type SandboxRegistryService,
  type SandboxService,
  SandboxUnavailable,
} from "@repo/sandbox";
import { SANDBOX_PROVIDER, type SandboxProviderKey } from "@repo/wire";
import { Effect, Option } from "effect";
import { featureEnabled } from "../providers/feature-flags.js";

const SERVICE_DISTINCT_ID = "vespin-service";

const PLACEMENT = {
  UNREAD: "the agent's sandbox placement could not be read",
  UNKNOWN: "the agent is placed on a sandbox provider this deployment does not know",
  ON_DEVICE: "the agent runs on a device with no sandbox provider",
  UNOWNED: "the session records no sandbox and belongs to no agent, so it has no provider",
} as const;

function unavailable(detail: string, retryable: boolean): SandboxUnavailable {
  return new SandboxUnavailable({ retryable, detail });
}

const storeRead = <A, E, R>(effect: Effect.Effect<A, E, R>) =>
  Effect.mapError(effect, () => unavailable(PLACEMENT.UNREAD, true));

function cloudPlaceable(
  registry: SandboxRegistryService,
  provider: SandboxProviderKey | undefined,
): SandboxProviderKey | undefined {
  return provider !== undefined && registry.entry(provider)?.cloudPlaceable === true
    ? provider
    : undefined;
}

const flaggedProvider = (
  registry: SandboxRegistryService,
  userId: string,
  organizationId: string,
) =>
  Effect.map(featureEnabled(FEATURE_FLAG.SANDBOX_INSTABOX, userId, organizationId), (on) =>
    on ? cloudPlaceable(registry, SANDBOX_PROVIDER.INSTABOX) : undefined,
  );

const cloudDefault = (registry: SandboxRegistryService, userId: string, organizationId: string) =>
  Effect.flatMap(storeRead(readWorkspaceSandboxProvider(organizationId)), (chosen) => {
    const placeable = cloudPlaceable(registry, chosen);

    return placeable === undefined
      ? Effect.map(
          flaggedProvider(registry, userId, organizationId),
          (trying) => trying ?? registry.deploymentDefault,
        )
      : Effect.succeed(placeable);
  });

const placed = (agentId: string, unplaced: SandboxProviderKey) =>
  Effect.flatMap(storeRead(placedCloudAgentSandboxProvider(agentId, unplaced)), (provider) =>
    Option.isSome(provider) && provider.value !== null
      ? Effect.succeed(provider.value)
      : Effect.fail(unavailable(PLACEMENT.UNKNOWN, false)),
  );

const unplacedProvider = (registry: SandboxRegistryService, site: AgentSandboxSite) => {
  const forked = cloudPlaceable(registry, site.forkProvider ?? undefined);

  return forked === undefined
    ? cloudDefault(registry, site.userId, site.organizationId)
    : Effect.succeed(forked);
};

const cloudPlacement = (site: AgentSandboxSite, provider: SandboxProviderKey) =>
  ({
    kind: SANDBOX_PLACEMENT.CLOUD,
    provider,
    organizationId: site.organizationId,
  }) satisfies SandboxPlacement;

const placementSite = (agentId: string) =>
  Effect.flatMap(storeRead(agentSandboxSiteOf(agentId)), (site) =>
    Option.isNone(site)
      ? Effect.fail(unavailable(PLACEMENT.UNREAD, false))
      : Effect.succeed(site.value),
  );

const devicePlacement = ({ provider, userId, place }: AgentSandboxSite) =>
  provider === null || place.kind !== AGENT_PLACE.DEVICE
    ? Effect.fail(unavailable(PLACEMENT.ON_DEVICE, false))
    : Effect.succeed({
        kind: SANDBOX_PLACEMENT.DEVICE,
        provider,
        userId,
        deviceId: place.deviceId,
      } satisfies SandboxPlacement);

export const agentSandboxPlacement = (
  agentId: string,
): Effect.Effect<SandboxPlacement, SandboxUnavailable, DatabaseServices | SandboxRegistry> =>
  Effect.gen(function* () {
    const registry = yield* SandboxRegistry;
    const site = yield* placementSite(agentId);

    if (site.place.kind !== AGENT_PLACE.CLOUD) return yield* devicePlacement(site);

    return cloudPlacement(site, site.provider ?? (yield* unplacedProvider(registry, site)));
  });

export const agentSandboxPlaced = (
  agentId: string,
): Effect.Effect<SandboxPlacement, SandboxUnavailable, DatabaseServices | SandboxRegistry> =>
  Effect.gen(function* () {
    const registry = yield* SandboxRegistry;
    const site = yield* placementSite(agentId);

    if (site.place.kind !== AGENT_PLACE.CLOUD) return yield* devicePlacement(site);

    return cloudPlacement(
      site,
      site.provider ?? (yield* placed(agentId, yield* unplacedProvider(registry, site))),
    );
  });

export const agentPlacedSandbox = (
  agentId: string,
): Effect.Effect<SandboxService, SandboxUnavailable, DatabaseServices | SandboxRegistry> =>
  Effect.gen(function* () {
    const placement = yield* agentSandboxPlacement(agentId);

    return yield* (yield* SandboxRegistry).open(placement);
  });

export const agentOpenedSandbox = (
  agentId: string,
): Effect.Effect<SandboxService, SandboxUnavailable, DatabaseServices | SandboxRegistry> =>
  Effect.gen(function* () {
    const placement = yield* agentSandboxPlaced(agentId);

    return yield* (yield* SandboxRegistry).open(placement);
  });

export const sessionPlacedSandbox = (
  sessionId: string,
): Effect.Effect<SandboxService, SandboxUnavailable, DatabaseServices | SandboxRegistry> =>
  Effect.gen(function* () {
    const registry = yield* SandboxRegistry;
    const recorded = yield* storeRead(sessionSandboxProviderOf(sessionId));

    if (Option.isNone(recorded)) {
      const agent = yield* storeRead(sessionAgentOf(sessionId));

      return yield* Option.isSome(agent)
        ? agentPlacedSandbox(agent.value)
        : unavailable(PLACEMENT.UNOWNED, false);
    }

    if (recorded.value === null) return yield* unavailable(PLACEMENT.UNKNOWN, false);

    if (registry.entry(recorded.value)?.cloudPlaceable === false) {
      const stored = yield* storeRead(sessionSandboxOf(sessionId));

      if (Option.isNone(stored)) return yield* unavailable(PLACEMENT.UNREAD, false);

      return yield* agentPlacedSandbox(stored.value.agentId);
    }

    return yield* registry.cloud(recorded.value);
  });

export const onAgentSandbox = <A, E, R>(
  agentId: string,
  use: Effect.Effect<A, E, R>,
): Effect.Effect<
  A,
  E | SandboxUnavailable,
  Exclude<R, Sandbox> | DatabaseServices | SandboxRegistry
> => Effect.flatMap(agentPlacedSandbox(agentId), (api) => Effect.provideService(use, Sandbox, api));

export const onSessionSandbox = <A, E, R>(
  sessionId: string,
  use: Effect.Effect<A, E, R>,
): Effect.Effect<
  A,
  E | SandboxUnavailable,
  Exclude<R, Sandbox> | DatabaseServices | SandboxRegistry
> =>
  Effect.flatMap(sessionPlacedSandbox(sessionId), (api) =>
    Effect.provideService(use, Sandbox, api),
  );

export const onProviderSandbox = <A, E, R>(
  provider: SandboxProviderKey,
  use: Effect.Effect<A, E, R>,
): Effect.Effect<A, E | SandboxUnavailable, Exclude<R, Sandbox> | SandboxRegistry> =>
  Effect.flatMap(SandboxRegistry, (registry) =>
    Effect.flatMap(registry.cloud(provider), (api) => Effect.provideService(use, Sandbox, api)),
  );

export const workspaceSandboxProvider = (
  organizationId: string,
): Effect.Effect<SandboxProviderKey, SandboxUnavailable, DatabaseServices | SandboxRegistry> =>
  Effect.flatMap(SandboxRegistry, (registry) =>
    cloudDefault(registry, SERVICE_DISTINCT_ID, organizationId),
  );

export const onAccountSandbox = <A, E, R>(
  use: Effect.Effect<A, E, R>,
): Effect.Effect<A, E, Exclude<R, Sandbox> | SandboxRegistry> =>
  Effect.flatMap(SandboxRegistry, (registry) =>
    Effect.flatMap(Effect.orDie(registry.cloud(registry.deploymentDefault)), (api) =>
      Effect.provideService(use, Sandbox, api),
    ),
  );
