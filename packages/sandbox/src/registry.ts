import {
  DEFAULT_SANDBOX_PROVIDER,
  type DeviceArch,
  type SandboxProviderKey,
  type SandboxVcpus,
} from "@repo/wire";
import type { Provider } from "computesdk";
import {
  Cache,
  Config,
  Context,
  Duration,
  Effect,
  Layer,
  Schema,
  SchemaTransformation,
} from "effect";
import {
  computeSandbox,
  type SandboxCreateOptions,
  type SandboxFileBytes,
  type SandboxSessionKeeper,
  type SandboxSessionReader,
  type SandboxSnapshotExpiry,
  type SandboxStateReader,
  type SandboxVcpusReader,
  type SandboxVolumeReader,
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
  type SandboxCapabilities,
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
  readonly vcpus: SandboxVcpus;
  readonly capabilities: SandboxCapabilities;
  readonly classify: RefusalClassifier;
  readonly files: SandboxFileBytes;
  readonly stateOf: SandboxStateReader | undefined;
  readonly vcpusOf: SandboxVcpusReader | undefined;
  readonly sessionOf?: SandboxSessionReader;
  readonly sessionKept?: SandboxSessionKeeper;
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
  readonly snapshotExpiry: SandboxSnapshotExpiry | undefined;
  readonly volumeStands?: SandboxVolumeReader;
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
  readonly deploymentDefault: SandboxProviderKey;
  readonly unextendedCap: Duration.Duration;
  readonly cap?: SandboxLifetimeCap | undefined;
}

export type SandboxRegistryLayerOptions = Omit<SandboxRegistryOptions, "deploymentDefault">;

const DEPLOYMENT_PROVIDER_CONFIG = "SANDBOX_PROVIDER";

const DEVICE_SANDBOXES = {
  CAPACITY: 1024,
  KEPT_FOR: Duration.hours(1),
} as const;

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
    files: entry.files,
    stateOf: entry.stateOf,
    vcpusOf: entry.vcpusOf,
    sessionOf: entry.sessionOf,
    sessionKept: entry.sessionKept,
    sessionLeastLeft: cappedLifetime(options.unextendedCap, options.cap),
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
    snapshotExpiry: cappedSnapshotExpiry(entry.snapshotExpiry, options.cap),
    volumeStands: entry.volumeStands,
  });
}

export const sandboxRegistry = Effect.fnUntraced(function* (
  entries: readonly SandboxProviderEntry[],
  options: SandboxRegistryOptions,
) {
  const byKey = new Map(entries.map((entry) => [entry.key, entry]));
  const clouds = new Map<SandboxProviderKey, SandboxService>();

  const devices = yield* Cache.make({
    capacity: DEVICE_SANDBOXES.CAPACITY,
    timeToLive: DEVICE_SANDBOXES.KEPT_FOR,
    lookup: ({ entry, placement }: { entry: SandboxProviderEntry; placement: DevicePlacement }) =>
      Effect.sync(() => openedOver(entry, placement, options)),
  });

  const entryOf = (provider: SandboxProviderKey) =>
    Effect.suspend(() => {
      const entry = byKey.get(provider);

      return entry === undefined ? Effect.fail(unregistered(provider)) : Effect.succeed(entry);
    });

  const cloudOf = (entry: SandboxProviderEntry, placement: CloudPlacement) => {
    const standing = clouds.get(entry.key);

    if (standing !== undefined) return standing;
    const made = openedOver(entry, placement, options);
    clouds.set(entry.key, made);

    return made;
  };

  const open = (placement: SandboxPlacement) =>
    Effect.flatMap(entryOf(placement.provider), (entry) => {
      if (placement.kind === SANDBOX_PLACEMENT.DEVICE) {
        return Cache.get(devices, { entry, placement });
      }

      return entry.cloudPlaceable
        ? Effect.sync(() => cloudOf(entry, placement))
        : Effect.fail(deviceOnly(entry.key));
    });

  return {
    deploymentDefault: options.deploymentDefault,
    namespace: "",
    cloudProviders: entries.flatMap((entry) => (entry.cloudPlaceable ? [entry.key] : [])),
    entry: (provider) => byKey.get(provider),
    cloud: (provider) => open({ kind: SANDBOX_PLACEMENT.CLOUD, provider, organizationId: "" }),
    open,
  } satisfies SandboxRegistryService;
});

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

const PREFERENCE_NEEDS = {
  [PUT_AWAY.SNAPSHOT]: SANDBOX_CAPABILITY.SNAPSHOT,
  [PUT_AWAY.PAUSE]: SANDBOX_CAPABILITY.PAUSE,
} as const satisfies Record<PutAway, SandboxCapability>;

function preferenceRefused(entry: SandboxProviderEntry): SandboxUnsupported | undefined {
  if (entry.putAway === undefined) return undefined;
  const capability = PREFERENCE_NEEDS[entry.putAway];

  return entry.capabilities[capability]
    ? undefined
    : new SandboxUnsupported({ capability, provider: entry.key });
}

export function putAwayChecked(
  entries: readonly SandboxProviderEntry[],
): Effect.Effect<readonly SandboxProviderEntry[], SandboxUnsupported> {
  const refused = entries.map(preferenceRefused).find((each) => each !== undefined);

  return refused === undefined ? Effect.succeed(entries) : Effect.fail(refused);
}

function deploymentProviderConfig(
  entries: readonly SandboxProviderEntry[],
): Config.Config<SandboxProviderKey> {
  const placeable = entries.flatMap((entry) => (entry.cloudPlaceable ? [entry.key] : []));

  return Config.schema(
    Schema.Trim.pipe(
      Schema.decodeTo(Schema.Literals(placeable), SchemaTransformation.passthroughSupertype()),
    ),
    DEPLOYMENT_PROVIDER_CONFIG,
  ).pipe(Config.withDefault(DEFAULT_SANDBOX_PROVIDER));
}

export function sandboxRegistryLayer<E, R>(
  entries: Effect.Effect<readonly SandboxProviderEntry[], E, R>,
  options: SandboxRegistryLayerOptions,
): Layer.Layer<SandboxRegistry, E | SandboxUnsupported | Config.ConfigError, R> {
  return Layer.effect(
    SandboxRegistry,
    Effect.gen(function* () {
      const built = yield* Effect.flatMap(entries, putAwayChecked);
      const deploymentDefault = yield* deploymentProviderConfig(built);

      return yield* sandboxRegistry(built, { ...options, deploymentDefault });
    }),
  );
}
