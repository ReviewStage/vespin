import { DEFAULT_SANDBOX_PROVIDER, type DeviceArch, type SandboxProviderKey } from "@repo/wire";
import type { Provider } from "computesdk";
import { Context, type Duration, Effect, Layer } from "effect";
import {
  computeSandbox,
  type SandboxCreateOptions,
  type SandboxStateReader,
} from "./compute-sandbox.js";
import type { RefusalClassifier } from "./refusal.js";
import { Sandbox, type SandboxService } from "./sandbox.js";
import { type SandboxIds, SandboxUnavailable } from "./vocabulary.js";

export const SANDBOX_PLACEMENT = {
  CLOUD: "cloud",
  DEVICE: "device",
} as const;

export interface CloudPlacement {
  readonly kind: typeof SANDBOX_PLACEMENT.CLOUD;
  readonly provider: SandboxProviderKey;
  readonly organizationId: string;
}

export interface DevicePlacement {
  readonly kind: typeof SANDBOX_PLACEMENT.DEVICE;
  readonly provider: SandboxProviderKey;
  readonly userId: string;
  readonly deviceId: string;
  readonly arch: DeviceArch;
}

export type SandboxPlacement = CloudPlacement | DevicePlacement;

export interface SandboxProviderDeclared {
  readonly ports: readonly number[];
  readonly stop: boolean;
  readonly billed: boolean;
}

export interface SandboxProviderEntry {
  readonly key: SandboxProviderKey;
  readonly open: (placement: SandboxPlacement) => Provider;
  readonly lifetime: Duration.Duration | undefined;
  readonly ids: SandboxIds;
  readonly vcpus: number;
  readonly classify: RefusalClassifier;
  readonly stateOf: SandboxStateReader | undefined;
  readonly createOptions: SandboxCreateOptions;
  readonly declared: SandboxProviderDeclared;
  readonly arch: (placement: SandboxPlacement) => DeviceArch;
  readonly cloudPlaceable: boolean;
}

export interface SandboxRegistryService {
  readonly deploymentDefault: SandboxProviderKey;
  readonly cloudProviders: readonly SandboxProviderKey[];
  readonly entry: (provider: SandboxProviderKey) => SandboxProviderEntry | undefined;
  readonly cloud: (
    provider: SandboxProviderKey,
  ) => Effect.Effect<SandboxService, SandboxUnavailable>;
  readonly open: (placement: SandboxPlacement) => Effect.Effect<SandboxService, SandboxUnavailable>;
}

export class SandboxRegistry extends Context.Service<SandboxRegistry, SandboxRegistryService>()(
  "@repo/sandbox/SandboxRegistry",
) {}

export interface SandboxRegistryOptions {
  readonly deploymentDefault: SandboxProviderKey | undefined;
  readonly unextendedCap: Duration.Duration;
}

function unregistered(provider: SandboxProviderKey): SandboxUnavailable {
  return new SandboxUnavailable({
    retryable: false,
    detail: `this deployment runs no ${provider} sandboxes`,
  });
}

function deviceOnly(provider: SandboxProviderKey): SandboxUnavailable {
  return new SandboxUnavailable({
    retryable: false,
    detail: `${provider} sandboxes run only on a device`,
  });
}

function openedOver(
  entry: SandboxProviderEntry,
  placement: SandboxPlacement,
  options: SandboxRegistryOptions,
): SandboxService {
  return computeSandbox(entry.open(placement), {
    name: entry.key,
    lifetime: entry.lifetime ?? options.unextendedCap,
    ids: entry.ids,
    vcpus: entry.vcpus,
    classify: entry.classify,
    stateOf: entry.stateOf,
    createOptions: entry.createOptions,
  });
}

function heldOr<K>(held: Map<K, SandboxService>, key: K, make: () => SandboxService) {
  const standing = held.get(key);

  if (standing !== undefined) return standing;
  const made = make();
  held.set(key, made);

  return made;
}

export function sandboxRegistry(
  entries: readonly SandboxProviderEntry[],
  options: SandboxRegistryOptions,
): SandboxRegistryService {
  const byKey = new Map(entries.map((entry) => [entry.key, entry]));
  const clouds = new Map<SandboxProviderKey, SandboxService>();
  const devices = new Map<SandboxProviderKey, Map<string, SandboxService>>();

  const entryOf = (provider: SandboxProviderKey) =>
    Effect.suspend(() => {
      const entry = byKey.get(provider);

      return entry === undefined ? Effect.fail(unregistered(provider)) : Effect.succeed(entry);
    });

  const open = (placement: SandboxPlacement) =>
    Effect.flatMap(entryOf(placement.provider), (entry) => {
      const make = () => openedOver(entry, placement, options);

      if (placement.kind === SANDBOX_PLACEMENT.DEVICE) {
        const held = devices.get(entry.key) ?? new Map<string, SandboxService>();
        devices.set(entry.key, held);

        return Effect.succeed(heldOr(held, placement.deviceId, make));
      }

      return entry.cloudPlaceable
        ? Effect.succeed(heldOr(clouds, entry.key, make))
        : Effect.fail(deviceOnly(entry.key));
    });

  const cloudProviders = entries.flatMap((entry) => (entry.cloudPlaceable ? [entry.key] : []));
  const asked = options.deploymentDefault;

  return {
    deploymentDefault:
      asked !== undefined && cloudProviders.includes(asked) ? asked : DEFAULT_SANDBOX_PROVIDER,
    cloudProviders,
    entry: (provider) => byKey.get(provider),
    cloud: (provider) => open({ kind: SANDBOX_PLACEMENT.CLOUD, provider, organizationId: "" }),
    open,
  };
}

export function guardedSandboxRegistry(
  registry: SandboxRegistryService,
  guarded: (sandbox: SandboxService) => SandboxService,
): SandboxRegistryService {
  return {
    ...registry,
    cloud: (provider) => Effect.map(registry.cloud(provider), guarded),
    open: (placement) => Effect.map(registry.open(placement), guarded),
  };
}

export function sandboxRegistryLayer<E, R>(
  entries: Effect.Effect<readonly SandboxProviderEntry[], E, R>,
  options: SandboxRegistryOptions,
): Layer.Layer<SandboxRegistry, E, R> {
  return Layer.effect(
    SandboxRegistry,
    Effect.map(entries, (built) => sandboxRegistry(built, options)),
  );
}

export const deploymentDefaultSandboxLayer: Layer.Layer<Sandbox, never, SandboxRegistry> =
  Layer.effect(
    Sandbox,
    Effect.flatMap(SandboxRegistry, (registry) =>
      Effect.orDie(registry.cloud(registry.deploymentDefault)),
    ),
  );
