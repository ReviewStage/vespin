import assert from "node:assert/strict";
import { it } from "@effect/vitest";
import { Database, type DatabaseServices } from "@repo/database/core/query";
import { archiveAgent } from "@repo/database/models/agent-store";
import { markHostSandboxWanted, recordHostSandbox } from "@repo/database/models/host-sandboxes";
import { agentTable } from "@repo/database/schemas/agent";
import { HOST_SANDBOX_STATE } from "@repo/database/schemas/host-sandbox";
import { task } from "@repo/database/schemas/task";
import {
  getTestDB,
  hostSandboxOn,
  openAccount,
  openAgentOnOwnTask,
  openHost,
} from "@repo/database/testing";
import { AGENT_ARCHIVER, AGENT_MACHINE } from "@repo/features/agent-wire";
import { TASK_STATUS } from "@repo/features/task-wire";
import {
  SANDBOX_CALL,
  Sandbox,
  type SandboxError,
  type SandboxService,
  SandboxUnavailable,
} from "@repo/sandbox";
import { memorySandbox } from "@repo/sandbox/testing";
import { SANDBOX_PROVIDER } from "@repo/wire";
import { fakeHttpClientLayer } from "@repo/wire/testing";
import { eq } from "drizzle-orm";
import { Deferred, Effect, Fiber } from "effect";
import { TestClock } from "effect/testing";
import { beforeAccountDeletion } from "../accounts/account-deletion.js";
import { keptAfterResponse } from "../http/after-response.js";
import { accountDeletionTestServices } from "../testing/account-deletion-services.js";
import { hostSandboxOver } from "../testing/host-sandbox-fake.js";
import { archivedWithDoneTask } from "./agent-change.js";
import { deletedStoppedAgent } from "./agent-lifecycle.js";
import { CODER } from "./coder-host/bounds.js";
import { holdingRunner } from "./coder-host/runner-lease.js";
import { accountHostVmsDeleted, hostVmsDeletedOrLogged } from "./device-discard.js";
import { providedSandbox } from "./machine/sandbox-providers.js";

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
      const vm = hostSandboxOn(host, { agentId });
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
  Effect.gen(function* () {
    const cloud = memorySandbox();

    const sandbox = providedSandbox(
      {
        [SANDBOX_PROVIDER.VERCEL]: cloud.service,
        [SANDBOX_PROVIDER.HOST]: hostSandboxOver(onHost),
      },
      yield* Effect.context<DatabaseServices>(),
    );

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
      yield* archiveAgent(userId, archived.id, true);

      yield* Effect.forEach([archived, standing], hostVmsDeletedOrLogged).pipe(
        Effect.provideService(Sandbox, sandbox),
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
      yield* archiveAgent(userId, archived.id, true);
      yield* hostVmsDeletedOrLogged(archived).pipe(Effect.provideService(Sandbox, sandbox));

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
          Effect.provideService(Sandbox, sandbox),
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
        Effect.provideService(Sandbox, sandbox),
        Effect.provide(accountDeletionTestServices),
      );

      assert.deepEqual([...onHost.state.deleted].sort(), [...left.vms].sort());
      assert.deepEqual(cloud.state.deleted, []);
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
              accountHostVmsDeleted(leaving).pipe(Effect.provideService(Sandbox, sandbox)),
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

      yield* deletedStoppedAgent(userId, deleted.id).pipe(
        Effect.provideService(Sandbox, sandbox),
        Effect.provide(fakeHttpClientLayer(() => assert.fail("a delete reaches no network"))),
      );

      assert.deepEqual(onHost.state.deleted, deleted.vms);
      assert.deepEqual(cloud.state.deleted, []);
    }),
  );
});
