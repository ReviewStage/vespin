import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { it } from "@effect/vitest";
import { adoptedSessionSandbox } from "@repo/database/models/agent-session-sandboxes";
import { sandboxRecordedInNamespace } from "@repo/database/models/sandbox-namespace-records";
import { getTestDB, openAccount, openAgentOnOwnTask, openWorkspace } from "@repo/database/testing";
import { SANDBOX_IDS, SandboxRegistry } from "@repo/sandbox";
import { MEMORY_PROVIDER, memorySandbox, memorySnapshotExpiry } from "@repo/sandbox/testing";
import { SANDBOX_RECORD_KIND, type SandboxRecordKind } from "@repo/wire";
import { Duration, Effect } from "effect";
import { TestClock } from "effect/testing";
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
      const sandbox = memorySandbox(
        {},
        {
          ids: SANDBOX_IDS.OPAQUE,
          snapshotExpiry: memorySnapshotExpiry(RETENTION),
        },
      );

      const { preview, swept } = previewOver(sandbox);
      const scoped = yield* preview;
      const made = yield* scoped.create({ ...BLANK_CREATE, label: "kept" });
      const { id: snapshotId } = yield* scoped.snapshot(made.name);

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
      const { id: snapshotId } = yield* scoped.snapshot(made.name);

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

  it.effect("recording a snapshot drops its provider's records past retention, with no sweep", () =>
    Effect.gen(function* () {
      const sandbox = memorySandbox(
        {},
        {
          ids: SANDBOX_IDS.OPAQUE,
          snapshotExpiry: memorySnapshotExpiry(RETENTION),
        },
      );

      const scoped = yield* previewOver(sandbox).preview;
      const made = yield* scoped.create({ ...BLANK_CREATE, label: "recorded" });
      const { id: expired } = yield* scoped.snapshot(made.name);
      yield* TestClock.adjust(Duration.days(31));
      const later = yield* scoped.create({ ...BLANK_CREATE, label: "recorded-later" });
      const { id: taken } = yield* scoped.snapshot(later.name);

      const held = {
        expired: yield* recorded(SANDBOX_RECORD_KIND.SNAPSHOT, expired),
        taken: yield* recorded(SANDBOX_RECORD_KIND.SNAPSHOT, taken),
      };

      assert.deepEqual(held, { expired: false, taken: true });
    }),
  );

  it.effect("a gone box keeps its record while a session still names it", () =>
    Effect.gen(function* () {
      const sandbox = memorySandbox({}, { ids: SANDBOX_IDS.OPAQUE });
      const { preview, swept } = previewOver(sandbox);
      const scoped = yield* preview;
      const named = yield* scoped.create({ ...BLANK_CREATE, label: "named" });
      const userId = yield* openAccount;
      const agentId = yield* openAgentOnOwnTask(userId, yield* openWorkspace(userId));

      yield* adoptedSessionSandbox(
        { sessionId: `wrun_${randomUUID()}`, agentId, recordedAt: new Date(0) },
        { provider: MEMORY_PROVIDER, namespace: NAMESPACE, instanceId: named.name },
      );
      sandbox.state.sandboxes.delete(named.name);
      yield* swept(0);

      assert.equal(yield* recorded(SANDBOX_RECORD_KIND.SANDBOX, named.name), true);
    }),
  );
});
