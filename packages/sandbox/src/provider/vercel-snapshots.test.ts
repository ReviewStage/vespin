import { it } from "@effect/vitest";
import {
  APIError,
  Drive,
  DriveAPIError,
  Sandbox as VercelSandbox,
  Snapshot as VercelSnapshot,
} from "@vercel/sandbox";
import { Effect, Exit } from "effect";
import { afterEach, expect, vi } from "vitest";
import { VercelSnapshots } from "../vercel-snapshots.js";
import { vercelSnapshotsLayer } from "./vercel-snapshots.js";

const AT = Date.UTC(2026, 11, 14, 12, 0, 0);

const VERCEL_MAX_PAGE = 50;

afterEach(() => {
  vi.restoreAllMocks();
});

function paginatorOf<T>(items: readonly T[]) {
  return {
    toArray: async () => [...items],
  };
}

it.effect("lists Vercel sandboxes and snapshots and deletes a snapshot", () =>
  Effect.gen(function* () {
    // SAFETY: listSandboxes only calls .toArray() on the returned Paginator.
    const sandboxPaginator = paginatorOf([
      {
        name: "agent-sandbox-1",
        persistent: true,
        createdAt: AT,
        updatedAt: AT,
        currentSessionId: "sess_1",
        currentSnapshotId: "snap_current",
        status: "stopped" as const,
      },
    ]) as Awaited<ReturnType<typeof VercelSandbox.list>>;

    const listSandboxesSpy = vi.spyOn(VercelSandbox, "list").mockResolvedValue(sandboxPaginator);

    // SAFETY: listSnapshots only calls .toArray() on the returned Paginator.
    const snapshotPaginator = paginatorOf([
      {
        id: "snap_old",
        sourceSessionId: "sess_0",
        region: "iad1",
        status: "created" as const,
        sizeBytes: 2_000_000,
        createdAt: AT - 10_000,
        updatedAt: AT - 10_000,
        creationMethod: "automatic",
      },
    ]) as Awaited<ReturnType<typeof VercelSnapshot.list>>;

    const listSnapshotsSpy = vi.spyOn(VercelSnapshot, "list").mockResolvedValue(snapshotPaginator);

    const snapshotHandle = new VercelSnapshot({
      snapshot: {
        id: "snap_old",
        sourceSessionId: "sess_0",
        region: "iad1",
        status: "created",
        sizeBytes: 2_000_000,
        createdAt: AT - 10_000,
        updatedAt: AT - 10_000,
        creationMethod: "automatic",
      },
    });

    const deleteMock = vi.spyOn(snapshotHandle, "delete").mockResolvedValue(undefined);
    vi.spyOn(VercelSnapshot, "get").mockResolvedValue(snapshotHandle);

    const snapshots = yield* VercelSnapshots;
    const listedSandboxes = yield* snapshots.listSandboxes("pv123456-");
    const listedSnapshots = yield* snapshots.listSnapshots("agent-sandbox-1");
    yield* snapshots.deleteSnapshot("snap_old");

    expect(listSandboxesSpy).toHaveBeenCalledWith(
      expect.objectContaining({ namePrefix: "pv123456-", sortBy: "name" }),
    );
    expect(listSnapshotsSpy).toHaveBeenCalledWith(
      expect.objectContaining({ name: "agent-sandbox-1" }),
    );

    for (const [params] of [...listSandboxesSpy.mock.calls, ...listSnapshotsSpy.mock.calls]) {
      expect(params?.limit).toBeLessThanOrEqual(VERCEL_MAX_PAGE);
    }

    expect(listedSandboxes).toEqual([
      {
        name: "agent-sandbox-1",
        persistent: true,
        currentSnapshotId: "snap_current",
      },
    ]);
    expect(listedSnapshots).toEqual([
      {
        id: "snap_old",
        sourceSessionId: "sess_0",
        status: "created",
        sizeBytes: 2_000_000,
        createdAt: AT - 10_000,
        creationMethod: "automatic",
      },
    ]);
    expect(deleteMock).toHaveBeenCalledTimes(1);
  }).pipe(Effect.provide(vercelSnapshotsLayer)),
);

it.effect("treats a 404 when listing or deleting a gone snapshot as empty / already deleted", () =>
  Effect.gen(function* () {
    const gone = Object.assign(new Error("not found"), { status: 404 });
    vi.spyOn(VercelSnapshot, "list").mockRejectedValue(gone);
    vi.spyOn(VercelSnapshot, "get").mockRejectedValue(gone);

    const snapshots = yield* VercelSnapshots;
    const listed = yield* snapshots.listSnapshots("agent-sandbox-gone");
    yield* snapshots.deleteSnapshot("snap_gone");

    expect(listed).toEqual([]);
  }).pipe(Effect.provide(vercelSnapshotsLayer)),
);

function snapshotIn(status: "created" | "deleted" | "failed") {
  return new VercelSnapshot({
    snapshot: {
      id: "snap_settled",
      sourceSessionId: "sess_0",
      region: "iad1",
      status,
      sizeBytes: 1_000,
      createdAt: AT,
      updatedAt: AT,
      creationMethod: "automatic",
    },
  });
}

function answered(status: number, text: string): APIError<unknown> {
  return new APIError(new Response(text, { status }), {
    message: `Status code ${status} is not ok: ${text}`,
    text,
  });
}

it.effect(
  "deletes a snapshot already deleted, expired, or no longer created as done, and fails on any other refusal",
  () =>
    Effect.gen(function* () {
      const snapshots = yield* VercelSnapshots;

      const deletedHandle = snapshotIn("deleted");

      const deletedDelete = vi
        .spyOn(deletedHandle, "delete")
        .mockRejectedValue(answered(400, "snapshot is deleted"));

      vi.spyOn(VercelSnapshot, "get").mockResolvedValueOnce(deletedHandle);
      yield* snapshots.deleteSnapshot("snap_settled");
      expect(deletedDelete).not.toHaveBeenCalled();

      for (const refusal of [
        answered(409, "snapshot has expired"),
        answered(400, "snapshot was deleted"),
      ]) {
        const handle = snapshotIn("created");
        vi.spyOn(handle, "delete").mockRejectedValue(refusal);
        vi.spyOn(VercelSnapshot, "get").mockResolvedValueOnce(handle);
        yield* snapshots.deleteSnapshot("snap_settled");
      }

      const failingHandle = snapshotIn("created");
      vi.spyOn(failingHandle, "delete").mockRejectedValue(answered(500, "internal error"));
      vi.spyOn(VercelSnapshot, "get").mockResolvedValueOnce(failingHandle);
      const failed = yield* Effect.exit(snapshots.deleteSnapshot("snap_settled"));

      expect(Exit.isFailure(failed)).toBe(true);
    }).pipe(Effect.provide(vercelSnapshotsLayer)),
);

function driveOf(
  name: string,
  overrides?: { currentSessionId?: string; currentSandboxName?: string },
) {
  return new Drive({
    drive: {
      id: `drv_${name}`,
      name,
      projectId: "prj_1",
      region: "iad1",
      maxSizeBytes: 1_000_000,
      createdAt: AT - 20_000,
      updatedAt: AT - 10_000,
      ...overrides,
    },
  });
}

it.effect("lists Vercel drives and deletes a drive idempotently", () =>
  Effect.gen(function* () {
    const listedDrive = driveOf("pv123456-agent-sandbox-1-drive");

    const attachedDrive = driveOf("agent-sandbox-2-drive", {
      currentSessionId: "sess_2",
      currentSandboxName: "agent-sandbox-2",
    });

    // SAFETY: listDrives only calls .toArray() on the returned Paginator.
    const drivePaginator = paginatorOf([listedDrive, attachedDrive]) as Awaited<
      ReturnType<typeof Drive.list>
    >;

    const listDrivesSpy = vi.spyOn(Drive, "list").mockResolvedValue(drivePaginator);
    const deleteMock = vi.spyOn(listedDrive, "delete").mockResolvedValue(undefined);
    vi.spyOn(Drive, "get").mockResolvedValueOnce(listedDrive);

    const snapshots = yield* VercelSnapshots;
    const drives = yield* snapshots.listDrives();
    yield* snapshots.deleteDrive(listedDrive.name);

    expect(listDrivesSpy).toHaveBeenCalledWith(expect.objectContaining({ limit: VERCEL_MAX_PAGE }));
    expect(drives).toEqual([
      {
        name: "pv123456-agent-sandbox-1-drive",
        currentSessionId: undefined,
        currentSandboxName: undefined,
        createdAt: AT - 20_000,
        updatedAt: AT - 10_000,
      },
      {
        name: "agent-sandbox-2-drive",
        currentSessionId: "sess_2",
        currentSandboxName: "agent-sandbox-2",
        createdAt: AT - 20_000,
        updatedAt: AT - 10_000,
      },
    ]);
    expect(deleteMock).toHaveBeenCalledTimes(1);

    const notFound = new DriveAPIError(new Response("not found", { status: 404 }), {
      message: "Status code 404 is not ok: not found",
      text: "not found",
    });

    vi.spyOn(Drive, "get").mockRejectedValueOnce(notFound);
    yield* snapshots.deleteDrive("already-gone-drive");

    const attachedError = new DriveAPIError(new Response("drive_attached", { status: 409 }), {
      message: "Status code 409 is not ok: drive_attached",
      text: "drive_attached",
    });

    const busyDrive = driveOf("busy-drive");
    vi.spyOn(busyDrive, "delete").mockRejectedValueOnce(attachedError);
    vi.spyOn(Drive, "get").mockResolvedValueOnce(busyDrive);
    const failed = yield* Effect.exit(snapshots.deleteDrive("busy-drive"));

    expect(Exit.isFailure(failed)).toBe(true);
  }).pipe(Effect.provide(vercelSnapshotsLayer)),
);
