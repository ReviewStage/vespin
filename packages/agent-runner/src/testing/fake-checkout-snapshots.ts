import { Effect, Layer } from "effect";
import { CheckoutSnapshots } from "../checkout-snapshot.js";
import type { CheckoutSnapshot, TurnFilesSummary } from "../protocol.js";

export function fakeSnapshotOf(cwd: string, lineId: string): CheckoutSnapshot {
  return { commit: `snapshot-of-${lineId}`, head: `head-of-${cwd}`, branch: "main" };
}

export function fakeFilesOf(from: string): TurnFilesSummary {
  return {
    total: 1,
    additions: [...from].reduce((sum, character) => sum + character.charCodeAt(0), 0),
    deletions: 1,
  };
}

export function fakeCheckoutSnapshots(missing = false, changed = false) {
  const layer = Layer.succeed(CheckoutSnapshots, {
    take: (cwd, _agentId, lineId) =>
      Effect.succeed(missing ? undefined : fakeSnapshotOf(cwd, lineId)),
    summarize: (_cwd, from) => Effect.succeed(changed ? fakeFilesOf(from) : undefined),
  });

  return { layer };
}
