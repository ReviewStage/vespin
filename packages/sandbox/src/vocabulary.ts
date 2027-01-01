import { SANDBOX_PROVIDER, type SandboxProviderKey } from "@repo/wire";
import { Data, type Duration, Predicate, type Redacted } from "effect";

export const SANDBOX_STATUS = {
  STARTING: "starting",
  RUNNING: "running",
  STOPPING: "stopping",
  STOPPED: "stopped",
  FAILED: "failed",
} as const;

export type SandboxStatus = (typeof SANDBOX_STATUS)[keyof typeof SANDBOX_STATUS];

export const UP_STATUSES: ReadonlySet<SandboxStatus | undefined> = new Set([
  SANDBOX_STATUS.STARTING,
  SANDBOX_STATUS.RUNNING,
]);

export const ENDED_STATUSES: ReadonlySet<SandboxStatus | undefined> = new Set([
  SANDBOX_STATUS.STOPPED,
  SANDBOX_STATUS.FAILED,
]);

export const SANDBOX_ROUTED_PORT = 9400;

export const SANDBOX_PORT_AUTH = {
  NONE: "none",
  SOURCE_ALLOWLIST: "source-allowlist",
  TOKEN_RETURNED_ONCE: "token-returned-once",
} as const;

export type SandboxPortAuth = (typeof SANDBOX_PORT_AUTH)[keyof typeof SANDBOX_PORT_AUTH];

export const SANDBOX_GIT_CREDENTIAL = {
  HELPER: "helper",
  HEADER_FILE: "header-file",
} as const;

export type SandboxGitCredential =
  (typeof SANDBOX_GIT_CREDENTIAL)[keyof typeof SANDBOX_GIT_CREDENTIAL];

export const PUT_AWAY = {
  SNAPSHOT: "snapshot",
  PAUSE: "pause",
} as const;

export type PutAway = (typeof PUT_AWAY)[keyof typeof PUT_AWAY];

export interface SandboxCapabilities {
  readonly extendTimeout: boolean;
  readonly snapshot: boolean;
  readonly snapshotKeepsSource: boolean;
  readonly snapshotEventual: boolean;
  readonly sizes: boolean;
  readonly pause: boolean;
  readonly pauseKeepsMemory: boolean;
  readonly stdin: boolean;
  readonly volumes: boolean;
}

export const SNAPSHOT_PROGRESS = {
  TAKING: "taking",
  TAKEN: "taken",
  FAILED: "failed",
  NONE: "none",
} as const;

export type SnapshotProgress =
  | { readonly status: typeof SNAPSHOT_PROGRESS.TAKING; readonly snapshotId: string | undefined }
  | { readonly status: typeof SNAPSHOT_PROGRESS.TAKEN; readonly snapshotId: string }
  | { readonly status: typeof SNAPSHOT_PROGRESS.FAILED; readonly snapshotId: string | undefined }
  | { readonly status: typeof SNAPSHOT_PROGRESS.NONE };

export interface SnapshotTaking {
  readonly source: string;
  readonly snapshotId: string | undefined;
}

export const COMMAND_GONE = "gone";

export type CommandExit = number | null | typeof COMMAND_GONE;

export const SANDBOX_CALL = {
  CREATE: "create",
  GET_OR_CREATE: "get-or-create",
  FS_WRITE: "fs/write",
  FS_READ: "fs/read",
  CMD: "cmd",
  LOGS: "logs",
  KILL: "kill",
  GET: "get",
  DELETE: "delete",
  RUN: "run",
  TOUCH: "touch",
  NETWORK_POLICY: "network-policy",
  PAUSE: "pause",
  SNAPSHOT: "snapshot",
  ROUTE: "route",
  RESUME: "resume",
  VOLUME: "volume",
} as const;

export type SandboxCall = (typeof SANDBOX_CALL)[keyof typeof SANDBOX_CALL];

function asked(call: SandboxCall | undefined): string {
  return call === undefined ? "Sandbox call" : `Sandbox ${call} call`;
}

export class SandboxUnavailable extends Data.TaggedError("SandboxUnavailable")<{
  readonly call?: SandboxCall;
  readonly retryable?: boolean;
  readonly rateLimited?: true;
  readonly retryAfterSeconds?: number;
  readonly detail?: string;
  readonly hostOffline?: true;
  readonly hostUnanswered?: true;
  readonly hostRemoved?: true;
  readonly imageDownloading?: true;
  readonly locked?: true;
}> {
  override get message(): string {
    const state = this.locked === true ? "locked by its provider" : "unavailable";
    const answer = `${asked(this.call)} failed: sandbox ${state}`;

    return this.detail === undefined ? answer : `${answer}: ${this.detail}`;
  }
}

export function isHostAway(failure: unknown): failure is SandboxUnavailable {
  return (
    failure instanceof SandboxUnavailable &&
    (failure.hostOffline === true || failure.hostUnanswered === true)
  );
}

export function isStartLimited(
  failure: unknown,
): failure is SandboxUnavailable & { readonly retryAfterSeconds: number } {
  return failure instanceof SandboxUnavailable && failure.retryAfterSeconds !== undefined;
}

export class SandboxGone extends Data.TaggedError("SandboxGone")<{
  readonly call?: SandboxCall;
}> {
  override get message(): string {
    return `${asked(this.call)} failed: sandbox not found`;
  }
}

export class SnapshotGone extends Data.TaggedError("SnapshotGone")<{
  readonly call?: SandboxCall;
  readonly detail?: string;
}> {
  override get message(): string {
    const answer = `${asked(this.call)} found the snapshot it opens from gone`;

    return this.detail === undefined ? answer : `${answer}: ${this.detail}`;
  }
}

export class SandboxEnding extends Data.TaggedError("SandboxEnding")<{
  readonly call?: SandboxCall;
}> {
  override get message(): string {
    return `${asked(this.call)} failed: sandbox is stopping`;
  }
}

export class ImageNotReady extends Data.TaggedError("ImageNotReady")<{
  readonly call?: SandboxCall;
  readonly buildingForMinutes?: number;
}> {
  override get message(): string {
    if (this.buildingForMinutes === undefined) return `${asked(this.call)} failed: image not ready`;

    return `the sandbox image is still building (started ${this.buildingForMinutes} min ago); send the message again in a few minutes`;
  }
}

export class SandboxPlanLimit extends Data.TaggedError("SandboxPlanLimit")<{
  readonly call?: SandboxCall;
  readonly code: string;
  readonly detail?: string;
}> {
  override get message(): string {
    const refused = `the sandbox provider refused: plan limit (\`${this.code}\`)`;

    return this.detail === undefined ? refused : `${refused}: ${this.detail}`;
  }
}

export class SandboxCredentialRefused extends Data.TaggedError("SandboxCredentialRefused")<{
  readonly call?: SandboxCall;
  readonly detail?: string;
}> {
  override get message(): string {
    const refused = "the sandbox provider refused this deployment's credential";

    return this.detail === undefined ? refused : `${refused}: ${this.detail}`;
  }
}

export class SandboxNameTaken extends Data.TaggedError("SandboxNameTaken")<{
  readonly call?: SandboxCall;
}> {
  override get message(): string {
    return `${asked(this.call)} failed: sandbox name already taken`;
  }
}

export const SANDBOX_CAPABILITY = {
  SIZES: "sizes",
  PORTS: "ports",
  SNAPSHOT: "snapshot",
  DRIVE_FORK: "drive-fork",
  EGRESS_SWAP: "egress-swap",
  PAUSE: "pause",
  PUT_AWAY: "putAway",
  STDIN: "stdin",
  VOLUMES: "volumes",
} as const;

export type SandboxCapability = (typeof SANDBOX_CAPABILITY)[keyof typeof SANDBOX_CAPABILITY];

export function isCloudProvider(provider: SandboxProviderKey): boolean {
  return provider !== SANDBOX_PROVIDER.HOST;
}

export class SandboxUnsupported extends Data.TaggedError("SandboxUnsupported")<{
  readonly call?: SandboxCall;
  readonly capability: SandboxCapability;
  readonly provider: string;
}> {
  override get message(): string {
    return `${asked(this.call)} is not supported on ${this.provider}: no ${this.capability}`;
  }
}

export class SandboxLeftBehind extends Data.TaggedError("SandboxLeftBehind")<{
  readonly call?: SandboxCall;
  readonly provider: string;
  readonly instanceId: string;
  readonly cause: SandboxError;
}> {
  override get message(): string {
    return `${asked(this.call)} failed and left the sandbox ${this.instanceId} standing: ${this.cause.message}`;
  }
}

export type SandboxError =
  | SandboxUnavailable
  | SandboxUnsupported
  | SandboxLeftBehind
  | SandboxGone
  | SnapshotGone
  | SandboxEnding
  | ImageNotReady
  | SandboxNameTaken
  | SandboxPlanLimit
  | SandboxCredentialRefused;

const SANDBOX_ERROR_TAGS: ReadonlySet<string> = new Set([
  "SandboxUnavailable",
  "SandboxLeftBehind",
  "SandboxGone",
  "SnapshotGone",
  "SandboxEnding",
  "ImageNotReady",
  "SandboxPlanLimit",
  "SandboxCredentialRefused",
  "SandboxNameTaken",
  "SandboxUnsupported",
]);

export type LockedSandbox = SandboxUnavailable & { readonly locked: true };

export function isSandboxLocked(failure: unknown): failure is LockedSandbox {
  return failure instanceof SandboxUnavailable && failure.locked === true;
}

export type RefusedForGood =
  | SandboxPlanLimit
  | SandboxCredentialRefused
  | SandboxUnsupported
  | LockedSandbox;

export function isRefusedForGood(failure: unknown): failure is RefusedForGood {
  return (
    isSandboxLocked(failure) ||
    failure instanceof SandboxPlanLimit ||
    failure instanceof SandboxCredentialRefused ||
    failure instanceof SandboxUnsupported
  );
}

export type FinalRefusal = RefusedForGood | (SandboxUnavailable & { readonly retryable: false });

export function isFinalRefusal(failure: unknown): failure is FinalRefusal {
  return (
    isRefusedForGood(failure) ||
    (failure instanceof SandboxUnavailable && failure.retryable === false)
  );
}

export function isSandboxError(failure: { readonly _tag: string }): failure is SandboxError {
  return SANDBOX_ERROR_TAGS.has(failure._tag);
}

export interface SandboxRoute {
  readonly port: number;
  readonly url: string;
  readonly token: Redacted.Redacted<string> | undefined;
}

export interface ListedSandbox {
  readonly name: string;
  readonly status?: SandboxStatus | undefined;
  readonly running?: string | undefined;
  readonly createdAt?: number | undefined;
  readonly endsBy?: number | undefined;
  readonly vcpus?: number | undefined;
  readonly provider?: SandboxProviderKey | undefined;
}

export interface OpenedSandbox extends ListedSandbox {
  readonly running: string;
}

export interface SandboxRunning {
  readonly name: string;
  readonly running: string;
}

export type SandboxTarget = string | SandboxRunning;

export function sandboxNameOf(target: SandboxTarget): string {
  return Predicate.isString(target) ? target : target.name;
}

export const SANDBOX_IDS = {
  LABELED: "labeled",
  OPAQUE: "opaque",
} as const;

export type SandboxIds = (typeof SANDBOX_IDS)[keyof typeof SANDBOX_IDS];

export interface CommandRun {
  readonly exitCode: number;
  readonly stdout: string;
  readonly stderr: string;
}

interface HeaderRule {
  readonly path?: { readonly startsWith: string } | { readonly exact: string };
  readonly headers?: Readonly<Record<string, string>>;
  readonly set: Readonly<Record<string, string>>;
}

export interface NetworkPolicy {
  readonly hosts: Readonly<Record<string, readonly HeaderRule[]>>;
}

export interface CommandAsk {
  readonly command: string;
  readonly args: readonly string[];
  readonly cwd?: string;
  readonly env?: Readonly<Record<string, string>>;
  readonly within?: Duration.Duration;
}

export type DetachedCommandAsk = CommandAsk & { readonly stdin?: boolean } & (
    | { readonly sudo: boolean }
    | { readonly user: string }
  );

export interface CommandInput {
  readonly bytes: Uint8Array;
  readonly close: boolean;
}

export interface SandboxSnapshot {
  readonly id: string;
  readonly expiresAt: Date | undefined;
}

export type SandboxSource = { readonly blank: true } | { readonly snapshotId: string };

export interface SandboxVolumeMount {
  readonly volume: string;
  readonly at: string;
}

export interface SandboxCreate {
  readonly label: string;
  readonly provider?: SandboxProviderKey;
  readonly from: SandboxSource;
  readonly tags: Readonly<Record<string, string>>;
  readonly vcpus?: number;
  readonly env: Readonly<Record<string, string>>;
  readonly lifetime?: Duration.Duration;
  readonly volumes?: readonly SandboxVolumeMount[];
}

export interface SandboxGetOrCreate extends SandboxCreate {
  readonly id?: string | undefined;
}

export interface SandboxGotOrCreated {
  readonly sandbox: OpenedSandbox;
  readonly created: boolean;
}

export interface SandboxFile {
  readonly path: string;
  readonly contents: Uint8Array;
  readonly mode: number;
}
