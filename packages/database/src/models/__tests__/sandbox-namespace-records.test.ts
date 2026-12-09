import assert from "node:assert/strict";
import { it } from "@effect/vitest";
import { SANDBOX_PROVIDER, SANDBOX_RECORD_KIND } from "@repo/wire";
import { Effect } from "effect";
import { getTestDB } from "../../testing/index.js";
import {
  boxesRecordedInNamespace,
  forgetSandboxInNamespace,
  pruneSnapshotsRecordedBefore,
  recordSandboxInNamespace,
  sandboxRecordedInNamespace,
} from "../sandbox-namespace-records.js";

const PREVIEW_SNAPSHOT = {
  provider: SANDBOX_PROVIDER.SAIL,
  namespace: "pv1a2b3c-",
  kind: SANDBOX_RECORD_KIND.SNAPSHOT,
  id: "snap_preview",
};

const RECORDED_AT = new Date("2026-12-09T09:00:00Z");

it.layer(getTestDB())("a namespace's sandbox records", (it) => {
  it.effect("a namespace holds only what it recorded", () =>
    Effect.gen(function* () {
      yield* recordSandboxInNamespace(PREVIEW_SNAPSHOT, RECORDED_AT);

      const held = yield* Effect.all({
        own: sandboxRecordedInNamespace(PREVIEW_SNAPSHOT),
        production: sandboxRecordedInNamespace({ ...PREVIEW_SNAPSHOT, namespace: "" }),
        otherPreview: sandboxRecordedInNamespace({ ...PREVIEW_SNAPSHOT, namespace: "pv4d5e6f-" }),
        otherProvider: sandboxRecordedInNamespace({
          ...PREVIEW_SNAPSHOT,
          provider: SANDBOX_PROVIDER.INSTABOX,
        }),
        asSandbox: sandboxRecordedInNamespace({
          ...PREVIEW_SNAPSHOT,
          kind: SANDBOX_RECORD_KIND.SANDBOX,
        }),
      });

      assert.deepEqual(held, {
        own: true,
        production: false,
        otherPreview: false,
        otherProvider: false,
        asSandbox: false,
      });
    }),
  );

  it.effect("a prune reaches only its own namespace's snapshots recorded before the cutoff", () =>
    Effect.gen(function* () {
      const namespace = "pv7a8b9c-";
      const old = { ...PREVIEW_SNAPSHOT, namespace, id: "snap_old" };
      const fresh = { ...old, id: "snap_fresh" };
      const otherPreview = { ...old, namespace: "pv0d1e2f-" };
      const box = { ...old, kind: SANDBOX_RECORD_KIND.SANDBOX, id: "box_standing" };
      const forgotten = { ...box, id: "box_forgotten" };

      yield* recordSandboxInNamespace(old, RECORDED_AT);
      yield* recordSandboxInNamespace(otherPreview, RECORDED_AT);
      yield* recordSandboxInNamespace(box, RECORDED_AT);
      yield* recordSandboxInNamespace(forgotten, RECORDED_AT);
      yield* recordSandboxInNamespace(fresh, new Date("2026-12-10T09:00:00Z"));
      yield* forgetSandboxInNamespace(forgotten);

      const pruned = yield* pruneSnapshotsRecordedBefore(
        old.provider,
        namespace,
        new Date("2026-12-10T00:00:00Z"),
      );

      const held = yield* Effect.all({
        old: sandboxRecordedInNamespace(old),
        fresh: sandboxRecordedInNamespace(fresh),
        otherPreview: sandboxRecordedInNamespace(otherPreview),
        box: sandboxRecordedInNamespace(box),
      });

      assert.deepEqual(
        { pruned, held, boxes: yield* boxesRecordedInNamespace(namespace, 10) },
        {
          pruned: 1,
          held: { old: false, fresh: true, otherPreview: true, box: true },
          boxes: [box],
        },
      );
    }),
  );
});
