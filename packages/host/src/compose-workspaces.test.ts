import assert from "node:assert/strict";
import { it } from "@effect/vitest";
import { WORKSPACE_CALL_FAILURE } from "@repo/features";
import { LIVE_POLL_URL, LIVE_READ, type SealedLiveQueryWire } from "@repo/features/live-wire";
import { TASKS_READ } from "@repo/features/tasks-view";
import type { WorkspaceMembersLiveAnswer } from "@repo/features/workspace-live";
import { WORKSPACE_ROLE, type WorkspaceMember } from "@repo/features/workspace-wire";
import { EXPERIMENT } from "@repo/settings";
import { entityPool } from "@repo/sync";
import type { WireValue } from "@repo/wire";
import { Deferred, Duration, Effect, Fiber } from "effect";
import { TestClock } from "effect/testing";
import { WORKSPACE_NOT_PERMITTED_REFUSAL } from "./acts.js";
import type { AppWorkspaceMembers } from "./app-state.js";
import type { LiveFailure } from "./live-follow.js";
import { ACME, fakeService, INVITES, PERSONAL, subject, task } from "./testing/tasks-subject.js";
import { workspaceMembersReads } from "./workspace-members-read.js";

/** The account signed in, a member of the workspace whose people a test holds. */
const DANA: WorkspaceMember = {
  userId: "user-dana",
  name: "Dana Scully",
  email: "dana@app.test",
  role: WORKSPACE_ROLE.OWNER,
};

const GRACE: WorkspaceMember = {
  userId: "user-grace",
  name: "Grace Hopper",
  email: "grace@app.test",
  role: WORKSPACE_ROLE.MEMBER,
};

const ALAN: WorkspaceMember = {
  userId: "user-alan",
  name: "Alan Turing",
  email: "alan@app.test",
  role: WORKSPACE_ROLE.MEMBER,
};

/** One the workspace's work names but who left. */
const LEE = { userId: "user-lee", name: "Lee Park" };

/** A member's row as the people's live read carries it: their membership, the plugin's role text, and no picture. */
function memberRow(member: WorkspaceMember, role: string = member.role) {
  return {
    id: `membership-${member.userId}`,
    userId: member.userId,
    name: member.name,
    email: member.email,
    role,
    image: null,
  };
}

/** Lets every fiber settle, the test clock moved past the poll floor, and settle again. */
const nextPoll = (turns: Effect.Effect<void>) =>
  Effect.andThen(turns, Effect.andThen(TestClock.adjust(Duration.millis(500)), turns));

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

it.effect(
  "with Instant surfaces a workspace's people are read past a sync id, a member's move drawn alone and one who left let go, asked whole again in time and as before once it goes off, let go once it is no longer reached, and kept rows of another shape are read again whole",
  () =>
    Effect.gen(function* () {
      const asked: (string | undefined)[] = [];
      const told: AppWorkspaceMembers[] = [];

      const part = (
        rows: readonly unknown[],
        sync: SealedLiveQueryWire["sync"],
        gone?: readonly string[],
      ): SealedLiveQueryWire => ({
        capability: LIVE_POLL_URL,
        queryFingerprint: LIVE_POLL_URL,
        expiresAt: 0,
        rows,
        ...(sync === undefined ? undefined : { sync }),
        ...(gone === undefined ? undefined : { gone }),
      });

      const admin = { ...GRACE, role: WORKSPACE_ROLE.ADMIN };
      let instant = true;
      let reached = true;

      // Note that Lee's last work is taken away after the first answer, which no delta carries, so only a whole answer lets them go.
      let whole = {
        members: [DANA, GRACE, ALAN].map((each) => memberRow(each)),
        former: [{ ...LEE, image: null }],
      };

      // Note that the store hands back a list kept as a workspace's people were kept whole, under its sync id, which must be neither drawn nor read past.
      const pool = yield* entityPool({
        mintKey: () => "key",
        replayRefused: Effect.void,
        store: {
          rows: {
            answered: () => Effect.void,
            loaded: () =>
              Effect.succeed({ rows: [{ members: [], former: [] }], cursor: { at: "5" } }),
          },
        },
      });

      const reads = yield* workspaceMembersReads({
        gate: () => true,
        pool,
        instant: () => instant,
        tell: (held) => told.push(held),
        seal: () => (_poll, _after, sync) =>
          Effect.suspend((): Effect.Effect<WorkspaceMembersLiveAnswer | LiveFailure> => {
            asked.push(sync);

            if (!reached)
              return Effect.succeed({ failure: WORKSPACE_CALL_FAILURE.NOT_FOUND, gone: true });

            // Note that a reader naming no sync id is answered whole as a snapshot, with nothing of where a delta stands.
            if (sync === "" || sync === undefined) {
              const next = sync === "" ? { next: "1" } : undefined;

              return Effect.succeed({
                url: LIVE_POLL_URL,
                queries: { members: part(whole.members, next), former: part(whole.former, next) },
              });
            }

            if (sync === "1") {
              const moved = { past: "1", next: "2" };
              whole = { members: [memberRow(DANA), memberRow(admin)], former: [] };

              return Effect.succeed({
                url: LIVE_POLL_URL,
                queries: {
                  members: part([memberRow(admin)], moved, [memberRow(ALAN).id]),
                  former: part([], moved),
                },
              });
            }

            const quiet = { past: "2", next: "2" };

            // A hold nothing moved ends with nothing.
            return Effect.delay(
              Effect.succeed({
                url: LIVE_POLL_URL,
                queries: { members: part([], quiet), former: part([], quiet) },
              }),
              Duration.seconds(25),
            );
          }),
      });

      const turns = Effect.repeat(Effect.yieldNow, { times: 200 });
      yield* reads.held.open;
      yield* reads.held.hold(ACME.id);
      yield* nextPoll(turns);

      assert.deepEqual(asked, ["", "1", "2"]);
      assert.deepEqual(
        told.map((held) => held[ACME.id]),
        [
          { rows: { members: [DANA, ALAN, GRACE], former: [LEE] } },
          { rows: { members: [DANA, admin], former: [LEE] } },
        ],
      );

      for (let hold = 0; hold < 13; hold++) {
        yield* TestClock.adjust(Duration.seconds(25));
        yield* nextPoll(turns);
      }

      assert.deepEqual(asked.slice(3).includes(""), true, "the people are asked whole again");
      assert.deepEqual(told.at(-1)?.[ACME.id], { rows: { members: [DANA, admin] } });

      // Once Instant surfaces goes off, the follow names no sync id, as before it.
      instant = false;
      yield* TestClock.adjust(Duration.seconds(25));
      yield* nextPoll(turns);
      assert.equal(asked.at(-1), undefined);

      // A workspace the account no longer reaches lets the people it read past a sync id go, rather than standing as they were, though the experiment reads off once the workspace leaves the account's list.
      reached = false;
      yield* TestClock.adjust(Duration.seconds(25));
      yield* nextPoll(turns);
      assert.deepEqual(told.at(-1)?.[ACME.id], { rows: { members: [] } });
    }),
);
