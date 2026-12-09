import {
  DEFAULT_SANDBOX_PROVIDER,
  DEVICE_ARCH,
  type DeviceArch,
  type SandboxProviderKey,
} from "@repo/wire";
import type { Provider } from "computesdk";
import { Context, Duration, Effect, Layer } from "effect";
import {
  capabilitiesOf,
  computeSandbox,
  type SandboxCreateOptions,
  type SandboxSnapshotExpiry,
  type SandboxStateReader,
} from "./compute-sandbox.js";
import type { RefusalClassifier } from "./refusal.js";
import type { SandboxService } from "./sandbox.js";
import {
  PUT_AWAY,
  type PutAway,
  SANDBOX_CAPABILITY,
  type SandboxCapability,
  type SandboxIds,
  SandboxUnavailable,
  SandboxUnsupported,
} from "./vocabulary.js";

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
  readonly putAway?: PutAway;
  readonly snapshotExpiry: SandboxSnapshotExpiry | undefined;
}

export interface SandboxRegistryService {
  readonly deploymentDefault: SandboxProviderKey;
  readonly namespace: string;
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

export interface SandboxLifetimeCap {
  readonly lifetime: Duration.Duration;
  readonly snapshotExpiry: Duration.Duration;
}

export interface SandboxRegistryOptions {
  readonly deploymentDefault: SandboxProviderKey | undefined;
  readonly unextendedCap: Duration.Duration;
  readonly cap?: SandboxLifetimeCap | undefined;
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

function cappedLifetime(
  lifetime: Duration.Duration,
  cap: SandboxLifetimeCap | undefined,
): Duration.Duration {
  return cap === undefined ? lifetime : Duration.min(lifetime, cap.lifetime);
}

function cappedSnapshotExpiry(
  expiry: SandboxSnapshotExpiry | undefined,
  cap: SandboxLifetimeCap | undefined,
): SandboxSnapshotExpiry | undefined {
  if (expiry === undefined || cap === undefined) return expiry;

  return { ...expiry, after: Duration.min(expiry.after, cap.snapshotExpiry) };
}

function openedOver(
  entry: SandboxProviderEntry,
  placement: SandboxPlacement,
  options: SandboxRegistryOptions,
): SandboxService {
  return computeSandbox(entry.open(placement), {
    name: entry.key,
    lifetime: cappedLifetime(entry.lifetime ?? options.unextendedCap, options.cap),
    lifetimeCap: options.cap?.lifetime,
    ids: entry.ids,
    vcpus: entry.vcpus,
    classify: entry.classify,
    stateOf: entry.stateOf,
    createOptions: entry.createOptions,
    putAway: entry.putAway,
    snapshotExpiry: cappedSnapshotExpiry(entry.snapshotExpiry, options.cap),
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
    namespace: "",
    cloudProviders,
    entry: (provider) => byKey.get(provider),
    cloud: (provider) => open({ kind: SANDBOX_PLACEMENT.CLOUD, provider, organizationId: "" }),
    open,
  };
}

export function guardedSandboxRegistry(
  registry: SandboxRegistryService,
  namespace: string,
  guarded: (sandbox: SandboxService) => SandboxService,
): SandboxRegistryService {
  return {
    ...registry,
    namespace,
    cloud: (provider) => Effect.map(registry.cloud(provider), guarded),
    open: (placement) => Effect.map(registry.open(placement), guarded),
  };
}

function probedPlacement(entry: SandboxProviderEntry): SandboxPlacement {
  return entry.cloudPlaceable
    ? { kind: SANDBOX_PLACEMENT.CLOUD, provider: entry.key, organizationId: "" }
    : {
        kind: SANDBOX_PLACEMENT.DEVICE,
        provider: entry.key,
        userId: "",
        deviceId: "",
        arch: DEVICE_ARCH.X64,
      };
}

const PREFERENCE_NEEDS = {
  [PUT_AWAY.SNAPSHOT]: SANDBOX_CAPABILITY.SNAPSHOT,
  [PUT_AWAY.PAUSE]: SANDBOX_CAPABILITY.PAUSE,
} as const satisfies Record<PutAway, SandboxCapability>;

function preferenceRefused(entry: SandboxProviderEntry): SandboxCapability | undefined {
  if (entry.putAway === undefined) return undefined;
  const needs = PREFERENCE_NEEDS[entry.putAway];

  return capabilitiesOf(entry.open(probedPlacement(entry)))[needs] ? undefined : needs;
}

export function putAwayChecked(
  entries: readonly SandboxProviderEntry[],
): Effect.Effect<readonly SandboxProviderEntry[], SandboxUnsupported> {
  for (const entry of entries) {
    const capability = preferenceRefused(entry);

    if (capability !== undefined) {
      return Effect.fail(new SandboxUnsupported({ capability, provider: entry.key }));
    }
  }

  return Effect.succeed(entries);
}

export function sandboxRegistryLayer<E, R>(
  entries: Effect.Effect<readonly SandboxProviderEntry[], E, R>,
  options: SandboxRegistryOptions,
): Layer.Layer<SandboxRegistry, E, R> {
  return Layer.effect(
    SandboxRegistry,
    entries.pipe(
      Effect.flatMap((built) => Effect.orDie(putAwayChecked(built))),
      Effect.map((built) => sandboxRegistry(built, options)),
    ),
  );
}
