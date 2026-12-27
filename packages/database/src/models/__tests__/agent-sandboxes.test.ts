import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { expect, it } from "@effect/vitest";
import { DEVICE_CAPABILITY, DEVICE_VMS_UNAVAILABLE } from "@repo/features/device-agent-wire";
import { SANDBOX_PROVIDER, SANDBOX_RECORD_KIND } from "@repo/wire";
import { eq } from "drizzle-orm";
import { Effect, Option } from "effect";
import { Database } from "../../core/query.js";
import { agentTable } from "../../schemas/agent.js";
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

const USED = new Date("2026-12-08T18:00:00Z");

const DUE_AT = new Date("2026-12-08T19:00:00Z");

const DUE = { usedBy: DUE_AT, savedUsedBy: DUE_AT, archivedBy: DUE_AT } as const;

const SEEN_SINCE = new Date(0);

const LIMIT = 1_000;

const PREVIEW = "pv1a2b3c-";

const OWN_RUN = randomUUID();

const PRODUCTION_SCOPE = { namespace: "", providers: [SANDBOX_PROVIDER.VERCEL] } as const;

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
  releasableAgentSandboxes(PRODUCTION_SCOPE, DUE, LIMIT, SEEN_SINCE),
  (rows) => rows.map((row) => row.sandboxName),
);

const sandboxUsedIn = (provider: string, namespace: string, sessionRecorded = true) =>
  Effect.gen(function* () {
    const userId = yield* openAccount;
    const agentId = yield* openAgentOnOwnTask(userId, yield* openWorkspace(userId));
    const sandboxName = `${namespace}sandbox-${OWN_RUN}-${randomUUID()}`;

    if (sessionRecorded) {
      yield* adoptedSessionSandbox(
        { sessionId: `wrun_${randomUUID()}`, agentId, recordedAt: USED },
        { provider, namespace, instanceId: sandboxName },
      );
    }

    yield* recordAgentSandboxOpen(agentId, { sandboxName, at: USED, writtenBefore: USED });

    return sandboxName;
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

  it.effect("reads a host VM only while its Mac can run VMs, live or releasing", () =>
    Effect.gen(function* () {
      const { owner } = yield* openAccounts;
      const host = yield* openHost(owner);
      const live = yield* openedOn(host);
      const marked = yield* openedOn(host);
      yield* releasing(marked);

      const readWhen = (stands: Partial<typeof device.$inferInsert>) =>
        Effect.gen(function* () {
          yield* Database.use((db) =>
            db.update(device).set(stands).where(eq(device.id, host.deviceId)),
          );

          const read = yield* readNames;

          return [live, marked].map((name) => read.includes(name));
        });

      const { RUNS_VMS } = DEVICE_CAPABILITY;
      const { SMOLVM_FAILED } = DEVICE_VMS_UNAVAILABLE;

      assert.deepEqual(yield* readWhen({ vmsUnavailable: SMOLVM_FAILED }), [false, false]);
      assert.deepEqual(yield* readWhen({ vmsUnavailable: null, capabilities: [] }), [false, false]);
      assert.deepEqual(yield* readWhen({ capabilities: [RUNS_VMS] }), [true, true]);
    }),
  );

  it.effect(
    "reads an agent's host VM its Mac missed the archive-time delete of, once the Mac is back",
    () =>
      Effect.gen(function* () {
        const { owner } = yield* openAccounts;
        const host = yield* openHost(owner);
        const agentId = yield* openAgentOnOwnTask(owner, host.organizationId);
        const row = hostSandboxOn(host, { agentId });
        const archivedAt = new Date("2026-12-08T18:30:00Z");
        const usedBy = new Date("2026-12-01T00:00:00Z");
        const bounds = { usedBy, savedUsedBy: usedBy, archivedBy: DUE_AT };
        const seenSince = new Date("2026-12-08T18:55:00Z");
        yield* recordHostSandbox(row);
        yield* recordAgentSandboxOpen(agentId, {
          sandboxName: row.name,
          at: USED,
          writtenBefore: USED,
        });

        const seenAt = (at: Date) =>
          Database.use((db) =>
            db.update(device).set({ lastSeenAt: at }).where(eq(device.id, host.deviceId)),
          );

        const archived = (at: Date) =>
          Database.use((db) =>
            db.update(agentTable).set({ archivedAt: at }).where(eq(agentTable.id, agentId)),
          );

        const read = (within: typeof bounds) =>
          Effect.map(releasableAgentSandboxes(PRODUCTION_SCOPE, within, LIMIT, seenSince), (rows) =>
            rows.map((released) => released.sandboxName),
          );

        yield* archived(archivedAt);
        yield* seenAt(new Date("2026-12-08T18:00:00Z"));

        expect(yield* read(bounds)).not.toContain(row.name);

        yield* seenAt(new Date("2026-12-08T19:00:00Z"));

        expect(
          yield* read({ ...bounds, archivedBy: new Date("2026-12-08T18:29:00Z") }),
        ).not.toContain(row.name);
        expect(yield* read(bounds)).toContain(row.name);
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
        USED,
        undefined,
      );

      const dueIn = (namespace: string) =>
        Effect.map(
          releasableAgentSandboxes(
            { namespace, providers: [SANDBOX_PROVIDER.VERCEL] },
            DUE,
            LIMIT,
            SEEN_SINCE,
          ),
          (rows) =>
            rows
              .map((row) => row.sandboxName)
              .filter((name) => name.includes(OWN_RUN))
              .sort(),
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
