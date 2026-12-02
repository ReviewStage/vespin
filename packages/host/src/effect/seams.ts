/**
 * The seams the host is handed, each as a `Context.Service`. Everything of the
 * machine still arrives rather than being read here: what changes is that a
 * seam is asked for by name out of the context the composition was built with,
 * so a composer states the seams it reaches in its own requirements instead of
 * taking a kernel that holds all of them.
 */
import type { AccountRenewalWindow, OpenConsent } from "@repo/credentials";
import { ServiceReach } from "@repo/features";
import type { ProductClientPlatform, ProductLaunchedIn } from "@repo/features/analytics";
import type {
  DeviceArch,
  DeviceCapability,
  DeviceMachine,
  DevicePlatform,
} from "@repo/features/device-agent-wire";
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
import type { LaunchdJob } from "../daemon/launchd-job.js";
import type { MatchMirror } from "../mirror-match-remote.js";
import type { RunMode as RunModeFacts } from "../run-mode.js";
import type { SecretCipher as SecretCipherSeam, TokenVault } from "../settings-store.js";

/** The app's own application-state root, given explicitly. */
export class StateRoot extends Context.Service<StateRoot, string>()("@repo/host/StateRoot") {}

/** What this launch is allowed to do. */
export class RunMode extends Context.Service<RunMode, RunModeFacts>()("@repo/host/RunMode") {}

/** What this build is, and whose machine it runs on. */
export interface AppIdentityFacts {
  readonly appVersion: string;
  readonly packaged: boolean;
  readonly platform: ProductClientPlatform;
  /**
   * The IANA zone the member's own device reads its clock in now, which the
   * host names to the service for their agents' turns
   * (`time-zone-keeper.ts`); none on a machine whose zone is not the
   * member's, which names none.
   */
  readonly deviceZone?: () => string;
  /**
   * Where this launch began, which its count says (`app:launch`): in the
   * background where the system woke the app with nothing on screen, as a
   * phone's push does; none on a platform with no such launch.
   */
  readonly launchedIn?: ProductLaunchedIn;
}

export class AppIdentity extends Context.Service<AppIdentity, AppIdentityFacts>()(
  "@repo/host/AppIdentity",
) {}

/**
 * The environment the host reads its development overrides from, as a
 * `ConfigProvider` rather than a record, so every override is a `Config` read
 * with the variable's own name and a packaged build can be handed a provider
 * that holds none.
 */
export class Environment extends Context.Service<Environment, ConfigProvider.ConfigProvider>()(
  "@repo/host/Environment",
) {}

/**
 * The Keychain-backed cipher the desktop's account source seals its tokens
 * with. Only that source asks for it (`oauthAccountSourceLayer`), and hands
 * it to the settings store as its `tokenCipher`.
 */
export class SecretCipher extends Context.Service<SecretCipher, SecretCipherSeam>()(
  "@repo/host/SecretCipher",
) {}

/**
 * Where the platform keeps the account's tokens itself, as the iPhone's
 * Keychain does through `expo-secure-store`, which the vault's OAuth source
 * (`oauthVaultAccountSourceLayerFor`) hands the settings store with no
 * cipher. The desktop provides none, so its tokens stay sealed by
 * `SecretCipher`.
 */
export class PlatformTokenVault extends Context.Service<PlatformTokenVault, TokenVault>()(
  "@repo/host/PlatformTokenVault",
) {}

/**
 * When the account may renew, as the platform answers it: the iPhone renews
 * only while its app stands in the foreground and keeps the app running
 * through a renewal, since an answer it never keeps leaves a rotated refresh
 * token that the service takes as a replay. The desktop provides none, so it
 * renews whenever a call asks.
 */
export class PlatformRenewalWindow extends Context.Service<
  PlatformRenewalWindow,
  AccountRenewalWindow
>()("@repo/host/PlatformRenewalWindow") {}

/**
 * That the platform's screens run in the host's own process, as the
 * iPhone's do, so the account's header may reach them for its image loader
 * (`ACCOUNT_PICTURE_SOURCE`, `ACCOUNT_PICTURE_HEADER`). The desktop's and
 * the web's windows stand apart from the host and provide none, so the acts
 * answer them nothing.
 */
export class PlatformScreensInProcess extends Context.Service<PlatformScreensInProcess, true>()(
  "@repo/host/PlatformScreensInProcess",
) {}

/**
 * How long this process's event loop stood still within a stretch of time,
 * in the epoch's milliseconds, as the platform hears it ticking
 * (`loop-stalls.ts`), which a transcript's read says beside its times. It is
 * optional: the desktop's main process provides it, since a stall there holds
 * every request and push the host makes; a platform that hears none provides
 * none.
 */
export interface LoopStallsSeam {
  readonly worstWithin: (from: number, to: number) => number;
}

export class PlatformLoopStalls extends Context.Service<PlatformLoopStalls, LoopStallsSeam>()(
  "@repo/host/PlatformLoopStalls",
) {}

/** The ids the host mints for its own records. */
export interface IdSourceSeam {
  readonly create: () => string;
}

export class IdSource extends Context.Service<IdSource, IdSourceSeam>()("@repo/host/IdSource") {}

/**
 * The origin of the service this host talks to, such as
 * `https://preview.example.test`, for a shell that knows it: a host in a
 * browser tab calls the origin that served it rather than production
 * cross-origin. Every hosted address the host builds — the account service
 * and the hosted routes — then stands on it, and no development
 * override redirects any of them. It is optional: a host handed none derives
 * its addresses itself. The desktop provides the origin its bootstrap
 * settled, which alone honors an end-to-end build's loopback service.
 */
export class ServiceOrigin extends Context.Service<ServiceOrigin, string>()(
  "@repo/host/ServiceOrigin",
) {}

/**
 * Each time the settings file was written by someone other than this host,
 * for a shell where that can happen: a browser tab's file lives in storage
 * every tab of the origin shares, and the tab hears another tab's write as a
 * `storage` event. On each, the settings store reads the file again and the
 * panel is sent the settings as they now stand, as after any update. It is
 * optional: the desktop is the file's one writer and provides none.
 */
export class SettingsChangedElsewhere extends Context.Service<
  SettingsChangedElsewhere,
  Stream.Stream<void>
>()("@repo/host/SettingsChangedElsewhere") {}

/**
 * A terminal's relay WebSocket. It arrives rather than being built here,
 * because the desktop's is opened over `ws` (`@repo/host/node`), and a host
 * that imported it could not load where `ws` does not. Only the terminals
 * concern asks for it, so an assembly that leaves terminals out is handed
 * none.
 */
export class TerminalSocket extends Context.Service<TerminalSocket, OpenTerminalSocket>()(
  "@repo/host/TerminalSocket",
) {}

/**
 * A listener on this machine's `127.0.0.1`, which a forwarded cloud port is
 * reached at. It arrives rather than being built here, because the
 * desktop's listens over `node:net` (`@repo/host/node`), and a host that
 * imported it could not load in a browser, which forwards nothing. Only the
 * port forwards concern asks for it.
 */
export class LoopbackListener extends Context.Service<LoopbackListener, ListenOnLoopback>()(
  "@repo/host/LoopbackListener",
) {}

/**
 * Where this Mac keeps cloud agents' mirrors (`compose-mirrors.ts`), and the
 * git scripts a mirror's worktree is made, listed, and taken away with, each
 * run with `/bin/sh`. It arrives rather than being built here, because the
 * folder is under the member's own home and the scripts are built beside the
 * local agents' (`@repo/host/node`'s `open-on-mac.ts`), which a host in a
 * browser could not load. Only the mirrors concern asks for it.
 */
export interface MirrorPlatformSeam {
  /** The folder each mirror's own folder stands in, named by its agent's id: `~/.vespin/mirrors`. */
  readonly folder: string;
  /** The script that checks the default branch out beside the mirror's worktree, while its tunnel opens, for the worktree script to start from. */
  readonly prefetchScript: (input: {
    readonly repository: string;
    readonly worktree: string;
  }) => string;
  /** The script that makes a mirror's worktree, detached at `base`, of the repository's shared clone. */
  readonly worktreeScript: (input: {
    readonly repository: string;
    readonly worktree: string;
    readonly base: string;
    /** Whether the prefetch ended well, so the worktree it left beside the mirror's place is whole. */
    readonly prefetched: boolean;
  }) => string;
  /** The script that prints the mirror's own files by git's rules, each path ended by a NUL. */
  readonly listScript: (worktree: string) => string;
  /** The script that takes the mirror's worktree out of the shared clone. */
  readonly removeScript: (worktree: string) => string;
  /** What the mirror's attempts and steps are traced on, main's Sentry on the desktop; Effect's own, which sends nothing, where none is handed. */
  readonly tracer?: Tracer.Tracer | undefined;
  /** Where a mirror's files are matched against a manifest, a process of the desktop's own (`mirror-match-remote.ts`); in this one where none is handed. */
  readonly match?: MatchMirror | undefined;
}

export class MirrorPlatform extends Context.Service<MirrorPlatform, MirrorPlatformSeam>()(
  "@repo/host/MirrorPlatform",
) {}

/**
 * How the account's sign-in asks the developer's consent: each trip the
 * session manager words — the sign-in and the session hand-off — is stood up
 * by `open`. It arrives rather than being built here, because the only
 * implementation so far is the desktop's loopback over `node:http`
 * (`@repo/credentials/node`), and a host that imported it could not load in a
 * browser, which would sign in its own way. Only the desktop's account source
 * asks for it.
 */
export interface SignInConsentSeam {
  readonly open: OpenConsent;
}

export class SignInConsent extends Context.Service<SignInConsent, SignInConsentSeam>()(
  "@repo/host/SignInConsent",
) {}

/**
 * One runner as the follower starts it (`compose-local-agents.ts`): the
 * agent it runs for, the agent's own folder and the worktree in it, the Node
 * and the bundle it runs, and the environment the follower made for it, the
 * claim's secrets among it.
 */
export interface LocalAgentRunner {
  readonly agentId: string;
  /** The agent's own folder (`deviceAgentLayoutIn`), which holds its worktree. */
  readonly folder: string;
  readonly checkout: string;
  readonly node: string;
  readonly bundle: string;
  readonly env: Readonly<Record<string, string>>;
}

/** The process the follower spawns for a runner: its program, its arguments, and its whole environment. */
export interface LocalAgentCommand {
  readonly command: string;
  readonly args: readonly string[];
  readonly env: Readonly<Record<string, string>>;
}

/**
 * The agent CLIs a device keeps of its own (`local-agent-setup.ts`'s
 * `localAgentClis`): Claude Code, Codex, and GitHub's CLI, each the pinned
 * build for the box, fetched under its state and checked before it is kept.
 * The device has them before it registers ready, as its readiness step
 * asks, and its agents run on them straight on the box: `paths` is what it
 * registers and launches from.
 */
export interface LocalAgentClis {
  /** Where each is kept under the device's state, named before it is fetched. */
  readonly paths: {
    readonly claude: string;
    readonly codex: string;
    readonly gh: string;
    /** Cursor's SDK entry, where the device keeps one: a Mac's, and no Linux host's. */
    readonly cursor?: string | undefined;
  };
  /**
   * Each had now where it can be: the build kept where it still stands as
   * checked, and otherwise the pinned build fetched and checked. It runs
   * `preparing` once, just before the first fetch begins, and never where
   * every one is kept, so the device says it is getting ready only while it
   * is. It fails, in words naming no secret, with the one it could not have.
   */
  readonly ready: (
    preparing: Effect.Effect<void>,
  ) => Effect.Effect<
    void,
    LocalAgentClisUnavailable,
    ChildProcessSpawner.ChildProcessSpawner | FileSystem | Path.Path | HttpClient
  >;
}

/** Which of a device's agent CLIs could not be had. */
export class LocalAgentClisUnavailable extends Data.TaggedError("LocalAgentClisUnavailable")<{
  readonly detail: string;
}> {}

/**
 * What a local agent's runner is started with on this device
 * (`compose-local-agents.ts`): how every runner is started (`launch`),
 * straight on the box as a host's are, on what (`tools`), the runner's
 * bundle, and what the start adds to its environment; the name, platform,
 * and architecture the device is offered under at Start; and the script that makes an
 * agent's worktree (`node/open-on-mac.ts`'s `agentWorktreeScript`).
 * It arrives rather than being built here, because each is the shell's own,
 * a path into its bundle or a script `node:path` builds, and a host that
 * built them could not load in a browser. Only the follower asks for it, as
 * `vespin-host` runs it (`@repo/host/daemon`'s `hostPlatform`).
 */
export interface LocalAgentPlatformSeam {
  /** The process a runner is started as, given what it runs and the environment made for it: straight on the box in the agent's folder (`local-agent-box.ts`'s `agentOnBox`). */
  readonly launch: (runner: LocalAgentRunner) => LocalAgentCommand;
  /** What every runner runs on, which the device registers: the host's own Node and the CLIs it keeps (`clis.paths`). */
  readonly tools: {
    readonly node: string;
    readonly claude: string;
    readonly codex: string;
    /** Cursor's SDK entry, which a Cursor agent's runner imports; none where the device keeps none. */
    readonly cursorSdk?: string | undefined;
  };
  readonly runnerBundle: string;
  readonly runnerEnv: Readonly<Record<string, string>>;
  /** The machine's own temp folder as the daemon's user sees it (`os.tmpdir()`), under which its agents' shared files stand (`deviceAgentTempFolder`). */
  readonly tempFolder: string;
  readonly deviceName: string;
  /** Which machine the device runs on, as it registers (`DeviceMachine`), each part absent where it could not be read. */
  readonly deviceMachine: DeviceMachine;
  /** The platform and architecture the device registers as. */
  readonly devicePlatform: DevicePlatform;
  readonly deviceArch: DeviceArch;
  /**
   * The lines beyond the first the device registers it takes
   * (`DEVICE_CAPABILITY`). The follower takes every one, but a device names
   * one only once every service it may reach knows the field, since one
   * from before it refuses a register naming any.
   */
  readonly deviceCapabilities: readonly DeviceCapability[];
  readonly worktreeScript: (input: {
    readonly home: string;
    readonly repository: string;
    readonly worktree: string;
    readonly agentId: string;
    readonly branch: string | null;
  }) => string;
  /** The script that saves an archived agent's work in its worktree as a snapshot its next launch rebuilds from, exiting 0 only where nothing is left unsaved (`node/open-on-mac.ts`'s `agentSnapshotScript`). */
  readonly snapshotScript: (input: {
    readonly worktree: string;
    readonly agentId: string;
  }) => string;
  /** The script that exits 0 only where the Git it runs as reaches the repository given, as `owner/name`, prompting for nothing: the check of the box's own GitHub sign-in an agent on its starter's own token launches on. */
  readonly repositoryReachedScript: (repository: string) => string;
  /** The agent CLIs the device keeps of its own, had before it registers ready (`LocalAgentClis`). */
  readonly clis: LocalAgentClis;
}

export class LocalAgentPlatform extends Context.Service<
  LocalAgentPlatform,
  LocalAgentPlatformSeam
>()("@repo/host/LocalAgentPlatform") {}

/** Where macOS stands on the host's agent, as `SMAppService`'s `status` reads it. */
export const THIS_MAC_AGENT_STATUS = {
  NOT_REGISTERED: "not-registered",
  ENABLED: "enabled",
  /** Registered, but held until the member allows it in System Settings › Login Items. */
  REQUIRES_APPROVAL: "requires-approval",
  /** The bundle carries no such agent, as a development run's does not. */
  NOT_FOUND: "not-found",
} as const;

export type ThisMacAgentStatus = (typeof THIS_MAC_AGENT_STATUS)[keyof typeof THIS_MAC_AGENT_STATUS];

/**
 * This Mac's host as the desktop keeps it (`compose-this-mac-host.ts`): the
 * host daemon the app carries in its bundle, run by the bundle's LaunchAgent,
 * which `SMAppService` registers, unregisters, and reads, or, in a build not
 * signed for release, the account install the install script puts under the
 * home. Its state stays under the member's own home. Each act answers, never fails: what it
 * answered, or the words it could not with. Only the This Mac host concern
 * asks for it.
 */
export interface ThisMacHostSeam {
  /** The host's state folder, `~/.local/state/vespin-host`, holding the record its host runs on. */
  readonly stateRoot: string;
  /** The home the host runs with, under which its agents' folders stand. */
  readonly home: string;
  /** The launcher inside this app (`Contents/MacOS/vespin-host`), by its absolute path, which `~/.local/bin/vespin-host` is linked to once the agent is registered. */
  readonly launcher: string;
  /** Whether this Mac can run the host: Apple silicon. */
  readonly runsHost: boolean;
  /** Whether this build registers and unregisters the agent: a build signed for release alone. Any other leaves the agent as it stands and keeps the account install instead (`loaded`, `install`, `uninstall`). */
  readonly registers: boolean;
  /** The Mac as its host registers it, which its enroll names so the service creates the device where it never saw this Mac, and which machine it is where it was read. */
  readonly machine: Effect.Effect<
    {
      readonly name: string;
      readonly platform: DevicePlatform;
      readonly arch: DeviceArch;
    } & DeviceMachine
  >;
  /** Where macOS stands on the agent now. */
  readonly status: Effect.Effect<ThisMacAgentStatus>;
  /** launchd's count of the agent's runs and how its last run exited, as `launchctl print` states them; none where launchd holds no such job or could not be asked. */
  readonly job: Effect.Effect<
    Option.Option<LaunchdJob>,
    never,
    ChildProcessSpawner.ChildProcessSpawner
  >;
  /** Whether this app's own version registered the agent; another's leaves it running the bundle an update replaced until it is registered again. */
  readonly registeredHere: Effect.Effect<boolean>;
  /** The agent registered, which starts the host, the job the account install loaded booted out first so two never run; a failure says why in our own words, never a command's output. */
  readonly register: Effect.Effect<
    Result.Result<void, string>,
    never,
    ChildProcessSpawner.ChildProcessSpawner
  >;
  /** The agent unregistered, which stops the host and keeps it from starting at the next login, its files kept; answered once its daemon has exited. A failure says why in our own words, never a command's output. */
  readonly unregister: Effect.Effect<
    Result.Result<void, string>,
    never,
    ChildProcessSpawner.ChildProcessSpawner
  >;
  /** Whether launchd holds the account install's job, `dev.vespin.host.standalone`, which a build that does not register keeps running instead of the agent. */
  readonly loaded: Effect.Effect<boolean, never, ChildProcessSpawner.ChildProcessSpawner>;
  /** The install script given run, its job enabled first: the release installed or upgraded and the account install's host started. */
  readonly install: (
    script: string,
  ) => Effect.Effect<Result.Result<void, string>, never, ChildProcessSpawner.ChildProcessSpawner>;
  /** The account install's own `vespin-host uninstall` run, with `--keep-agents` where its agents' folders are kept: the host taken out of the account and off this Mac. Nothing where its command stands nowhere. */
  readonly uninstall: (
    keepAgents: boolean,
  ) => Effect.Effect<Result.Result<void, string>, never, ChildProcessSpawner.ChildProcessSpawner>;
}

export class ThisMacHost extends Context.Service<ThisMacHost, ThisMacHostSeam>()(
  "@repo/host/ThisMacHost",
) {}

/**
 * The Mac's computer-use helper, where this process ships one: the desktop,
 * which spawns it as its own child so the Mac's Screen Recording and
 * Accessibility grants are the app's (`computer-use-helper.ts`). Optional,
 * so the Mac's commands stand without it and take no action on an app.
 */
export class ComputerUseHelper extends Context.Service<ComputerUseHelper, ComputerUseHelperSeam>()(
  "@repo/host/ComputerUseHelper",
) {}

/**
 * Where the account's identity and credentials come from, as the shell
 * chooses it (`account-source.ts`): the desktop's OAuth source, which needs
 * `SecretCipher` and `SignInConsent` of its own, or a browser's cookie
 * session, which needs neither.
 */
export class AccountSource extends Context.Service<AccountSource, AccountSourceSeam>()(
  "@repo/host/AccountSource",
) {}

/**
 * Where a line about the host's own running goes. The service answers the
 * `report(line)` seam every unconverted caller holds, and `reporterLayer`
 * routes the runtime's own `Logger` to the same sink, so an `Effect.log*` and a
 * reported line land in one place rather than two.
 */
export interface HostReporter {
  readonly report: (message: string, attributes?: ReportAttributes) => void;
}

/**
 * What a reported line names beside its words, as structured attributes
 * rather than more of the line, so a sink that sends the line on, as Sentry's
 * does, keeps one line per kind of event and carries these as data. Only
 * our own words, never what a command or a file printed.
 */
export type ReportAttributes = {
  /** Why the step the line names failed, as the seam it asked said so. */
  readonly reason?: string;
  /** Which try at the step this was, from 1, where the line says a step that is tried again failed. */
  readonly attempt?: number;
  /** Set where the line was reported while the service refused this build as older than it serves (`ServiceReach`), which only an update fixes; `reporterLayer` sets it. */
  readonly updateNeeded?: true;
};

export class Reporter extends Context.Service<Reporter, HostReporter>()("@repo/host/Reporter") {}

/**
 * The host's reporter over the sink given. Note that each line it reports
 * while the service's reach says the service refused this build as older
 * than it serves (`ServiceReach`'s `updateNeeded`) carries `updateNeeded`,
 * read as the line is reported, so every step that fails then, whichever
 * keep it is of, is told as the update's to fix; a host whose calls tell no
 * reach reports its lines as they are.
 */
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
    // v4 states the whole active set rather than swapping one logger out of
    // it, so the tracer's own logger is named here beside this one: it is what
    // puts a log line on the span it was written under, and the default
    // logger's console line is what this set leaves behind.
    Logger.layer([
      // The message alone: a reported line is a sentence about the host's own
      // running, and a logfmt envelope around it would be a new shape on a sink
      // that already has one.
      Logger.make((options) => {
        report(String(options.message));
      }),
      Logger.tracerLogger,
    ]),
  );

/**
 * Hears the protocol's shutdown method: the client's explicit Quit, or a
 * newer build draining this one. The process hosting the runtime leaves in
 * the coordinator's order; a host with no process to leave (a fixture run,
 * `notify` undefined) hears nothing.
 */
export interface ShutdownSignalSeam {
  readonly notify: (() => void) | undefined;
}

export class ShutdownSignal extends Context.Service<ShutdownSignal, ShutdownSignalSeam>()(
  "@repo/host/ShutdownSignal",
) {}

/** Every seam tag the host's kernel stands on; the assembly adds `AccountSource`, and each platform concern it was built with adds its own. */
export type HostSeamTags =
  | StateRoot
  | RunMode
  | AppIdentity
  | Environment
  | IdSource
  | Reporter
  | ShutdownSignal;
