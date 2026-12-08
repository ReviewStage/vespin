import type { DatabaseServices } from "@repo/database/core/query";
import {
  type AgentSandboxSite,
  agentSandboxSiteOf,
  placedCloudAgentSandboxProvider,
} from "@repo/database/models/agent-sandbox-placement";
import { readWorkspaceSandboxProvider } from "@repo/database/models/workspace-sandbox-provider-store";
import {
  SANDBOX_PLACEMENT,
  type SandboxPlacement,
  SandboxRegistry,
  type SandboxRegistryService,
  SandboxUnavailable,
} from "@repo/sandbox";
import type { SandboxProviderKey } from "@repo/wire";
import { Effect, Option } from "effect";

const PLACEMENT = {
  UNREAD: "the agent's sandbox placement could not be read",
  UNKNOWN: "the agent is placed on a sandbox provider this deployment does not know",
  ON_DEVICE: "the agent runs on a device, which places no cloud sandbox",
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

export const agentSandboxPlacement = (
  agentId: string,
): Effect.Effect<SandboxPlacement, SandboxUnavailable, DatabaseServices | SandboxRegistry> =>
  Effect.gen(function* () {
    const site = yield* storeRead(agentSandboxSiteOf(agentId));

    if (Option.isNone(site)) return yield* unavailable(PLACEMENT.UNREAD, false);

    if (site.value.onDevice) return yield* unavailable(PLACEMENT.ON_DEVICE, false);

    return yield* cloudPlacement(agentId, site.value);
  });
