import { SANDBOX_PROVIDER, type SandboxProviderKey } from "@repo/wire";
import { Data, type Redacted } from "effect";

export const SANDBOX_STATUS = {
  STARTING: "starting",
  RUNNING: "running",
  STOPPING: "stopping",
  STOPPED: "stopped",
} as const;

export type SandboxStatus = (typeof SANDBOX_STATUS)[keyof typeof SANDBOX_STATUS];

export const UP_STATUSES: ReadonlySet<SandboxStatus | undefined> = new Set([
  SANDBOX_STATUS.STARTING,
  SANDBOX_STATUS.RUNNING,
]);

export const COMMAND_GONE = "gone";

export type CommandExit = number | null | typeof COMMAND_GONE;

export const SANDBOX_CALL = {
  CREATE: "create",
  GET_OR_CREATE: "get-or-create",
  FS_WRITE: "fs/write",
  CMD: "cmd",
  LOGS: "logs",
  KILL: "kill",
  TAGS: "tags",
  GET: "get",
  DRIVE: "drive",
  LIST: "list",
  SESSIONS: "sessions",
  DELETE: "delete",
  STOP: "stop",
  RUN: "run",
  TOUCH: "touch",
  NETWORK_POLICY: "network-policy",
  INTERACTIVE: "interactive",
  SNAPSHOT: "snapshot",
  PORTS: "ports",
  RESIZE: "resize",
} as const;

export type SandboxCall = (typeof SANDBOX_CALL)[keyof typeof SANDBOX_CALL];

function asked(call: SandboxCall | undefined): string {
  return call === undefined ? "Sandbox call" : `Sandbox ${call} call`;
}

export class SandboxUnavailable extends Data.TaggedError("SandboxUnavailable")<{
  readonly call?: SandboxCall;
  readonly retryable?: boolean;
  readonly detail?: string;
  readonly hostRemoved?: true;
}> {
  override get message(): string {
    const answer = `${asked(this.call)} failed: sandbox unavailable`;

    return this.detail === undefined ? answer : `${answer}: ${this.detail}`;
  }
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
}> {
  override get message(): string {
    return `${asked(this.call)} failed: snapshot not found`;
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
}> {
  override get message(): string {
    return `${asked(this.call)} failed: image not ready`;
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
  PORTS: "ports",
  INTERACTIVE: "interactive",
  SNAPSHOT: "snapshot",
  DRIVE_FORK: "drive-fork",
  EGRESS_SWAP: "egress-swap",
} as const;

export type SandboxCapability = (typeof SANDBOX_CAPABILITY)[keyof typeof SANDBOX_CAPABILITY];

const PROVIDER_CAPABILITIES: Readonly<Record<SandboxProviderKey, ReadonlySet<SandboxCapability>>> =
  {
    [SANDBOX_PROVIDER.VERCEL]: new Set(Object.values(SANDBOX_CAPABILITY)),
    [SANDBOX_PROVIDER.HOST]: new Set(),
  };

export function sandboxProviderCan(
  provider: SandboxProviderKey,
  capability: SandboxCapability,
): boolean {
  return PROVIDER_CAPABILITIES[provider].has(capability);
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

export type SandboxError =
  | SandboxUnavailable
  | SandboxUnsupported
  | SandboxGone
  | SnapshotGone
  | SandboxEnding
  | ImageNotReady
  | SandboxNameTaken;

const SANDBOX_ERROR_TAGS: ReadonlySet<string> = new Set([
  "SandboxUnavailable",
  "SandboxGone",
  "SnapshotGone",
  "SandboxEnding",
  "ImageNotReady",
  "SandboxNameTaken",
  "SandboxUnsupported",
]);

export function isSandboxError(failure: { readonly _tag: string }): failure is SandboxError {
  return SANDBOX_ERROR_TAGS.has(failure._tag);
}

export const SNAPSHOTS_KEPT = { snapshots: true } as const;

export type SnapshotsKept = typeof SNAPSHOTS_KEPT;

export interface SandboxRoute {
  readonly port: number;
  readonly url: string;
}

export interface ListedSandbox {
  readonly name: string;
  readonly status?: SandboxStatus | undefined;
  readonly running?: string | undefined;
  readonly tags?: Readonly<Record<string, string>> | undefined;
  readonly snapshotId?: string | undefined;
  readonly createdAt?: number | undefined;
  readonly timeout?: number | undefined;
  readonly vcpus?: number | undefined;
  readonly expiresAt?: number | undefined;
  readonly routes?: readonly SandboxRoute[] | undefined;
  readonly provider?: SandboxProviderKey | undefined;
}

export const SESSION_END = {
  STOPPED: "stopped",
  FAILED: "failed",
  ABORTED: "aborted",
} as const;

export type SessionEnd = (typeof SESSION_END)[keyof typeof SESSION_END];

export interface SandboxSession {
  readonly id: string;
  readonly sandboxName: string | undefined;
  readonly ended: SessionEnd | undefined;
  readonly status: string;
  readonly region: string;
  readonly vcpus: number;
  readonly memoryMb: number;
  readonly createdAt: number;
  readonly startedAt: number | undefined;
  readonly stoppedAt: number | undefined;
  readonly durationMs: number | undefined;
  readonly activeCpuMs: number | undefined;
  readonly networkTransfer:
    | { readonly ingressBytes: number; readonly egressBytes: number }
    | undefined;
}

export interface OpenedSandbox extends ListedSandbox {
  readonly running: string;
}

export interface CreatedSandbox extends OpenedSandbox {
  readonly driveKept: boolean;
}

export interface SandboxRunning {
  readonly name: string;
  readonly running: string;
}

export type SandboxTarget = string | SandboxRunning;

export interface CommandRun {
  readonly exitCode: number;
  readonly stdout: string;
  readonly stderr: string;
}

export interface InteractiveShell {
  readonly url: string;
  readonly token: Redacted.Redacted;
}

export interface HeaderRule {
  readonly path?: { readonly startsWith: string } | { readonly exact: string };
  readonly headers?: Readonly<Record<string, string>>;
  readonly set: Readonly<Record<string, string>>;
}

export interface NetworkPolicy {
  readonly hosts: Readonly<Record<string, readonly HeaderRule[]>>;
}

export const OPEN_INTERNET: NetworkPolicy = { hosts: {} };

export interface CommandAsk {
  readonly command: string;
  readonly args: readonly string[];
  readonly cwd?: string;
  readonly env?: Readonly<Record<string, string>>;
}

export type DetachedCommandAsk = CommandAsk &
  ({ readonly sudo: boolean } | { readonly user: string });

export type SandboxSource =
  | { readonly blank: true }
  | { readonly image: string }
  | { readonly snapshotId: string };

export type DriveOrigin = { readonly base: string } | { readonly ownedBy: string };

export type SandboxDrive =
  | { readonly fill: string; readonly at: string }
  | { readonly fork: DriveOrigin; readonly at: string }
  | { readonly own: true; readonly at: string };

export interface SandboxUser {
  readonly name: string;
  readonly homeFolders: readonly string[];
}

export interface SandboxCreate {
  readonly name: string;
  readonly provider?: SandboxProviderKey;
  readonly from: SandboxSource;
  readonly drive?: SandboxDrive;
  readonly tags: Readonly<Record<string, string>>;
  readonly vcpus?: number;
  readonly env: Readonly<Record<string, string>>;
  readonly user?: SandboxUser;
}

export type SandboxGetOrCreate = SandboxCreate;

export interface SandboxFile {
  readonly path: string;
  readonly contents: Uint8Array;
  readonly mode: number;
}
