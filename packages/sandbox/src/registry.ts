import {
  DEFAULT_SANDBOX_PROVIDER,
  DEVICE_ARCH,
  type DeviceArch,
  type SandboxProviderKey,
} from "@repo/wire";
import type { Provider } from "computesdk";
import { Context, type Duration, Effect, Layer } from "effect";
import {
  capabilitiesOf,
  computeSandbox,
  type SandboxCreateOptions,
  type SandboxFileBytes,
  type SandboxSessionReader,
  type SandboxStateReader,
  type SandboxVcpusReader,
  type SnapshotCreatedReader,
  type SnapshotProgressReader,
  type SnapshotSourceReader,
} from "./compute-sandbox.js";
import type { NativeCommands } from "./native-commands.js";
import type { RefusalClassifier } from "./refusal.js";
import type { SandboxService } from "./sandbox.js";
import {
  type ProviderActivity,
  PUT_AWAY,
  type PutAway,
  SANDBOX_CAPABILITY,
  type SandboxCapability,
  type SandboxIds,
  type SandboxPortAuth,
  type SandboxRouteHolds,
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
  readonly portAuth: SandboxPortAuth;
  readonly billed: boolean;
}

export interface SandboxProviderEntry {
  readonly key: SandboxProviderKey;
  readonly open: (placement: SandboxPlacement) => Provider;
  readonly commands: NativeCommands;
  readonly lifetime: Duration.Duration | undefined;
  readonly ids: SandboxIds;
  readonly vcpus: number;
  readonly classify: RefusalClassifier;
  readonly files: SandboxFileBytes;
  readonly stateOf: SandboxStateReader | undefined;
  readonly vcpusOf: SandboxVcpusReader | undefined;
  readonly sessionOf?: SandboxSessionReader;
  readonly snapshotCreated?: SnapshotCreatedReader;
  readonly snapshotSourceOf?: SnapshotSourceReader;
  readonly snapshotProgressOf?: SnapshotProgressReader;
  readonly createOptions: SandboxCreateOptions;
  readonly declared: SandboxProviderDeclared;
  readonly routeHolds?: SandboxRouteHolds;
  readonly arch: (placement: SandboxPlacement) => DeviceArch;
  readonly cloudPlaceable: boolean;
  readonly putAway?: PutAway;
  readonly swapRemovedForSnapshot?: boolean;
  readonly activity?: ProviderActivity;
  readonly callBound?: number;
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
    files: entry.files,
    stateOf: entry.stateOf,
    vcpusOf: entry.vcpusOf,
    sessionOf: entry.sessionOf,
    snapshotCreated: entry.snapshotCreated,
    snapshotSourceOf: entry.snapshotSourceOf,
    snapshotProgressOf: entry.snapshotProgressOf,
    createOptions: entry.createOptions,
    putAway: entry.putAway,
    swapRemovedForSnapshot: entry.swapRemovedForSnapshot,
    activity: entry.activity,
    commands: entry.commands,
    callBound: entry.callBound,
    portAuth: entry.declared.portAuth,
    routeHolds: entry.routeHolds,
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

  return capabilitiesOf(entry.open(probedPlacement(entry)), entry.commands.stdin)[needs]
    ? undefined
    : needs;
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
