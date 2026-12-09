import {
  boxesRecordedInNamespace,
  pruneSnapshotsRecordedBefore,
  type SandboxNamespaceRecord,
} from "@repo/database/models/sandbox-namespace-records";
import { SandboxRegistry, type SandboxRegistryService } from "@repo/sandbox";
import { sandboxProviderOf } from "@repo/wire";
import { Duration, Effect } from "effect";

const BOXES_CHECKED_PER_SWEEP = 25;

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

const boxGone = (registry: SandboxRegistryService, box: SandboxNamespaceRecord) => {
  const provider = sandboxProviderOf(box.provider);

  if (provider === undefined) return Effect.succeed(false);

  return registry.cloud(provider).pipe(
    Effect.flatMap((sandbox) => sandbox.get(box.id)),
    Effect.map((listed) => listed === undefined),
    Effect.catch((unread) => Effect.as(Effect.logWarning(unread.message), false)),
  );
};

export const pruneSandboxNamespaceRecords = /* @__PURE__ */ Effect.fn(
  "agents/pruneSandboxNamespaceRecords",
)(function* (now: number) {
  const registry = yield* SandboxRegistry;

  if (registry.namespace === "") return 0;
  const expired = yield* snapshotsExpired(registry, now);
  const boxes = yield* boxesRecordedInNamespace(registry.namespace, BOXES_CHECKED_PER_SWEEP);
  const gone = yield* Effect.forEach(boxes, (box) => boxGone(registry, box));

  return expired.reduce((sum, pruned) => sum + pruned, 0) + gone.filter(Boolean).length;
});
