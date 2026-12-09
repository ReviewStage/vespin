import assert from "node:assert/strict";
import { it } from "@effect/vitest";
import { sandboxRecordedInNamespace } from "@repo/database/models/sandbox-namespace-records";
import { getTestDB } from "@repo/database/testing";
import { SANDBOX_IDS, SandboxRegistry } from "@repo/sandbox";
import { MEMORY_PROVIDER, memorySandbox } from "@repo/sandbox/testing";
import { SANDBOX_RECORD_KIND, type SandboxRecordKind } from "@repo/wire";
import { Duration, Effect } from "effect";
import { deploymentSandboxLayer, deploymentSandboxNamespace } from "./deployment-sandboxes.js";
import { pruneSandboxNamespaceRecords } from "./sandbox-namespace-prune.js";

const PREVIEW = { VERCEL_ENV: "preview", DATABASE_URL: "postgres://prune.test/vespin" };

const NAMESPACE = deploymentSandboxNamespace(PREVIEW) ?? "";

const RETENTION = Duration.days(30);

const BLANK_CREATE = { from: { blank: true }, tags: {}, env: {} } as const;

const recorded = (kind: SandboxRecordKind, id: string) =>
  sandboxRecordedInNamespace({ provider: MEMORY_PROVIDER, namespace: NAMESPACE, kind, id });

const sweptAt = (days: number) =>
  pruneSandboxNamespaceRecords(Duration.toMillis(Duration.days(days)));

const previewOver = (sandbox: ReturnType<typeof memorySandbox>) => {
  const layer = deploymentSandboxLayer(sandbox.layer, PREVIEW);

  return {
    preview: Effect.flatMap(SandboxRegistry, (registry) =>
      registry.cloud(registry.deploymentDefault),
    ).pipe(Effect.provide(layer)),
    swept: (days: number) => Effect.provide(sweptAt(days), layer),
  };
};

it.layer(getTestDB())("pruning a Preview's sandbox records", (it) => {
  it.effect("a snapshot's record stands until its provider's retention has passed", () =>
    Effect.gen(function* () {
      const sandbox = memorySandbox({}, { ids: SANDBOX_IDS.OPAQUE, snapshotRetention: RETENTION });
      const { preview, swept } = previewOver(sandbox);
      const scoped = yield* preview;
      const made = yield* scoped.create({ ...BLANK_CREATE, label: "kept" });
      const snapshotId = yield* scoped.snapshot(made.name);

      yield* swept(29);
      const live = yield* recorded(SANDBOX_RECORD_KIND.SNAPSHOT, snapshotId);
      yield* swept(31);
      const expired = yield* recorded(SANDBOX_RECORD_KIND.SNAPSHOT, snapshotId);

      assert.deepEqual({ live, expired }, { live: true, expired: false });
    }),
  );

  it.effect("a snapshot's record stands with no retention declared, until its delete", () =>
    Effect.gen(function* () {
      const sandbox = memorySandbox({}, { ids: SANDBOX_IDS.OPAQUE });
      const { preview, swept } = previewOver(sandbox);
      const scoped = yield* preview;
      const made = yield* scoped.create({ ...BLANK_CREATE, label: "unbounded" });
      const snapshotId = yield* scoped.snapshot(made.name);

      yield* swept(365);
      const unbounded = yield* recorded(SANDBOX_RECORD_KIND.SNAPSHOT, snapshotId);
      yield* scoped.deleteSnapshot(snapshotId);
      const deleted = yield* recorded(SANDBOX_RECORD_KIND.SNAPSHOT, snapshotId);

      assert.deepEqual({ unbounded, deleted }, { unbounded: true, deleted: false });
    }),
  );

  it.effect("a box's record goes once the provider answers it gone, and a standing one stays", () =>
    Effect.gen(function* () {
      const sandbox = memorySandbox({}, { ids: SANDBOX_IDS.OPAQUE });
      const { preview, swept } = previewOver(sandbox);
      const scoped = yield* preview;
      const standing = yield* scoped.create({ ...BLANK_CREATE, label: "standing" });
      const vanished = yield* scoped.create({ ...BLANK_CREATE, label: "vanished" });
      sandbox.state.sandboxes.delete(vanished.name);

      yield* swept(0);

      const held = {
        standing: yield* recorded(SANDBOX_RECORD_KIND.SANDBOX, standing.name),
        vanished: yield* recorded(SANDBOX_RECORD_KIND.SANDBOX, vanished.name),
      };

      assert.deepEqual(held, { standing: true, vanished: false });
    }),
  );
});
