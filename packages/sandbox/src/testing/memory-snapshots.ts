import { Effect, Layer } from "effect";
import {
  type VercelListedSandbox,
  type VercelListedSnapshot,
  VercelSnapshots,
  type VercelSnapshotsService,
} from "../vercel-snapshots.js";

export interface MemoryVercelSnapshots {
  readonly layer: Layer.Layer<VercelSnapshots>;
  readonly service: VercelSnapshotsService;
  readonly sandboxes: VercelListedSandbox[];
  readonly sandboxSnapshots: Map<string, VercelListedSnapshot[]>;
  readonly projectSnapshots: VercelListedSnapshot[];
  readonly deleted: string[];
}

export function memoryVercelSnapshots(): MemoryVercelSnapshots {
  const sandboxes: VercelListedSandbox[] = [];
  const sandboxSnapshots = new Map<string, VercelListedSnapshot[]>();
  const projectSnapshots: VercelListedSnapshot[] = [];
  const deleted: string[] = [];

  const service: VercelSnapshotsService = {
    listSandboxes: (namePrefix) =>
      Effect.sync(() =>
        namePrefix === undefined || namePrefix === ""
          ? [...sandboxes]
          : sandboxes.filter((each) => each.name.startsWith(namePrefix)),
      ),
    listSnapshots: (sandboxName) =>
      Effect.sync(() => {
        if (sandboxName !== undefined) return [...(sandboxSnapshots.get(sandboxName) ?? [])];

        const byId = new Map<string, VercelListedSnapshot>();

        for (const listed of sandboxSnapshots.values()) {
          for (const snap of listed) byId.set(snap.id, snap);
        }

        for (const snap of projectSnapshots) byId.set(snap.id, snap);

        return [...byId.values()];
      }),
    deleteSnapshot: (snapshotId) =>
      Effect.sync(() => {
        deleted.push(snapshotId);

        for (const [name, listed] of sandboxSnapshots) {
          sandboxSnapshots.set(
            name,
            listed.filter((each) => each.id !== snapshotId),
          );
        }

        const index = projectSnapshots.findIndex((each) => each.id === snapshotId);

        if (index !== -1) projectSnapshots.splice(index, 1);
      }),
  };

  return {
    layer: Layer.succeed(VercelSnapshots, service),
    service,
    sandboxes,
    sandboxSnapshots,
    projectSnapshots,
    deleted,
  };
}
