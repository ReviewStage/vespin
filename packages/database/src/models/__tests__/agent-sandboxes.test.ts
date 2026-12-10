import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { it } from "@effect/vitest";
import { SANDBOX_PROVIDER, SANDBOX_RECORD_KIND } from "@repo/wire";
import { Effect } from "effect";
import { getTestDB, openAccount, openAgentOnOwnTask, openWorkspace } from "../../testing/index.js";
import { recordAgentSandboxOpen, releasableAgentSandboxes } from "../agent-sandboxes.js";
import { adoptedSessionSandbox } from "../agent-session-sandboxes.js";
import { recordSandboxInNamespace } from "../sandbox-namespace-records.js";

const USED_AT = new Date("2026-12-09T08:00:00Z");

const DUE_BY = new Date("2026-12-09T09:00:00Z");

const PREVIEW = "pv1a2b3c-";

const sandboxUsedIn = (provider: string, namespace: string, sessionRecorded = true) =>
  Effect.gen(function* () {
    const userId = yield* openAccount;
    const agentId = yield* openAgentOnOwnTask(userId, yield* openWorkspace(userId));
    const sandboxName = `${namespace}sandbox-${randomUUID()}`;

    if (sessionRecorded) {
      yield* adoptedSessionSandbox(
        { sessionId: `wrun_${randomUUID()}`, agentId, recordedAt: USED_AT },
        { provider, namespace, instanceId: sandboxName },
      );
    }

    yield* recordAgentSandboxOpen(agentId, { sandboxName, at: USED_AT, writtenBefore: USED_AT });

    return sandboxName;
  });

it.layer(getTestDB())("an unused sandbox's release sweep", (it) => {
  it.effect("reads only the sandboxes of its own namespace on its own providers", () =>
    Effect.gen(function* () {
      const preview = yield* sandboxUsedIn(SANDBOX_PROVIDER.VERCEL, PREVIEW);
      const production = yield* sandboxUsedIn(SANDBOX_PROVIDER.VERCEL, "");
      const productionBeforeSessions = yield* sandboxUsedIn(SANDBOX_PROVIDER.VERCEL, "", false);
      yield* sandboxUsedIn(SANDBOX_PROVIDER.SAIL, PREVIEW);
      yield* sandboxUsedIn(SANDBOX_PROVIDER.SAIL, "");
      const replaced = yield* sandboxUsedIn(SANDBOX_PROVIDER.VERCEL, "", false);

      yield* recordSandboxInNamespace(
        {
          provider: SANDBOX_PROVIDER.VERCEL,
          namespace: PREVIEW,
          kind: SANDBOX_RECORD_KIND.SANDBOX,
          id: replaced,
        },
        USED_AT,
        undefined,
      );

      const dueIn = (namespace: string) =>
        Effect.map(
          releasableAgentSandboxes(
            { namespace, providers: [SANDBOX_PROVIDER.VERCEL] },
            { usedBy: DUE_BY, archivedBy: DUE_BY },
            10,
          ),
          (rows) => rows.map((row) => row.sandboxName).sort(),
        );

      assert.deepEqual(
        { preview: yield* dueIn(PREVIEW), production: yield* dueIn("") },
        {
          preview: [preview, replaced].sort(),
          production: [production, productionBeforeSessions, replaced].sort(),
        },
      );
    }),
  );
});
