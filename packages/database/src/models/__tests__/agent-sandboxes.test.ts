import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { it } from "@effect/vitest";
import { SANDBOX_PROVIDER, SANDBOX_RECORD_KIND } from "@repo/wire";
import { eq } from "drizzle-orm";
import { Effect, Option } from "effect";
import { Database } from "../../core/query.js";
import { AGENT_SANDBOX_STATE } from "../../schemas/agent-sandbox.js";
import { device } from "../../schemas/device.js";
import { HOST_SANDBOX_STATE, hostSandboxTable } from "../../schemas/host-sandbox.js";
import {
  getTestDB,
  hostSandboxOn,
  openAccount,
  openAccounts,
  openAgentOnOwnTask,
  openHost,
  openWorkspace,
} from "../../testing/index.js";
import {
  agentSandboxRelease,
  markAgentSandboxReleasing,
  recordAgentSandboxOpen,
  recordAgentSandboxReleasesAttempted,
  releasableAgentSandboxes,
  settleDeletedHostSandboxReleases,
} from "../agent-sandboxes.js";
import { adoptedSessionSandbox } from "../agent-session-sandboxes.js";
import { recordHostSandbox } from "../host-sandboxes.js";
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

const USED = new Date("2026-12-08T18:00:00Z");

const DUE_AT = new Date("2026-12-08T19:00:00Z");

const DUE = { usedBy: DUE_AT, archivedBy: DUE_AT } as const;

const SEEN_SINCE = new Date(0);

const LIMIT = 1_000;

const openedOn = (
  host: { userId: string; deviceId: string; organizationId: string },
  at: Date = USED,
) =>
  Effect.gen(function* () {
    const agentId = yield* openAgentOnOwnTask(host.userId, host.organizationId);
    const row = hostSandboxOn(host, { agentId });

    yield* recordHostSandbox(row);
    yield* recordAgentSandboxOpen(agentId, {
      sandboxName: row.name,
      at,
      writtenBefore: at,
    });

    return row.name;
  });

const releasing = (sandboxName: string) =>
  Effect.map(markAgentSandboxReleasing(sandboxName, DUE), (marked) => assert.ok(marked));

const readNames = Effect.map(
  releasableAgentSandboxes(
    { namespace: "", providers: [SANDBOX_PROVIDER.VERCEL] },
    DUE,
    LIMIT,
    SEEN_SINCE,
  ),
  (rows) => rows.map((row) => row.sandboxName),
);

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
            new Date(0),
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

it.layer(getTestDB())("an agent's sandbox release", (it) => {
  it.effect("reads no host VM whose Mac was removed, live or releasing, and one on a Mac", () =>
    Effect.gen(function* () {
      const { owner } = yield* openAccounts;
      const removedHost = yield* openHost(owner);
      const standingHost = yield* openHost(owner);
      const liveOnRemoved = yield* openedOn(removedHost);
      const releasingOnRemoved = yield* openedOn(removedHost);
      const onStanding = yield* openedOn(standingHost);
      yield* releasing(releasingOnRemoved);

      yield* Database.use((db) =>
        db.update(device).set({ removedAt: DUE_AT }).where(eq(device.id, removedHost.deviceId)),
      );

      const read = yield* readNames;

      assert.equal(read.includes(liveOnRemoved), false);
      assert.equal(read.includes(releasingOnRemoved), false);
      assert.equal(read.includes(onStanding), true);
    }),
  );

  it.effect("settles a host VM wanted deleted as released without asking its Mac", () =>
    Effect.gen(function* () {
      const { owner } = yield* openAccounts;
      const host = yield* openHost(owner);
      const live = yield* openedOn(host);
      const stuck = yield* openedOn(host);
      const standing = yield* openedOn(host);
      yield* releasing(stuck);

      yield* Database.use((db) =>
        db.update(device).set({ removedAt: DUE_AT }).where(eq(device.id, host.deviceId)),
      );

      for (const name of [live, stuck]) {
        yield* Database.use((db) =>
          db
            .update(hostSandboxTable)
            .set({ desiredState: HOST_SANDBOX_STATE.DELETED })
            .where(eq(hostSandboxTable.name, name)),
        );
      }

      yield* settleDeletedHostSandboxReleases(DUE, LIMIT);

      const stateOf = (name: string) =>
        Effect.map(
          agentSandboxRelease(name),
          Option.map((row) => row.state),
        );

      assert.deepEqual(yield* stateOf(live), Option.some(AGENT_SANDBOX_STATE.RELEASED));
      assert.deepEqual(yield* stateOf(stuck), Option.some(AGENT_SANDBOX_STATE.RELEASED));
      assert.deepEqual(yield* stateOf(standing), Option.some(AGENT_SANDBOX_STATE.LIVE));
    }),
  );

  it.effect("retries the releases attempted longest ago first", () =>
    Effect.gen(function* () {
      const { owner } = yield* openAccounts;
      const host = yield* openHost(owner);
      const triedLast = yield* openedOn(host, new Date(USED.getTime() - 3_600_000));
      const triedFirst = yield* openedOn(host);
      yield* releasing(triedLast);
      yield* releasing(triedFirst);

      yield* recordAgentSandboxReleasesAttempted([triedFirst], DUE_AT);
      yield* recordAgentSandboxReleasesAttempted([triedLast], new Date(DUE_AT.getTime() + 60_000));

      const read = yield* readNames;

      assert.ok(read.indexOf(triedFirst) >= 0);
      assert.ok(read.indexOf(triedFirst) < read.indexOf(triedLast));
    }),
  );
});
