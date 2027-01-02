import { Effect, Layer } from "effect";
import { CheckoutSnapshots } from "../checkout-snapshot.js";
import type { CheckoutSnapshot } from "../protocol.js";

export function fakeSnapshotOf(cwd: string, lineId: string): CheckoutSnapshot {
  return { commit: `snapshot-of-${lineId}`, head: `head-of-${cwd}`, branch: "main" };
}

export function fakeCheckoutSnapshots() {
  const layer = Layer.succeed(CheckoutSnapshots, {
    take: (cwd, _agentId, lineId) => Effect.succeed(fakeSnapshotOf(cwd, lineId)),
  });

  return { layer };
}
