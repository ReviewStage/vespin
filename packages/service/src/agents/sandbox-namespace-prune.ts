import {
  forgetGoneBoxInNamespace,
  markBoxCheckedInNamespace,
  pruneSnapshotsRecordedBefore,
  type SandboxNamespaceRecord,
  unnamedBoxesRecordedInNamespace,
} from "@repo/database/models/sandbox-namespace-records";
import { SandboxRegistry, type SandboxRegistryService } from "@repo/sandbox";
import { SANDBOX_PROVIDER_KEYS } from "@repo/wire";
import { Duration, Effect, Option } from "effect";

const BOX_PROBES = {
  PER_SWEEP: 10,
  CONCURRENCY: 5,
  WITHIN: Duration.seconds(5),
} as const;

const snapshotsExpired = (registry: SandboxRegistryService, now: number) =>
  Effect.forEach(registry.cloudProviders, (provider) =>
    Effect.flatMap(registry.cloud(provider), (sandbox) =>
      sandbox.snapshotRetention === undefined
        ? Effect.succeed(0)
        : pruneSnapshotsRecordedBefore(
            sandbox.provider,
            registry.namespace,
            new Date(now - Duration.toMillis(sandbox.snapshotRetention)),
          ),
    ),
  );

const providerAnsweredGone = (registry: SandboxRegistryService, box: SandboxNamespaceRecord) => {
  const provider = SANDBOX_PROVIDER_KEYS.find((key) => key === box.provider);

  if (provider === undefined) return Effect.succeed(false);

  return registry.cloud(provider).pipe(
    Effect.flatMap((sandbox) => sandbox.get(box.id)),
    Effect.timeoutOption(BOX_PROBES.WITHIN),
    Effect.map(Option.exists((listed) => listed === undefined)),
    Effect.catch((unread) => Effect.as(Effect.logWarning(unread.message), false)),
  );
};

const boxPruned = (registry: SandboxRegistryService, box: SandboxNamespaceRecord, now: number) =>
  Effect.flatMap(providerAnsweredGone(registry, box), (gone) =>
    gone
      ? forgetGoneBoxInNamespace(box)
      : Effect.as(markBoxCheckedInNamespace(box, new Date(now)), false),
  );

export const pruneSandboxNamespaceRecords = /* @__PURE__ */ Effect.fn(
  "agents/pruneSandboxNamespaceRecords",
)(function* (now: number) {
  const registry = yield* SandboxRegistry;

  if (registry.namespace === "") return 0;
  const expired = yield* snapshotsExpired(registry, now);
  const boxes = yield* unnamedBoxesRecordedInNamespace(registry.namespace, BOX_PROBES.PER_SWEEP);

  const pruned = yield* Effect.forEach(boxes, (box) => boxPruned(registry, box, now), {
    concurrency: BOX_PROBES.CONCURRENCY,
  });

  return expired.reduce((sum, count) => sum + count, 0) + pruned.filter(Boolean).length;
});
