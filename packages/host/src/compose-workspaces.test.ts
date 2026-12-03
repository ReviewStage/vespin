import assert from "node:assert/strict";
import { it } from "@effect/vitest";
import { LIVE_READ } from "@repo/features/live-wire";
import { TASKS_READ } from "@repo/features/tasks-view";
import { WORKSPACE_ROLE } from "@repo/features/workspace-wire";
import { EXPERIMENT } from "@repo/settings";
import type { WireValue } from "@repo/wire";
import { Deferred, Effect, Fiber } from "effect";
import { WORKSPACE_NOT_PERMITTED_REFUSAL } from "./acts.js";
import { ACME, fakeService, INVITES, PERSONAL, subject, task } from "./testing/tasks-subject.js";

it.effect(
  "the first refresh follows the account's workspaces with their GitHub organizations, and a sign-out clears them",
  () =>
    Effect.gen(function* () {
      const service = fakeService([task(INVITES, "Teammate invitations", "# Draft", 10)]);
      service.memberships = [PERSONAL, ACME];
      const { call, last, settled, reset } = yield* subject(service);

      yield* call("TASKS_REFRESH", undefined);
      yield* settled;
      assert.deepEqual(last()?.workspaces, [PERSONAL, ACME]);
      assert.equal(last()?.workspacesStatus, TASKS_READ.READY);

      assert.equal(service.live.workspaces.held(), 1, "their poll is held while nothing moves");
      yield* reset;
      assert.deepEqual(last()?.workspaces, []);
      assert.equal(service.live.workspaces.held(), 0, "a sign-out lets their poll go");
    }),
);

it.effect(
  "under Instant surfaces an install script saved draws over its workspace's setup at once, and one the service refuses is taken back",
  () =>
    Effect.gen(function* () {
      const service = fakeService([]);

      const instant = {
        experiment: EXPERIMENT.INSTANT_SURFACES,
        on: true,
        changedBy: { id: "user-dana", name: "Dana" },
        changedAt: 1,
      };

      service.memberships = [
        PERSONAL,
        { ...ACME, role: WORKSPACE_ROLE.OWNER, experiments: [instant] },
      ];

      const before = {
        install: { script: "echo before", updatedAt: 1 },
        setups: [],
        archives: [],
        runActions: [],
      };

      service.sandboxSetup = before;
      const { call, workspaces, act, pushed, settled } = yield* subject(service);

      // The setup's slice as it was last told the windows.
      const shown = (): WireValue | undefined =>
        pushed.filter(([read]) => read === LIVE_READ.WORKSPACE_SANDBOX_SETUP).at(-1)?.[1];

      yield* call("TASKS_REFRESH", undefined);
      yield* settled;
      yield* workspaces.acts.WORKSPACE_SANDBOX_SETUP_FOLLOW.hold({ workspaceId: ACME.id });
      yield* settled;
      assert.deepEqual(shown(), { [ACME.id]: { rows: before } });

      const answered = yield* Deferred.make<void>();
      service.installScriptAnswered = Deferred.await(answered);
      service.notPermitted = true;

      const saving = yield* Effect.forkChild(
        act("WORKSPACE_INSTALL_SCRIPT_PUT", { workspaceId: ACME.id, script: "echo after" }),
      );

      yield* settled;
      assert.deepEqual(shown(), {
        [ACME.id]: { rows: { ...before, install: { script: "echo after", updatedAt: 0 } } },
      });
      yield* Deferred.succeed(answered, undefined);

      assert.deepEqual(yield* Fiber.join(saving), {
        refused: WORKSPACE_NOT_PERMITTED_REFUSAL,
      });
      assert.deepEqual(shown(), { [ACME.id]: { rows: before } });
    }),
);
