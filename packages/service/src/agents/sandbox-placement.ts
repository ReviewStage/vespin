import type { DatabaseServices } from "@repo/database/core/query";
import {
  type AgentSandboxSite,
  agentSandboxSiteOf,
  placedCloudAgentSandboxProvider,
  sessionSandboxRecordOf,
} from "@repo/database/models/agent-sandbox-placement";
import { sessionAgentOf } from "@repo/database/models/agent-session-sandboxes";
import { hostMachineOf } from "@repo/database/models/host-sandboxes";
import { readWorkspaceSandboxProvider } from "@repo/database/models/workspace-sandbox-provider-store";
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

const PLACEMENT = {
  UNREAD: "the agent's sandbox placement could not be read",
  UNKNOWN: "the agent is placed on a sandbox provider this deployment does not know",
  ON_DEVICE: "the agent runs on a device, which places no cloud sandbox",
  MACHINE_GONE: "the agent's machine is gone",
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

const cloudDefault = (registry: SandboxRegistryService, organizationId: string) =>
  Effect.map(
    storeRead(readWorkspaceSandboxProvider(organizationId)),
    (chosen) => cloudPlaceable(registry, chosen) ?? registry.deploymentDefault,
  );

const placed = (agentId: string, unplaced: SandboxProviderKey) =>
  Effect.flatMap(storeRead(placedCloudAgentSandboxProvider(agentId, unplaced)), (provider) =>
    Option.isSome(provider) && provider.value !== null
      ? Effect.succeed(provider.value)
      : Effect.fail(unavailable(PLACEMENT.UNKNOWN, false)),
  );

const cloudPlacement = (agentId: string, site: AgentSandboxSite) =>
  Effect.gen(function* () {
    const registry = yield* SandboxRegistry;

    const provider =
      site.provider ?? (yield* placed(agentId, yield* cloudDefault(registry, site.organizationId)));

    return {
      kind: SANDBOX_PLACEMENT.CLOUD,
      provider,
      organizationId: site.organizationId,
    } satisfies SandboxPlacement;
  });

const devicePlacement = (site: AgentSandboxSite) =>
  Effect.gen(function* () {
    if (site.provider !== SANDBOX_PROVIDER.HOST || site.deviceId === null) {
      return yield* unavailable(PLACEMENT.ON_DEVICE, false);
    }

    const machine = yield* storeRead(hostMachineOf(site.userId, site.deviceId));

    if (Option.isNone(machine)) return yield* unavailable(PLACEMENT.MACHINE_GONE, false);

    return {
      kind: SANDBOX_PLACEMENT.DEVICE,
      provider: site.provider,
      userId: site.userId,
      deviceId: site.deviceId,
      arch: machine.value.arch,
    } satisfies SandboxPlacement;
  });

export const agentSandboxPlacement = (
  agentId: string,
): Effect.Effect<SandboxPlacement, SandboxUnavailable, DatabaseServices | SandboxRegistry> =>
  Effect.gen(function* () {
    const site = yield* storeRead(agentSandboxSiteOf(agentId));

    if (Option.isNone(site)) return yield* unavailable(PLACEMENT.UNREAD, false);

    if (site.value.onDevice) return yield* devicePlacement(site.value);

    return yield* cloudPlacement(agentId, site.value);
  });

export const agentPlacedSandbox = (
  agentId: string,
): Effect.Effect<SandboxService, SandboxUnavailable, DatabaseServices | SandboxRegistry> =>
  Effect.gen(function* () {
    const placement = yield* agentSandboxPlacement(agentId);

    return yield* (yield* SandboxRegistry).open(placement);
  });

export const sessionPlacedSandbox = (
  sessionId: string,
): Effect.Effect<SandboxService, SandboxUnavailable, DatabaseServices | SandboxRegistry> =>
  Effect.gen(function* () {
    const registry = yield* SandboxRegistry;
    const recorded = yield* storeRead(sessionSandboxRecordOf(sessionId));

    if (Option.isNone(recorded)) {
      const agent = yield* storeRead(sessionAgentOf(sessionId));

      return yield* Option.isSome(agent)
        ? agentPlacedSandbox(agent.value)
        : registry.cloud(registry.deploymentDefault);
    }

    const { provider, agentId } = recorded.value;

    if (provider === null) return yield* unavailable(PLACEMENT.UNKNOWN, false);

    return yield* registry.cloudProviders.includes(provider)
      ? registry.cloud(provider)
      : agentPlacedSandbox(agentId);
  });

export const onAgentSandbox = <A, E, R>(
  agentId: string,
  use: Effect.Effect<A, E, R>,
): Effect.Effect<
  A,
  E | SandboxUnavailable,
  Exclude<R, Sandbox> | DatabaseServices | SandboxRegistry
> => Effect.flatMap(agentPlacedSandbox(agentId), (api) => Effect.provideService(use, Sandbox, api));

export const onProviderSandbox = <A, E, R>(
  provider: SandboxProviderKey | undefined,
  use: Effect.Effect<A, E, R>,
): Effect.Effect<A, E | SandboxUnavailable, Exclude<R, Sandbox> | SandboxRegistry> =>
  Effect.flatMap(SandboxRegistry, (registry) =>
    Effect.flatMap(registry.cloud(provider ?? registry.deploymentDefault), (api) =>
      Effect.provideService(use, Sandbox, api),
    ),
  );

export const workspaceSandboxProvider = (
  organizationId: string,
): Effect.Effect<SandboxProviderKey, SandboxUnavailable, DatabaseServices | SandboxRegistry> =>
  Effect.flatMap(SandboxRegistry, (registry) => cloudDefault(registry, organizationId));

export const onDeploymentSandbox = <A, E, R>(
  use: Effect.Effect<A, E, R>,
): Effect.Effect<A, E, Exclude<R, Sandbox> | SandboxRegistry> =>
  Effect.flatMap(SandboxRegistry, (registry) =>
    Effect.flatMap(Effect.orDie(registry.cloud(registry.deploymentDefault)), (api) =>
      Effect.provideService(use, Sandbox, api),
    ),
  );
