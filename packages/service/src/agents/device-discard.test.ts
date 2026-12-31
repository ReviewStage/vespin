import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { it } from "@effect/vitest";
import { Database } from "@repo/database/core/query";
import { memberDb } from "@repo/database/core/scoped-db";
import {
  archiveAgentCommitted,
  readAgent,
  recordAgentNativeSession,
} from "@repo/database/models/agent-store";
import {
  appendSessionEntries,
  holdsSession,
  sessionBroken,
} from "@repo/database/models/claude-session-entries";
import { registerDevice } from "@repo/database/models/device-store";
import {
  hostSandboxNamed,
  markHostSandboxWanted,
  recordHostSandbox,
} from "@repo/database/models/host-sandboxes";
import { agentTable } from "@repo/database/schemas/agent";
import { organization } from "@repo/database/schemas/auth";
import { HOST_SANDBOX_STATE } from "@repo/database/schemas/host-sandbox";
import { task } from "@repo/database/schemas/task";
import {
  DEVICE_LAYOUT,
  getTestDB,
  hostSandboxOn,
  openAccount,
  openAgentOnOwnTask,
  openHost,
} from "@repo/database/testing";
import { AGENT_ARCHIVER, AGENT_MACHINE } from "@repo/features/agent-wire";
import { DEVICE_CAPABILITY } from "@repo/features/device-agent-wire";
import { TASK_STATUS } from "@repo/features/task-wire";
import {
  SANDBOX_CALL,
  type SandboxError,
  SandboxRegistry,
  type SandboxService,
  SandboxUnavailable,
} from "@repo/sandbox";
import { memorySandbox, sandboxRegistryOver } from "@repo/sandbox/testing";
import { SANDBOX_PROVIDER } from "@repo/wire";
import { fakeHttpClientLayer } from "@repo/wire/testing";
import { eq } from "drizzle-orm";
import { Deferred, Effect, Fiber, Option } from "effect";
import { TestClock } from "effect/testing";
import { beforeAccountDeletion } from "../accounts/account-deletion.js";
import { beforeWorkspaceDeletion } from "../accounts/workspace-deletion.js";
import { keptAfterResponse } from "../http/after-response.js";
import { accountDeletionTestServices } from "../testing/account-deletion-services.js";
import { hostSandboxOver } from "../testing/host-sandbox-fake.js";
import { archivedWithDoneTask } from "./agent-change.js";
import { deletedStoppedAgent } from "./agent-lifecycle.js";
import { agentSandboxTags } from "./agent-sandbox-open.js";
import { CODER } from "./coder-host/bounds.js";
import { holdingRunner } from "./coder-host/runner-lease.js";
import {
  accountHostVmsDeleted,
  discardedOrLogged,
  hostVmsDeletedOrLogged,
} from "./device-discard.js";

const hostVmAgent = (host: { userId: string; deviceId: string; organizationId: string }, vms = 1) =>
  Effect.gen(function* () {
    const agentId = yield* openAgentOnOwnTask(host.userId, host.organizationId);

    const [row] = yield* Database.use((db) =>
      db
        .update(agentTable)
        .set({
          machine: AGENT_MACHINE.DEVICE,
          deviceId: host.deviceId,
          sandboxProvider: SANDBOX_PROVIDER.HOST,
        })
        .where(eq(agentTable.id, agentId))
        .returning({ taskId: agentTable.taskId }),
    );

    if (row?.taskId == null) return yield* Effect.die("the agent just written has no task");
    const names: string[] = [];

    for (let made = 0; made < vms; made++) {
      const vm = hostSandboxOn(host, agentSandboxTags(randomUUID(), { ...host, id: agentId }));
      yield* recordHostSandbox(vm);
      names.push(vm.name);
    }

    return {
      id: agentId,
      userId: host.userId,
      taskId: row.taskId,
      vms: names,
    };
  });

const deletesFailing = (
  service: SandboxService,
  failed: (name: string) => Effect.Effect<never, SandboxError> | undefined,
): SandboxService => ({ ...service, delete: (name) => failed(name) ?? service.delete(name) });

const hostAndCloud = (onHost: SandboxService) =>
  Effect.sync(() => {
    const cloud = memorySandbox();
    const sandbox = sandboxRegistryOver(cloud.service, hostSandboxOver(onHost));

    return { cloud, sandbox };
  });

const standingOn = (onHost: ReturnType<typeof memorySandbox>, vms: readonly string[]) => {
  for (const vm of vms) onHost.stand({ name: vm });
};

it.layer(getTestDB())("an archived agent's host VMs", (it) => {
  it.effect("are deleted once it is archived, and left while it stands", () =>
    Effect.gen(function* () {
      const onHost = memorySandbox();
      const { cloud, sandbox } = yield* hostAndCloud(onHost.service);
      const userId = yield* openAccount;
      const archived = yield* hostVmAgent(yield* openHost(userId));
      const standing = yield* hostVmAgent(yield* openHost(userId));

      standingOn(onHost, [...archived.vms, ...standing.vms]);
      yield* archiveAgentCommitted(yield* memberDb(userId), archived.id, true);

      yield* Effect.forEach([archived, standing], hostVmsDeletedOrLogged).pipe(
        Effect.provideService(SandboxRegistry, sandbox),
      );

      assert.deepEqual(onHost.state.deleted, archived.vms);
      assert.deepEqual(cloud.state.deleted, []);
    }),
  );

  it.effect("are each asked to go, though the first one's delete fails", () =>
    Effect.gen(function* () {
      let refused: string | undefined;

      const onHost = memorySandbox();

      const { sandbox } = yield* hostAndCloud(
        deletesFailing(onHost.service, (name) => {
          if (refused !== undefined) return undefined;
          refused = name;

          return Effect.fail(new SandboxUnavailable({ call: SANDBOX_CALL.DELETE }));
        }),
      );

      const userId = yield* openAccount;
      const archived = yield* hostVmAgent(yield* openHost(userId), 2);

      standingOn(onHost, archived.vms);
      yield* archiveAgentCommitted(yield* memberDb(userId), archived.id, true);
      yield* hostVmsDeletedOrLogged(archived).pipe(Effect.provideService(SandboxRegistry, sandbox));

      assert.deepEqual(
        onHost.state.deleted,
        archived.vms.filter((vm) => vm !== refused),
      );
    }),
  );

  it.effect(
    "are deleted after the answer when a done task archives it, never while the settling request waits on the Mac",
    () =>
      Effect.gen(function* () {
        const onHost = memorySandbox();
        const { sandbox } = yield* hostAndCloud(onHost.service);
        const userId = yield* openAccount;
        const ofTask = yield* hostVmAgent(yield* openHost(userId));

        standingOn(onHost, ofTask.vms);

        yield* Database.use((db) =>
          db
            .update(task)
            .set({ status: TASK_STATUS.DONE, doneBy: { by: AGENT_ARCHIVER.MEMBER, userId } })
            .where(eq(task.id, ofTask.taskId)),
        );

        const after = keptAfterResponse();

        yield* archivedWithDoneTask(userId, ofTask.taskId, ofTask.id).pipe(
          Effect.provideService(SandboxRegistry, sandbox),
          Effect.provide(after.layer),
        );

        assert.deepEqual(onHost.state.deleted, []);

        yield* after.run;

        assert.deepEqual(onHost.state.deleted, ofTask.vms);
      }),
  );

  it.effect("are deleted with their account before its rows go, and another account's stay", () =>
    Effect.gen(function* () {
      const onHost = memorySandbox();
      const { cloud, sandbox } = yield* hostAndCloud(onHost.service);
      const leaving = yield* openAccount;
      const staying = yield* openAccount;
      const left = yield* hostVmAgent(yield* openHost(leaving), 2);
      const kept = yield* hostVmAgent(yield* openHost(staying));

      standingOn(onHost, [...left.vms, ...kept.vms]);

      yield* beforeAccountDeletion(leaving).pipe(
        Effect.provideService(SandboxRegistry, sandbox),
        Effect.provide(accountDeletionTestServices),
      );

      assert.deepEqual([...onHost.state.deleted].sort(), [...left.vms].sort());
      assert.deepEqual(cloud.state.deleted, []);
    }),
  );

  it.effect(
    "are deleted with their workspace before its rows go, and another workspace's stay",
    () =>
      Effect.gen(function* () {
        const onHost = memorySandbox();
        const { cloud, sandbox } = yield* hostAndCloud(onHost.service);
        const owner = yield* openAccount;
        const host = yield* openHost(owner);
        const left = yield* hostVmAgent(host, 2);
        const kept = yield* hostVmAgent(yield* openHost(owner));

        standingOn(onHost, [...left.vms, ...kept.vms]);

        yield* beforeWorkspaceDeletion(host.organizationId).pipe(
          Effect.provideService(SandboxRegistry, sandbox),
        );
        yield* Database.use((db) =>
          db.delete(organization).where(eq(organization.id, host.organizationId)),
        );

        const rows = yield* Effect.forEach([...left.vms, ...kept.vms], hostSandboxNamed);

        assert.deepEqual([...onHost.state.deleted].sort(), [...left.vms].sort());
        assert.deepEqual(cloud.state.deleted, []);
        assert.deepEqual(rows.map(Option.isSome), [false, false, true]);
      }),
  );

  it.effect(
    "are read under each agent's lease, so one an archive tombstoned meanwhile never reaches the cloud",
    () =>
      Effect.gen(function* () {
        const read = yield* Deferred.make<void>();
        const leaving = yield* openAccount;
        const host = yield* openHost(leaving);
        const loose = hostSandboxOn(host, {});
        yield* recordHostSandbox(loose);

        const onHost = memorySandbox();

        const { cloud, sandbox } = yield* hostAndCloud(
          deletesFailing(onHost.service, (name) =>
            name === loose.name
              ? Effect.andThen(
                  Deferred.succeed(read, undefined),
                  Effect.fail(new SandboxUnavailable({ call: SANDBOX_CALL.DELETE })),
                )
              : undefined,
          ),
        );

        const archived = yield* hostVmAgent(host);
        standingOn(onHost, archived.vms);
        standingOn(cloud, archived.vms);

        const sweep = yield* holdingRunner(
          archived.id,
          Effect.gen(function* () {
            const forked = yield* Effect.forkChild(
              accountHostVmsDeleted(leaving).pipe(Effect.provideService(SandboxRegistry, sandbox)),
            );

            yield* Deferred.await(read);
            yield* Effect.forEach(archived.vms, (vm) =>
              markHostSandboxWanted(vm, HOST_SANDBOX_STATE.DELETED),
            );

            return forked;
          }),
        );

        yield* TestClock.adjust(CODER.RUNNER_LEASE.POLL);
        yield* Fiber.join(sweep);

        assert.deepEqual(cloud.state.deleted, []);
      }),
  );

  it.effect("are deleted when it is deleted, though it was never archived", () =>
    Effect.gen(function* () {
      const onHost = memorySandbox();
      const { cloud, sandbox } = yield* hostAndCloud(onHost.service);
      const userId = yield* openAccount;
      const deleted = yield* hostVmAgent(yield* openHost(userId));
      const standing = yield* hostVmAgent(yield* openHost(userId));

      standingOn(onHost, [...deleted.vms, ...standing.vms]);

      yield* deletedStoppedAgent(yield* memberDb(userId), deleted.id).pipe(
        Effect.provideService(SandboxRegistry, sandbox),
        Effect.provide(fakeHttpClientLayer(() => assert.fail("a delete reaches no network"))),
      );

      assert.deepEqual(onHost.state.deleted, deleted.vms);
      assert.deepEqual(cloud.state.deleted, []);
    }),
  );

  it.effect(
    "discarding an archived device agent marks a disk-only session broken and leaves a stored transcript unbroken",
    () =>
      Effect.gen(function* () {
        const userId = yield* openAccount;
        const host = yield* openHost(userId);
        yield* registerDevice(userId, {
          id: host.deviceId,
          name: "Studio",
          ...DEVICE_LAYOUT,
          capabilities: [DEVICE_CAPABILITY.DISCARD],
        });

        const diskOnlyId = yield* openAgentOnOwnTask(userId, host.organizationId);
        const storedId = yield* openAgentOnOwnTask(userId, host.organizationId);

        for (const agentId of [diskOnlyId, storedId]) {
          yield* Database.use((db) =>
            db
              .update(agentTable)
              .set({ machine: AGENT_MACHINE.DEVICE, deviceId: host.deviceId })
              .where(eq(agentTable.id, agentId)),
          );
        }

        const diskOnly = Option.getOrThrow(yield* readAgent(userId, diskOnlyId));
        const stored = Option.getOrThrow(yield* readAgent(userId, storedId));

        yield* recordAgentNativeSession(userId, diskOnly.id, "disk-only-session");
        yield* recordAgentNativeSession(userId, stored.id, "stored-session");
        yield* appendSessionEntries(
          userId,
          stored.conversationId,
          { projectKey: "-workspace-repository", sessionId: "stored-session" },
          [
            {
              entry: { type: "user", uuid: "u-1", parentUuid: null },
              blobKeys: [],
              blobBytes: 0,
            },
          ],
        );

        yield* archiveAgentCommitted(yield* memberDb(userId), diskOnly.id, true);
        yield* archiveAgentCommitted(yield* memberDb(userId), stored.id, true);
        assert.equal(yield* discardedOrLogged(diskOnly), true);
        assert.equal(yield* discardedOrLogged(stored), true);

        const db = yield* memberDb(userId);
        assert.equal(yield* sessionBroken(db, diskOnly.conversationId, "disk-only-session"), true);
        assert.equal(yield* sessionBroken(db, stored.conversationId, "stored-session"), false);
        assert.equal(yield* holdsSession(userId, stored.conversationId, "stored-session"), true);
      }),
  );
});
