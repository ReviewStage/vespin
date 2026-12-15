import { it } from "@effect/vitest";
import { Sandbox as VercelSandbox, Snapshot as VercelSnapshot } from "@vercel/sandbox";
import { Effect } from "effect";
import { afterEach, expect, vi } from "vitest";
import { VercelSnapshots } from "../vercel-snapshots.js";
import { vercelSnapshotsLayer } from "./vercel-snapshots.js";

const AT = Date.UTC(2026, 11, 14, 12, 0, 0);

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
      expect.objectContaining({ namePrefix: "pv123456-" }),
    );
    expect(listSnapshotsSpy).toHaveBeenCalledWith(
      expect.objectContaining({ name: "agent-sandbox-1" }),
    );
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
