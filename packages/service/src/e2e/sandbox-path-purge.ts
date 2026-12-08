import { Sandbox } from "@repo/sandbox";
import { Effect, Exit } from "effect";
import {
  baseRowsNaming,
  type SnapshotScope,
  snapshotRowsForgotten,
  snapshotRowsIn,
} from "./sandbox-path-rows.js";

const PREVIEW_NAMESPACE = /^pv[0-9a-f]{6}-$/u;

export const SNAPSHOT_PURGE_REFUSAL = {
  NOT_PREVIEW: "this deployment's namespace is not a Preview's",
  BASE: "a base snapshot row names the snapshot",
  UNRECORDED:
    "no session or seed row of this deployment's namespace and provider names the snapshot",
  RUNNING: "a run is going",
} as const;

const LISTED_UNKNOWN = "the provider's snapshot list could not be read";

export const snapshotPurged = <E, R>(
  snapshotId: string,
  running: boolean,
  listed: Effect.Effect<readonly string[], E, R>,
) =>
  Effect.gen(function* () {
    const sandbox = yield* Sandbox;

    const scope: SnapshotScope = {
      namespace: sandbox.namespace,
      provider: sandbox.provider,
      snapshotId,
    };

    if (!PREVIEW_NAMESPACE.test(scope.namespace)) {
      return { refused: SNAPSHOT_PURGE_REFUSAL.NOT_PREVIEW, scope } as const;
    }

    const bases = yield* baseRowsNaming(snapshotId);

    if (bases.length > 0) return { refused: SNAPSHOT_PURGE_REFUSAL.BASE, scope, bases } as const;
    const matched = yield* snapshotRowsIn(scope);

    if (matched.sessions.length + matched.seeds.length === 0) {
      return { refused: SNAPSHOT_PURGE_REFUSAL.UNRECORDED, scope } as const;
    }

    if (running) return { refused: SNAPSHOT_PURGE_REFUSAL.RUNNING, scope, matched } as const;
    yield* sandbox.deleteSnapshot(snapshotId);
    const after = yield* Effect.exit(listed);

    const afterListed = Exit.isSuccess(after) ? after.value.includes(snapshotId) : LISTED_UNKNOWN;

    if (afterListed !== false) {
      return { unconfirmed: snapshotId, scope, matched, afterListed } as const;
    }

    yield* snapshotRowsForgotten(scope);

    return { purged: snapshotId, scope, matched, afterListed } as const;
  });
