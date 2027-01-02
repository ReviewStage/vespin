import type { AccountRenewalWindow, OpenConsent } from "@repo/credentials";
import { ServiceReach } from "@repo/features";
import type {
  ProductClientPlatform,
  ProductEvent,
  ProductEventMachine,
  ProductLaunchedIn,
} from "@repo/features/analytics";
import type { WatchAuth } from "@repo/features/auth-watch";
import type {
  DeviceArch,
  DeviceCapability,
  DeviceMachine,
  DevicePlatform,
  DeviceVmsUnavailable,
} from "@repo/features/device-agent-wire";
import type { MachineUsage } from "@repo/features/machine-command-wire";
import type { ListenOnLoopback, OpenTerminalSocket } from "@repo/features/relay-socket";
import {
  type ConfigProvider,
  Context,
  Data,
  Effect,
  Layer,
  Logger,
  Option,
  type Path,
  type Result,
  type Stream,
  SubscriptionRef,
  type Tracer,
} from "effect";
import type { FileSystem } from "effect/FileSystem";
import type { HttpClient } from "effect/http/HttpClient";
import type { ChildProcessSpawner } from "effect/process";
import type { AccountSourceSeam } from "../account-source.js";
import type { ComputerUseHelperSeam } from "../computer-use-helper.js";
import type { FreshFileFailed } from "../fresh-file-failed.js";
import type { OpenExternal } from "../host-kernel.js";
import type { MirrorMatcher } from "../mirror-match-remote.js";
import type { RunMode as RunModeFacts } from "../run-mode.js";
import type { SecretCipher as SecretCipherSeam, TokenVault } from "../settings-store.js";

export class StateRoot extends Context.Service<StateRoot, string>()("@repo/host/StateRoot") {}

export class RunMode extends Context.Service<RunMode, RunModeFacts>()("@repo/host/RunMode") {}

export interface AppIdentityFacts {
  readonly appVersion: string;
  readonly appBuild?: string | undefined;
  readonly packaged: boolean;
  readonly platform: ProductClientPlatform;
  readonly machine?: ProductEventMachine | undefined;
  readonly deviceZone?: () => string;
  readonly launchedIn?: ProductLaunchedIn;
}

export class AppIdentity extends Context.Service<AppIdentity, AppIdentityFacts>()(
  "@repo/host/AppIdentity",
) {}

export class PlatformEventCapture extends Context.Service<
  PlatformEventCapture,
  (event: ProductEvent) => void
>()("@repo/host/PlatformEventCapture") {}

export class Environment extends Context.Service<Environment, ConfigProvider.ConfigProvider>()(
  "@repo/host/Environment",
) {}

export class SecretCipher extends Context.Service<SecretCipher, SecretCipherSeam>()(
  "@repo/host/SecretCipher",
) {}

export class PlatformTokenVault extends Context.Service<PlatformTokenVault, TokenVault>()(
  "@repo/host/PlatformTokenVault",
) {}

export class PlatformRenewalWindow extends Context.Service<
  PlatformRenewalWindow,
  AccountRenewalWindow
>()("@repo/host/PlatformRenewalWindow") {}

export class PlatformAuthWatch extends Context.Service<PlatformAuthWatch, WatchAuth>()(
  "@repo/host/PlatformAuthWatch",
) {}

export class PlatformScreensInProcess extends Context.Service<PlatformScreensInProcess, true>()(
  "@repo/host/PlatformScreensInProcess",
) {}

export interface LoopStallsSeam {
  readonly worstWithin: (from: number, to: number) => number;
}

export class PlatformLoopStalls extends Context.Service<PlatformLoopStalls, LoopStallsSeam>()(
  "@repo/host/PlatformLoopStalls",
) {}

export class PlatformMemoryWarnings extends Context.Service<
  PlatformMemoryWarnings,
  Stream.Stream<void>
>()("@repo/host/PlatformMemoryWarnings") {}

export class PlatformSuspends extends Context.Service<PlatformSuspends, Stream.Stream<boolean>>()(
  "@repo/host/PlatformSuspends",
) {}

export interface IdSourceSeam {
  readonly create: () => string;
}

export class IdSource extends Context.Service<IdSource, IdSourceSeam>()("@repo/host/IdSource") {}

export interface ExternalOpenerSeam {
  readonly open: OpenExternal;
}

export class ExternalOpener extends Context.Service<ExternalOpener, ExternalOpenerSeam>()(
  "@repo/host/ExternalOpener",
) {}

export class ServiceOrigin extends Context.Service<ServiceOrigin, string>()(
  "@repo/host/ServiceOrigin",
) {}

export class SettingsChangedElsewhere extends Context.Service<
  SettingsChangedElsewhere,
  Stream.Stream<void>
>()("@repo/host/SettingsChangedElsewhere") {}

export class TerminalSocket extends Context.Service<TerminalSocket, OpenTerminalSocket>()(
  "@repo/host/TerminalSocket",
) {}

export class LoopbackListener extends Context.Service<LoopbackListener, ListenOnLoopback>()(
  "@repo/host/LoopbackListener",
) {}

export interface MirrorPlatformSeam {
  readonly folder: string;
  readonly prefetchScript: (input: {
    readonly repository: string;
    readonly worktree: string;
  }) => string;
  readonly worktreeScript: (input: {
    readonly repository: string;
    readonly worktree: string;
    readonly base: string;
    readonly prefetched: boolean;
  }) => string;
  readonly listScript: (worktree: string) => string;
  readonly removeScript: (worktree: string) => string;
  readonly tracer?: Tracer.Tracer | undefined;
  readonly matcher?: MirrorMatcher | undefined;
}

export class MirrorPlatform extends Context.Service<MirrorPlatform, MirrorPlatformSeam>()(
  "@repo/host/MirrorPlatform",
) {}

export interface SignInConsentSeam {
  readonly open: OpenConsent;
}

export class SignInConsent extends Context.Service<SignInConsent, SignInConsentSeam>()(
  "@repo/host/SignInConsent",
) {}

interface LocalAgentRunner {
  readonly agentId: string;
  readonly folder: string;
  readonly checkout: string;
  readonly node: string;
  readonly bundle: string;
  readonly env: Readonly<Record<string, string>>;
}

export interface LocalAgentCommand {
  readonly command: string;
  readonly args: readonly string[];
  readonly env: Readonly<Record<string, string>>;
}

export interface LocalAgentClis {
  readonly paths: {
    readonly claude: string;
    readonly codex: string;
    readonly gh: string;
    readonly cursor?: string | undefined;
  };
  readonly ready: (
    preparing: Effect.Effect<void>,
  ) => Effect.Effect<
    void,
    LocalAgentClisUnavailable,
    ChildProcessSpawner.ChildProcessSpawner | FileSystem | Path.Path | HttpClient
  >;
}

export class LocalAgentClisUnavailable extends Data.TaggedError("LocalAgentClisUnavailable")<{
  readonly detail: string;
}> {}

export type FreshFileWrite = (
  path: string,
  contents: Uint8Array,
  mode: number,
) => Effect.Effect<void, FreshFileFailed>;

export interface LocalAgentPlatformSeam {
  readonly launch: (runner: LocalAgentRunner) => LocalAgentCommand;
  readonly tools: {
    readonly node: string;
    readonly claude: string;
    readonly codex: string;
    readonly cursorSdk?: string | undefined;
  };
  readonly runnerBundle: string;
  readonly runnerEnv: Readonly<Record<string, string>>;
  readonly tempFolder: string;
  readonly deviceName: string;
  readonly deviceMachine: DeviceMachine;
  readonly devicePlatform: DevicePlatform;
  readonly deviceArch: DeviceArch;
  readonly deviceCapabilities: readonly DeviceCapability[];
  readonly deviceVmsUnavailable?: DeviceVmsUnavailable | undefined;
  readonly worktreeScript: (input: {
    readonly home: string;
    readonly repository: string;
    readonly worktree: string;
    readonly agentId: string;
    readonly branch: string | null;
  }) => string;
  readonly snapshotScript: (input: {
    readonly worktree: string;
    readonly agentId: string;
  }) => string;
  readonly isWorktreeOf: (sharedGit: string, repository: string) => boolean;
  readonly repositoryReachedScript: (repository: string) => string;
  readonly clis: LocalAgentClis;
  readonly freshFile: FreshFileWrite;
}

export class LocalAgentPlatform extends Context.Service<
  LocalAgentPlatform,
  LocalAgentPlatformSeam
>()("@repo/host/LocalAgentPlatform") {}

export const THIS_MAC_AGENT_STATUS = {
  NOT_REGISTERED: "not-registered",
  ENABLED: "enabled",
  REQUIRES_APPROVAL: "requires-approval",
  NOT_FOUND: "not-found",
} as const;

export type ThisMacAgentStatus = (typeof THIS_MAC_AGENT_STATUS)[keyof typeof THIS_MAC_AGENT_STATUS];

export interface LaunchdJob {
  readonly runs: number;
  readonly lastExit: number | undefined;
  readonly lastSignal: number | undefined;
}

export const HOST_VMS_COMMAND = {
  STOP: "stop-vms",
  DELETE: "delete-vms",
  CHECK: "check-vms",
} as const;

export type HostVmsCommand = (typeof HOST_VMS_COMMAND)[keyof typeof HOST_VMS_COMMAND];

export interface ThisMacHostSeam {
  readonly stateRoot: string;
  readonly home: string;
  readonly launcher: string;
  readonly runsHost: boolean;
  readonly registers: boolean;
  readonly appName: string;
  readonly inApplications: Effect.Effect<boolean>;
  readonly machine: Effect.Effect<
    {
      readonly name: string;
      readonly platform: DevicePlatform;
      readonly arch: DeviceArch;
    } & DeviceMachine,
    never,
    ChildProcessSpawner.ChildProcessSpawner
  >;
  readonly usage: Effect.Effect<
    MachineUsage | undefined,
    never,
    ChildProcessSpawner.ChildProcessSpawner
  >;
  readonly status: Effect.Effect<ThisMacAgentStatus>;
  readonly job: Effect.Effect<
    Option.Option<LaunchdJob>,
    never,
    ChildProcessSpawner.ChildProcessSpawner
  >;
  readonly registeredHere: Effect.Effect<boolean>;
  readonly register: Effect.Effect<
    Result.Result<void, string>,
    never,
    ChildProcessSpawner.ChildProcessSpawner
  >;
  readonly unregister: Effect.Effect<
    Result.Result<void, string>,
    never,
    ChildProcessSpawner.ChildProcessSpawner
  >;
  readonly vmsRan: (
    command: HostVmsCommand,
  ) => Effect.Effect<Result.Result<void, string>, never, ChildProcessSpawner.ChildProcessSpawner>;
  readonly serveUnregistered: Effect.Effect<Result.Result<void, string>>;
  readonly loaded: Effect.Effect<boolean, never, ChildProcessSpawner.ChildProcessSpawner>;
  readonly install: (
    script: string,
  ) => Effect.Effect<Result.Result<void, string>, never, ChildProcessSpawner.ChildProcessSpawner>;
  readonly uninstall: (
    keepAgents: boolean,
  ) => Effect.Effect<Result.Result<void, string>, never, ChildProcessSpawner.ChildProcessSpawner>;
}

export class ThisMacHost extends Context.Service<ThisMacHost, ThisMacHostSeam>()(
  "@repo/host/ThisMacHost",
) {}

export class ComputerUseHelper extends Context.Service<ComputerUseHelper, ComputerUseHelperSeam>()(
  "@repo/host/ComputerUseHelper",
) {}

export class AccountSource extends Context.Service<AccountSource, AccountSourceSeam>()(
  "@repo/host/AccountSource",
) {}

export interface HostReporter {
  readonly report: (message: string, attributes?: ReportAttributes) => void;
}

export type ReportAttributes = {
  readonly reason?: string;
  readonly attempt?: number;
  readonly updateNeeded?: true;
};

export class Reporter extends Context.Service<Reporter, HostReporter>()("@repo/host/Reporter") {}

export const reporterLayer = (report: HostReporter["report"]): Layer.Layer<Reporter> =>
  Layer.merge(
    Layer.effect(
      Reporter,
      Effect.map(Effect.serviceOption(ServiceReach), (reach) => ({
        report: (message: string, attributes?: ReportAttributes) => {
          const updateNeeded =
            Option.isSome(reach) && SubscriptionRef.getUnsafe(reach.value).updateNeeded === true;

          report(message, updateNeeded ? { ...attributes, updateNeeded } : attributes);
        },
      })),
    ),
    Logger.layer([
      Logger.make((options) => {
        report(String(options.message));
      }),
      Logger.tracerLogger,
    ]),
  );

export type HostSeamTags =
  | StateRoot
  | RunMode
  | AppIdentity
  | Environment
  | IdSource
  | ExternalOpener
  | Reporter;
