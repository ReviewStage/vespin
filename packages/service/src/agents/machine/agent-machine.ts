import type { CheckoutDiffRange } from "@repo/agent-runner/checkout-diff";
import type { LaunchPath } from "@repo/agent-runner/protocol";
import type { DatabaseServices, StoreFailure } from "@repo/database/core/query";
import type { Agent } from "@repo/database/models/agent-store";
import type { ConversationTarget } from "@repo/database/models/writer";
import type { StoredRunnerLineFile } from "@repo/database/schemas/runner-line";
import type { AgentPermissionMode } from "@repo/features/agent-approval-wire";
import type { AgentMachineKind } from "@repo/features/agent-wire";
import type { RecordingMark } from "@repo/features/recording-wire";
import type { CommandExit, SandboxError, SandboxFile } from "@repo/sandbox";
import type { SandboxProviderKey } from "@repo/wire";
import {
  type Brand,
  Context,
  Data,
  type Duration,
  type Effect,
  type Option,
  type Redacted,
} from "effect";
import type { BlobStoreFailure } from "../../storage/blob-store.js";
import type { AgentImage, AgentImageMissing } from "../coder-host/agent-image.js";
import type {
  AgentRepositoryRead,
  CheckoutRefused,
  CheckoutServices,
} from "../coder-host/checkout.js";
import type { RepositoryCredential } from "../github-credential.js";
import type { KeyRefusal, PlanRefusal } from "../sessions/agent-sessions.js";
import type { AgentSandbox } from "../terminal/agent-sandbox.js";
import type { FileProbe, SandboxUpload } from "./sandbox-upload.js";

export type MachineRunning = string & Brand.Brand<"MachineRunning">;

export type MachineName = string & Brand.Brand<"MachineName">;

export type MachineKept = Brand.Brand<"MachineKept">;

export interface MachinePlace {
  readonly machine: AgentMachineKind;
  readonly session: string;
  readonly name: MachineName;
  readonly running: MachineRunning;
}

export interface MachineLayout {
  readonly checkoutPath: string;
  readonly installedSkills: string | undefined;
  readonly skillsUpload: string | undefined;
  readonly attachments: string;
  readonly sharedFiles: string;
  readonly claudeExecutable: string | undefined;
  readonly codexExecutable: string | undefined;
  readonly cursorSdk: string | undefined;
  readonly agyExecutable: string | undefined;
  readonly codexHome: string | undefined;
  readonly linesRead: boolean;
  readonly diskSessions: boolean;
  readonly permissionModes: boolean;
  readonly fetchesFiles: boolean;
}

export interface RunnerMark {
  readonly firstSequence: number;
  readonly fingerprint?: string;
  readonly permissionMode?: AgentPermissionMode;
  readonly linesRead?: boolean;
}

export interface RecordedRunner {
  readonly handle: RunnerHandle;
  readonly mark: RunnerMark;
}

export const RUNNER_RECORD = {
  NONE: "none",
  LAUNCHED: "launched",
  RUNNING: "running",
} as const;

export type RunnerRecord =
  | { readonly kind: typeof RUNNER_RECORD.NONE }
  | { readonly kind: typeof RUNNER_RECORD.LAUNCHED; readonly mark: RunnerMark }
  | { readonly kind: typeof RUNNER_RECORD.RUNNING; readonly runner: RecordedRunner };

export interface FoundPlace {
  readonly machine: AgentMachineKind;
  readonly session: string;
  readonly agentId: string | undefined;
  readonly name: MachineName;
  readonly running: MachinePlace | undefined;
  readonly ended?: boolean | undefined;
  readonly runner: RecordedRunner | undefined;
  readonly launch: RunnerMark | undefined;
  readonly kept: MachineKept;
  readonly sandboxProvider?: SandboxProviderKey | undefined;
  readonly pauseKeepsRunner?: boolean | undefined;
  readonly frozen?: boolean | undefined;
}

export type RunnerDigests = ReadonlyMap<string, string>;

export interface ResumedPlace {
  readonly place: MachinePlace;
  readonly runnerDigests?: RunnerDigests | undefined;
  readonly created: boolean;
  readonly setUpDue?: boolean;
}

export interface RunnerCredential {
  readonly variable: string;
  readonly value: Redacted.Redacted<string>;
}

export const CHECKOUT_DIFF_OUTCOME = {
  DIFFED: "diffed",
  MISSING: "missing",
  FAILED: "failed",
  UNSUPPORTED: "unsupported",
} as const;

export type CheckoutDiffOutcome =
  | { readonly outcome: typeof CHECKOUT_DIFF_OUTCOME.DIFFED; readonly diff: string }
  | {
      readonly outcome: Exclude<
        (typeof CHECKOUT_DIFF_OUTCOME)[keyof typeof CHECKOUT_DIFF_OUTCOME],
        typeof CHECKOUT_DIFF_OUTCOME.DIFFED
      >;
    };

export interface RunnerHandle extends MachinePlace {
  readonly command: string;
}

type MachineServices = CheckoutServices | AgentImage;

export class LaunchRefused extends Data.TaggedError("LaunchRefused")<{
  readonly reason: string;
  readonly planRefusal?: PlanRefusal | undefined;
  readonly keyRefusal?: KeyRefusal | undefined;
  readonly planResetsAt?: number | undefined;
  readonly planCapped?: true | undefined;
  readonly deviceRemoved?: true | undefined;
  readonly deviceAway?: true | undefined;
  readonly modesUnsupported?: true | undefined;
  readonly modeRefused?: true | undefined;
}> {}

export interface SandboxSetup {
  readonly install?: string | undefined;
  readonly repository?: string | undefined;
  readonly environment: Readonly<Record<string, string>>;
}

export interface MachineOpen<B, EB, RB> {
  readonly session: string;
  readonly target: ConversationTarget;
  readonly agent: Agent;
  readonly harness: string;
  readonly beside: Effect.Effect<B, EB, RB>;
  readonly repositoryToken: Effect.Effect<AgentRepositoryRead | undefined, CheckoutRefused>;
  readonly setup?: Effect.Effect<SandboxSetup | undefined> | undefined;
}

export interface OpenedPlace {
  readonly place: MachinePlace;
  readonly runnerDigests?: RunnerDigests | undefined;
  readonly name: MachineName;
  readonly checkoutPath: string;
  readonly finishCheckout: Effect.Effect<void, { readonly _tag: string }>;
  readonly path?: LaunchPath;
  readonly sourceMissed?: boolean;
}

export interface RunnerLaunch<A, E, R, EL, RL, ES = never, RS = never> {
  readonly env: Readonly<Record<string, string>>;
  readonly userId: string;
  readonly agentId: string;
  readonly name: MachineName;
  readonly runnerDigests?: RunnerDigests | undefined;
  readonly skills?: Effect.Effect<readonly SandboxFile[], StoreFailure, DatabaseServices>;
  readonly started?: Effect.Effect<void, ES, RS>;
  readonly ready: Effect.Effect<A, E, R>;
  readonly mark: RunnerMark;
  readonly firstLines: (
    ready: A,
    handle: RunnerHandle,
  ) => Effect.Effect<string | undefined, EL, RL>;
  readonly abandon: (ready: A) => Effect.Effect<void, { readonly _tag: string }, RL>;
}

export const ATTACHMENT_FILE_MODE = 0o644;

export const HOME_FILE_MODE = 0o600;

export interface HomeFile {
  readonly path: string;
  readonly contents: Redacted.Redacted<string> | undefined;
}

export interface AgentMachineService {
  readonly layout: (
    agent: Agent,
  ) => Effect.Effect<MachineLayout, LaunchRefused | { readonly _tag: string }>;
  readonly open: <A, E, R, B, EB, RB>(
    ask: MachineOpen<B, EB, RB>,
    use: (opened: OpenedPlace, beside: B) => Effect.Effect<A, E, R>,
  ) => Effect.Effect<
    A,
    E | EB | LaunchRefused | { readonly _tag: string },
    R | RB | MachineServices
  >;
  readonly findPlace: (
    userId: string,
    session: string,
  ) => Effect.Effect<Option.Option<FoundPlace>, SandboxError | StoreFailure, DatabaseServices>;
  readonly recordRunner: (
    place: {
      readonly machine: AgentMachineKind;
      readonly session: string;
      readonly name: MachineName;
      readonly userId: string;
      readonly agentId: string;
    },
    record: RunnerRecord,
  ) => Effect.Effect<void, SandboxError | StoreFailure, DatabaseServices>;
  readonly writeGitHubCredential: <E, R>(
    place: MachinePlace,
    credential: Effect.Effect<RepositoryCredential | undefined, E, R>,
  ) => Effect.Effect<void, E | SandboxError, R>;
  readonly resume: (
    found: FoundPlace,
    agent: Agent,
  ) => Effect.Effect<
    ResumedPlace,
    SandboxError | CheckoutRefused | AgentImageMissing,
    AgentImage | DatabaseServices
  >;
  readonly wake: (found: FoundPlace) => Effect.Effect<void, SandboxError, DatabaseServices>;
  readonly stop: (place: MachinePlace) => Effect.Effect<void, SandboxError>;
  readonly discard: (
    found: FoundPlace,
  ) => Effect.Effect<void, SandboxError | StoreFailure, DatabaseServices>;
  readonly writeFiles: (
    place: MachinePlace,
    files: readonly SandboxFile[],
  ) => Effect.Effect<void, SandboxError | LaunchRefused>;
  readonly writeHomeFiles: (
    place: MachinePlace,
    files: readonly HomeFile[],
  ) => Effect.Effect<void, SandboxError | LaunchRefused>;
  readonly fetchFiles: (
    place: MachinePlace,
    files: readonly StoredRunnerLineFile[],
  ) => Effect.Effect<readonly string[], SandboxError | LaunchRefused | BlobStoreFailure>;
  readonly checkOutMissing: (
    place: MachinePlace,
    target: ConversationTarget,
    agent: Agent,
    setup: Effect.Effect<SandboxSetup | undefined> | undefined,
    setUpDue: boolean,
  ) => Effect.Effect<void, CheckoutRefused | SandboxError, CheckoutServices>;
  readonly launchRunner: <A, E, R, EL, RL, ES = never, RS = never>(
    place: MachinePlace,
    launch: RunnerLaunch<A, E, R, EL, RL, ES, RS>,
  ) => Effect.Effect<
    { readonly handle: RunnerHandle; readonly ready: A },
    E | EL | ES | SandboxError | { readonly _tag: string },
    R | RL | RS | MachineServices
  >;
  readonly writeLine: (
    handle: RunnerHandle,
    text: string,
  ) => Effect.Effect<void, SandboxError | LaunchRefused>;
  readonly wrote: (handle: RunnerHandle, text: string) => Effect.Effect<boolean, SandboxError>;
  readonly diffCheckout: (
    session: string,
    range: CheckoutDiffRange,
  ) => Effect.Effect<
    CheckoutDiffOutcome,
    SandboxError | LaunchRefused,
    DatabaseServices | AgentSandbox
  >;
  readonly runnerExit: (
    handle: RunnerHandle,
    within?: Duration.Duration,
  ) => Effect.Effect<CommandExit, SandboxError>;
  readonly kill: (handle: RunnerHandle) => Effect.Effect<void, SandboxError>;
  readonly readFile: (
    session: string,
    path: string,
    bound: number,
  ) => Effect.Effect<Uint8Array | undefined, SandboxError>;
  readonly checkoutPath: (session: string) => Effect.Effect<string, SandboxError | LaunchRefused>;
  readonly writeFile: (
    session: string,
    file: { readonly name: string; readonly contents: Uint8Array },
  ) => Effect.Effect<string, SandboxError | LaunchRefused>;
  readonly selfUpload: (
    session: string,
  ) => Effect.Effect<SelfUpload | undefined, SandboxError | LaunchRefused>;
  readonly phoneVideo: (
    session: string,
    path: string,
  ) => Effect.Effect<Uint8Array | undefined, SandboxError>;
  readonly phoneAudio: (
    session: string,
    path: string,
  ) => Effect.Effect<Uint8Array | undefined, SandboxError>;
  readonly burnedVideo: (
    session: string,
    path: string,
    marks: readonly RecordingMark[],
  ) => Effect.Effect<Uint8Array | undefined, SandboxError>;
  readonly renderRecordingGif: (
    session: string,
    options: {
      readonly bytes: Uint8Array;
      readonly extension: string;
      readonly marks: readonly RecordingMark[];
    },
  ) => Effect.Effect<Uint8Array | undefined, SandboxError>;
  readonly burnedComparisonVideo: (
    session: string,
    options: {
      readonly beforePath: string;
      readonly afterPath: string;
      readonly beforeMarks: readonly RecordingMark[];
      readonly afterMarks: readonly RecordingMark[];
      readonly beforeLabel?: string | undefined;
      readonly afterLabel?: string | undefined;
    },
  ) => Effect.Effect<Uint8Array | undefined, SandboxError>;
  readonly renderComparison: (
    session: string,
    options: {
      readonly beforeBytes: Uint8Array;
      readonly beforeExtension: string;
      readonly beforeMarks: readonly RecordingMark[];
      readonly afterBytes: Uint8Array;
      readonly afterExtension: string;
      readonly afterMarks: readonly RecordingMark[];
      readonly beforeLabel?: string | undefined;
      readonly afterLabel?: string | undefined;
    },
  ) => Effect.Effect<RenderedComparison | undefined, SandboxError>;
}

export interface RenderedComparison {
  readonly video: Uint8Array;
  readonly preview: Uint8Array | undefined;
}

export const PHONE_COPY = {
  VIDEO: "video",
  AUDIO: "audio",
} as const;

export type PhoneCopyKind = (typeof PHONE_COPY)[keyof typeof PHONE_COPY];

export interface SelfUpload {
  readonly probe: (
    path: string,
    headBytes: number,
  ) => Effect.Effect<FileProbe | undefined, SandboxError>;
  readonly upload: (path: string, upload: SandboxUpload) => Effect.Effect<void, SandboxError>;
  readonly uploadPhoneCopy: (
    path: string,
    kind: PhoneCopyKind,
    upload: SandboxUpload,
  ) => Effect.Effect<boolean, SandboxError>;
  readonly uploadBurnedVideo: (
    path: string,
    marks: readonly RecordingMark[],
    upload: SandboxUpload,
  ) => Effect.Effect<boolean, SandboxError>;
  readonly uploadBurnedComparisonVideo: (
    options: {
      readonly beforePath: string;
      readonly afterPath: string;
      readonly beforeMarks: readonly RecordingMark[];
      readonly afterMarks: readonly RecordingMark[];
      readonly beforeLabel?: string | undefined;
      readonly afterLabel?: string | undefined;
    },
    upload: SandboxUpload,
  ) => Effect.Effect<boolean, SandboxError>;
}

export type MachineLifecycle = Omit<
  AgentMachineService,
  "layout" | "open" | "resume" | "checkOutMissing" | "launchRunner"
>;

export class AgentMachine extends Context.Service<AgentMachine, AgentMachineService>()(
  "AgentMachine",
) {}
