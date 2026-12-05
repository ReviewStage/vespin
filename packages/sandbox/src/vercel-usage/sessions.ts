import { Context, type Effect } from "effect";
import type { SandboxError } from "../vocabulary.js";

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

export type EndedSessions =
  | { readonly sessions: readonly SandboxSession[] }
  | { readonly unread: SandboxError };

export interface SandboxSessionsService {
  readonly sessionsOf: (name: string) => Effect.Effect<readonly SandboxSession[], SandboxError>;
  readonly endedBeforeDelete: (name: string) => Effect.Effect<EndedSessions>;
}

export class SandboxSessions extends Context.Service<SandboxSessions, SandboxSessionsService>()(
  "@repo/sandbox/SandboxSessions",
) {}
