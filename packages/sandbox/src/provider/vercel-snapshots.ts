import { cutText } from "@repo/wire";
import {
  APIError,
  Drive,
  DriveAPIError,
  Sandbox as VercelSandbox,
  Snapshot as VercelSnapshot,
} from "@vercel/sandbox";
import { Effect, Layer } from "effect";
import { errorWords, REFUSAL, sandboxRefusal } from "../refusal.js";
import {
  VERCEL_SNAPSHOT_STATUS,
  type VercelListedDrive,
  type VercelListedSandbox,
  type VercelListedSnapshot,
  VercelSnapshots,
  type VercelSnapshotsService,
} from "../vercel-snapshots.js";
import { SANDBOX_CALL, type SandboxCall, SandboxUnavailable } from "../vocabulary.js";

const PAGE = { LIMIT: 50 } as const;

const ANSWERED_SETTLED: ReadonlySet<number> = new Set([400, 409]);

const SETTLED_SAID = /expired|deleted/iu;

const DETAIL_CHARS = 300;

const TOKEN_LIKE = /[A-Za-z0-9._~+-]{20,}=*/gu;

function said(text: string): string {
  return cutText(text.replace(TOKEN_LIKE, "[redacted]").replace(/\s+/gu, " ").trim(), DETAIL_CHARS);
}

function isGoneRefusal(cause: unknown): boolean {
  const { code } = sandboxRefusal(cause);

  return code === REFUSAL.GONE || code === REFUSAL.SNAPSHOT_GONE;
}

function isAlreadyDeleted(cause: unknown): boolean {
  if (isGoneRefusal(cause)) return true;

  return (
    cause instanceof APIError &&
    ANSWERED_SETTLED.has(cause.response.status) &&
    SETTLED_SAID.test(`${cause.text ?? ""} ${cause.message}`)
  );
}

function unavailableOf(call: SandboxCall, cause: unknown): SandboxUnavailable {
  return new SandboxUnavailable({ call, detail: said(errorWords(cause)) });
}

function listSandboxes(
  namePrefix?: string,
): Effect.Effect<readonly VercelListedSandbox[], SandboxUnavailable> {
  return Effect.tryPromise({
    try: async (signal) => {
      const page = await VercelSandbox.list({
        ...(namePrefix === undefined || namePrefix === ""
          ? undefined
          : { namePrefix, sortBy: "name" as const }),
        limit: PAGE.LIMIT,
        signal,
      });

      return (await page.toArray()).map(
        (each): VercelListedSandbox => ({
          name: each.name,
          persistent: each.persistent,
          currentSnapshotId: each.currentSnapshotId,
        }),
      );
    },
    catch: (cause) => unavailableOf(SANDBOX_CALL.GET, cause),
  }).pipe(Effect.withSpan("web/vercelListSandboxes"));
}

function listSnapshots(
  sandboxName?: string,
): Effect.Effect<readonly VercelListedSnapshot[], SandboxUnavailable> {
  return Effect.tryPromise({
    try: async (signal) => {
      const page = await VercelSnapshot.list({
        ...(sandboxName === undefined ? undefined : { name: sandboxName }),
        limit: PAGE.LIMIT,
        signal,
      });

      return (await page.toArray()).map(
        (each): VercelListedSnapshot => ({
          id: each.id,
          sourceSessionId: each.sourceSessionId,
          status: each.status,
          sizeBytes: each.sizeBytes,
          createdAt: each.createdAt,
          creationMethod: each.creationMethod,
        }),
      );
    },
    catch: (cause) => cause,
  }).pipe(
    Effect.catchIf(isGoneRefusal, () => Effect.succeed<readonly VercelListedSnapshot[]>([])),
    Effect.mapError((cause) => unavailableOf(SANDBOX_CALL.SNAPSHOT, cause)),
    Effect.withSpan("web/vercelListSnapshots"),
  );
}

function deleteSnapshot(snapshotId: string): Effect.Effect<void, SandboxUnavailable> {
  return Effect.tryPromise({
    try: async (signal) => {
      const snapshot = await VercelSnapshot.get({ snapshotId, signal });

      if (snapshot.status !== VERCEL_SNAPSHOT_STATUS.CREATED) return;
      await snapshot.delete({ signal });
    },
    catch: (cause) => cause,
  }).pipe(
    Effect.catchIf(isAlreadyDeleted, () => Effect.void),
    Effect.mapError((cause) => unavailableOf(SANDBOX_CALL.SNAPSHOT, cause)),
    Effect.withSpan("web/vercelDeleteSnapshot"),
  );
}

const NOT_FOUND_STATUS = 404;

function isDriveGone(cause: unknown): boolean {
  if (isGoneRefusal(cause)) return true;

  return cause instanceof DriveAPIError && cause.response.status === NOT_FOUND_STATUS;
}

function listDrives(): Effect.Effect<readonly VercelListedDrive[], SandboxUnavailable> {
  return Effect.tryPromise({
    try: async (signal) => {
      const page = await Drive.list({
        limit: PAGE.LIMIT,
        signal,
      });

      return (await page.toArray()).map(
        (each): VercelListedDrive => ({
          name: each.name,
          currentSessionId: each.currentSessionId,
          currentSandboxName: each.currentSandboxName,
          createdAt: each.createdAt.getTime(),
          updatedAt: each.updatedAt.getTime(),
        }),
      );
    },
    catch: (cause) => unavailableOf(SANDBOX_CALL.VOLUME, cause),
  }).pipe(Effect.withSpan("web/vercelListDrives"));
}

function deleteDrive(name: string): Effect.Effect<void, SandboxUnavailable> {
  return Effect.tryPromise({
    try: async (signal) => {
      const drive = await Drive.get({ name, signal });
      await drive.delete({ signal });
    },
    catch: (cause) => cause,
  }).pipe(
    Effect.catchIf(isDriveGone, () => Effect.void),
    Effect.mapError((cause) => unavailableOf(SANDBOX_CALL.VOLUME, cause)),
    Effect.withSpan("web/vercelDeleteDrive"),
  );
}

const vercelSnapshots: VercelSnapshotsService = {
  listSandboxes,
  listSnapshots,
  deleteSnapshot,
  listDrives,
  deleteDrive,
};

export const vercelSnapshotsLayer: Layer.Layer<VercelSnapshots> = Layer.succeed(
  VercelSnapshots,
  vercelSnapshots,
);
