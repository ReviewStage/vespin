import assert from "node:assert/strict";
import { it } from "@effect/vitest";
import { SANDBOX_PROVIDER, SANDBOX_RECORD_KIND } from "@repo/wire";
import { Effect } from "effect";
import { getTestDB } from "../../testing/index.js";
import {
  forgetSandboxInNamespace,
  markBoxCheckedInNamespace,
  pruneSnapshotsRecordedBefore,
  recordSandboxInNamespace,
  sandboxRecordedInNamespace,
  unnamedBoxesRecordedInNamespace,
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
      yield* recordSandboxInNamespace(PREVIEW_SNAPSHOT, RECORDED_AT, undefined);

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

      yield* recordSandboxInNamespace(old, RECORDED_AT, undefined);
      yield* recordSandboxInNamespace(otherPreview, RECORDED_AT, undefined);
      yield* recordSandboxInNamespace(box, RECORDED_AT, undefined);
      yield* recordSandboxInNamespace(forgotten, RECORDED_AT, undefined);
      yield* recordSandboxInNamespace(fresh, new Date("2026-12-10T09:00:00Z"), undefined);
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
        { pruned, held, boxes: yield* unnamedBoxesRecordedInNamespace(namespace, 10) },
        {
          pruned: 1,
          held: { old: false, fresh: true, otherPreview: true, box: true },
          boxes: [box],
        },
      );
    }),
  );

  it.effect("the boxes to check rotate past the ones checked last", () =>
    Effect.gen(function* () {
      const namespace = "pv3c4d5e-";

      const older = {
        ...PREVIEW_SNAPSHOT,
        namespace,
        kind: SANDBOX_RECORD_KIND.SANDBOX,
        id: "box_old",
      };

      const newer = { ...older, id: "box_new" };

      yield* recordSandboxInNamespace(older, RECORDED_AT, undefined);
      yield* recordSandboxInNamespace(newer, new Date("2026-12-09T10:00:00Z"), undefined);
      const first = yield* unnamedBoxesRecordedInNamespace(namespace, 1);
      yield* markBoxCheckedInNamespace(older, new Date("2026-12-09T11:00:00Z"));
      const next = yield* unnamedBoxesRecordedInNamespace(namespace, 1);

      assert.deepEqual({ first, next }, { first: [older], next: [newer] });
    }),
  );
});
