import { Context, type Effect } from "effect";
import type { SandboxError } from "./vocabulary.js";

export const VERCEL_SNAPSHOT_STATUS = {
  CREATED: "created",
  FAILED: "failed",
  DELETED: "deleted",
} as const;

export type VercelSnapshotStatus =
  (typeof VERCEL_SNAPSHOT_STATUS)[keyof typeof VERCEL_SNAPSHOT_STATUS];

export const VERCEL_SNAPSHOT_CREATION_METHOD = {
  AUTOMATIC: "automatic",
} as const;

export interface VercelListedSandbox {
  readonly name: string;
  readonly persistent: boolean;
  readonly currentSnapshotId: string | undefined;
}

export interface VercelListedSnapshot {
  readonly id: string;
  readonly sourceSessionId: string;
  readonly status: VercelSnapshotStatus;
  readonly sizeBytes: number;
  readonly createdAt: number;
  readonly creationMethod: string | undefined;
}

export interface VercelListedDrive {
  readonly name: string;
  readonly currentSessionId: string | undefined;
  readonly currentSandboxName: string | undefined;
  readonly createdAt: number;
  readonly updatedAt: number;
}

export interface VercelSnapshotsService {
  readonly listSandboxes: (
    namePrefix?: string,
  ) => Effect.Effect<readonly VercelListedSandbox[], SandboxError>;
  readonly listSnapshots: (
    sandboxName?: string,
  ) => Effect.Effect<readonly VercelListedSnapshot[], SandboxError>;
  readonly deleteSnapshot: (snapshotId: string) => Effect.Effect<void, SandboxError>;
  readonly listDrives: () => Effect.Effect<readonly VercelListedDrive[], SandboxError>;
  readonly deleteDrive: (name: string) => Effect.Effect<void, SandboxError>;
}

export class VercelSnapshots extends Context.Service<VercelSnapshots, VercelSnapshotsService>()(
  "@repo/sandbox/VercelSnapshots",
) {}
