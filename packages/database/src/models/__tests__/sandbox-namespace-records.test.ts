import assert from "node:assert/strict";
import { it } from "@effect/vitest";
import { SANDBOX_PROVIDER, SANDBOX_RECORD_KIND } from "@repo/wire";
import { Effect } from "effect";
import { getTestDB } from "../../testing/index.js";
import {
  forgetSandboxInNamespace,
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
  it.effect("a namespace holds only what it recorded, until it forgets it", () =>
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

      yield* forgetSandboxInNamespace({ ...PREVIEW_SNAPSHOT, namespace: "" });
      const keptPastOthersForget = yield* sandboxRecordedInNamespace(PREVIEW_SNAPSHOT);
      yield* forgetSandboxInNamespace(PREVIEW_SNAPSHOT);

      assert.deepEqual(
        {
          ...held,
          keptPastOthersForget,
          forgotten: yield* sandboxRecordedInNamespace(PREVIEW_SNAPSHOT),
        },
        {
          own: true,
          production: false,
          otherPreview: false,
          otherProvider: false,
          asSandbox: false,
          keptPastOthersForget: true,
          forgotten: false,
        },
      );
    }),
  );
});
