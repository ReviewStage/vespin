import assert from "node:assert/strict";
import { it } from "@effect/vitest";
import { WORKSPACE_CALL_FAILURE } from "@repo/features";
import type { BillingDailyUsageAnswer, BillingStatusAnswer } from "@repo/features/billing-wire";
import { DEVICE_PLATFORM } from "@repo/features/device-agent-wire";
import {
  LIVE_POLL_URL,
  LIVE_READ,
  type LiveRead,
  type SealedLiveQueryWire,
} from "@repo/features/live-wire";
import { TASKS_READ } from "@repo/features/tasks-view";
import type { WorkspaceMembersLiveAnswer } from "@repo/features/workspace-live";
import { WORKSPACE_ROLE, type WorkspaceMember } from "@repo/features/workspace-wire";
import { EXPERIMENT } from "@repo/settings";
import { entityPool } from "@repo/sync";
import { isRecord, type WireValue } from "@repo/wire";
import { Deferred, Duration, Effect, Fiber } from "effect";
import { TestClock } from "effect/testing";
import { WORKSPACE_NOT_PERMITTED_REFUSAL } from "./acts.js";
import type {
  AppPersonMachines,
  AppPersonPages,
  AppSlackChannels,
  AppWorkspaceBilling,
  AppWorkspaceBillingUsage,
  AppWorkspaceMembers,
  AppWorkspaceVariable,
} from "./app-state.js";
import type { HeldKeptStore } from "./held-kept.js";
import type { LiveFailure } from "./live-follow.js";
import { memoryKept } from "./testing/memory-kept.js";
import {
  ACME,
  BILLING,
  fakeService,
  INVITES,
  PERSONAL,
  subject,
  task,
} from "./testing/tasks-subject.js";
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

/** A workspace call the service did not answer. */
const UNANSWERED_WORKSPACE = { ok: false, failure: WORKSPACE_CALL_FAILURE.UNANSWERED } as const;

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
  "under Instant surfaces a workspace's billing is kept by the account that read it, drawn at once on its next launch, and never for another account",
  () =>
    Effect.gen(function* () {
      const store = memoryKept();
      const service = fakeService([]);
      service.memberships = [PERSONAL, ACME];

      const status: BillingStatusAnswer = {
        live: true,
        setUp: true,
        blocked: false,
        usage: [],
        includedMicroUsd: 20_000_000,
        owedMicroUsd: 1_500_000,
      };

      // One launch of the app signed in as `reader`, holding Acme's billing, where the service answers or does not; what Settings › Billing drew.
      const launch = (reader: string, answers: boolean) =>
        Effect.scoped(
          Effect.gen(function* () {
            service.billing = answers ? status : undefined;

            const { workspaces, pushed, settled } = yield* subject(service, {
              held: store,
              instant: () => true,
              accountId: () => reader,
            });

            yield* workspaces.acts.WORKSPACE_BILLING_FOLLOW.hold({ workspaceId: ACME.id });
            yield* settled;
            const told = pushed.filter(([read]) => read === LIVE_READ.WORKSPACE_BILLING).at(-1);
            // SAFETY: a held read's slice is told whole as its name's slice (`liveTold`).
            const billing = told?.[1] as AppWorkspaceBilling | undefined;
            // The last answer is kept as its stretch ends.
            yield* TestClock.adjust(Duration.seconds(10));
            yield* settled;

            return billing?.[ACME.id];
          }),
        );

      assert.deepEqual(yield* launch(DANA.userId, true), { rows: status });
      assert.deepEqual(yield* launch(DANA.userId, false), { rows: status, kept: true });
      const another = yield* launch(ALAN.userId, false);
      assert.equal(another?.rows, undefined, "another account draws none of Dana's");
    }),
);

it.effect(
  "under Instant surfaces a workspace's usage this month is kept as the reader may see it now, so one no longer its admin draws their own days alone",
  () =>
    Effect.gen(function* () {
      const store = memoryKept();
      const service = fakeService([]);
      service.memberships = [PERSONAL, ACME];
      const danaDay = { day: "2026-12-01", userId: DANA.userId, amountMicroUsd: 2_000_000 };

      const usage: BillingDailyUsageAnswer = {
        live: true,
        month: "2026-12",
        months: ["2026-12"],
        generatedAt: 0,
        days: [danaDay, { day: "2026-12-02", userId: ALAN.userId, amountMicroUsd: 5_000_000 }],
      };

      // One launch signed in as Dana, holding Acme's usage this month; what Settings › Billing drew.
      const launch = Effect.scoped(
        Effect.gen(function* () {
          const { call, workspaces, pushed, settled } = yield* subject(service, {
            held: store,
            instant: () => true,
            accountId: () => DANA.userId,
          });

          yield* call("TASKS_REFRESH", undefined);
          yield* settled;
          yield* workspaces.acts.WORKSPACE_BILLING_USAGE_FOLLOW.hold({ workspaceId: ACME.id });
          yield* settled;

          const told = pushed.filter(([read]) => read === LIVE_READ.WORKSPACE_BILLING_USAGE).at(-1);

          // SAFETY: a held read's slice is told whole as its name's slice (`liveTold`).
          const held = told?.[1] as AppWorkspaceBillingUsage | undefined;
          // The last answer is kept as its stretch ends.
          yield* TestClock.adjust(Duration.seconds(10));
          yield* settled;

          return held?.[ACME.id];
        }),
      );

      service.billingUsage = usage;
      assert.deepEqual(yield* launch, { rows: usage });

      service.billingUsage = undefined;
      service.memberships = [PERSONAL, { ...ACME, role: WORKSPACE_ROLE.MEMBER }];
      assert.deepEqual(yield* launch, { rows: { ...usage, days: [danaDay] }, kept: true });
    }),
);

it.effect(
  "under Instant surfaces a workspace's Slack channels are kept, drawn at once on its next launch, and a refusal says why and lets the copy go",
  () =>
    Effect.gen(function* () {
      const store = memoryKept();
      const service = fakeService([]);
      service.memberships = [PERSONAL, ACME];
      const general = { id: "C1", name: "general", private: false, member: true };

      // One launch holding Acme's Slack channels; what Settings › Slack drew.
      const launch = Effect.scoped(
        Effect.gen(function* () {
          const { call, workspaces, pushed, settled } = yield* subject(service, {
            held: store,
            instant: () => true,
          });

          yield* call("TASKS_REFRESH", undefined);
          yield* settled;
          yield* workspaces.acts.WORKSPACE_SLACK_CHANNELS_FOLLOW.hold({ workspaceId: ACME.id });
          yield* settled;
          const told = pushed.filter(([read]) => read === LIVE_READ.SLACK_CHANNELS).at(-1);
          // SAFETY: a held read's slice is told whole as its name's slice (`liveTold`).
          const channels = told?.[1] as AppSlackChannels | undefined;
          // The last answer is kept as its stretch ends.
          yield* TestClock.adjust(Duration.seconds(10));
          yield* settled;

          return channels?.[ACME.id];
        }),
      );

      service.slackBotAnswer = {
        ok: true,
        answer: { configured: true, team: { id: "T1", name: "Acme" }, channels: [general] },
      };
      assert.deepEqual(yield* launch, { rows: [general] });

      service.slackBotAnswer = UNANSWERED_WORKSPACE;
      assert.deepEqual((yield* launch)?.rows, [general], "a Slack outage leaves the copy standing");

      // A reader no longer its admin is answered the team without its channels, which lets the copy go.
      service.memberships = [PERSONAL, { ...ACME, role: WORKSPACE_ROLE.MEMBER }];
      service.slackBotAnswer = {
        ok: true,
        answer: { configured: true, team: { id: "T1", name: "Acme" } },
      };
      const demoted = yield* launch;
      assert.equal(demoted?.rows, undefined, "a demoted reader draws no channels");
      assert.equal(demoted?.cause?.refusal, WORKSPACE_CALL_FAILURE.NOT_PERMITTED);

      service.memberships = [PERSONAL, ACME];
      service.slackBotAnswer = {
        ok: true,
        answer: { configured: true, team: { id: "T1", name: "Acme" }, channels: [general] },
      };
      yield* launch;
      service.slackBotAnswer = { ok: false, failure: WORKSPACE_CALL_FAILURE.NOT_PERMITTED };
      const refused = yield* launch;
      assert.equal(refused?.rows, undefined, "a refusal draws no channels");
      assert.equal(refused?.cause?.refusal, WORKSPACE_CALL_FAILURE.NOT_PERMITTED);

      service.slackBotAnswer = UNANSWERED_WORKSPACE;
      assert.equal((yield* launch)?.rows, undefined, "nothing kept stands past the refusal");
    }),
);

it.effect(
  "under Instant surfaces a member's machines and their person page are kept by the account that read them, drawn at once on its next launch, and never for another account",
  () =>
    Effect.gen(function* () {
      const store = memoryKept();

      const graceMac = {
        id: "machine-grace",
        name: "Grace's Mac",
        platform: DEVICE_PLATFORM.DARWIN,
        userId: GRACE.userId,
        online: true,
      };

      const service = fakeService([
        {
          ...task(BILLING, "Billing", "# Draft", 10),
          workspaceId: ACME.id,
          assignee: { userId: GRACE.userId, name: GRACE.name },
        },
      ]);

      service.memberships = [PERSONAL, ACME];

      // One launch of the app signed in as `reader`, holding Grace's page in Acme, where the service answers or does not; what that page drew, Grace's machines and her page each.
      const launch = (reader: string, answers: boolean) =>
        Effect.scoped(
          Effect.gen(function* () {
            service.machines = answers ? { machines: [graceMac] } : undefined;

            const { call, tasks, workspaces, pushed, settled, listed } = yield* subject(service, {
              held: store,
              instant: () => true,
              accountId: () => reader,
            });

            if (answers) yield* call("TASKS_REFRESH", undefined);
            yield* settled;
            const grace = { workspaceId: ACME.id, userId: GRACE.userId };
            yield* workspaces.acts.WORKSPACE_PERSON_MACHINES_FOLLOW.hold(grace);
            yield* tasks.acts.TASKS_PERSON_PAGE_FOLLOW.hold({ ...grace, personId: GRACE.userId });
            yield* settled;

            // Note that her page, held before the task list stood, is read once it stands.
            if (answers) yield* listed();
            const shown = (read: LiveRead) => pushed.filter(([told]) => told === read).at(-1)?.[1];
            // SAFETY: each held read's slice is told whole as its name's slice (`liveTold`).
            const machines = shown(LIVE_READ.PERSON_MACHINES) as AppPersonMachines | undefined;
            // SAFETY: as above.
            const page = shown(LIVE_READ.PERSON_PAGE) as AppPersonPages | undefined;
            // The last answer is kept as its stretch ends.
            yield* TestClock.adjust(Duration.seconds(10));
            yield* settled;

            return {
              machines: machines?.[ACME.id]?.[GRACE.userId],
              page: page?.[ACME.id]?.[GRACE.userId],
            };
          }),
        );

      const read = yield* launch(DANA.userId, true);
      assert.deepEqual(read.machines, { rows: [graceMac] });
      assert.deepEqual(read.page?.rows?.counts, { assigned: 1, created: 0, agents: 0 });

      const relaunched = yield* launch(DANA.userId, false);
      assert.deepEqual(relaunched.machines, { rows: [graceMac], kept: true });
      assert.equal(relaunched.page?.kept, true);
      assert.deepEqual(relaunched.page?.rows?.counts, { assigned: 1, created: 0, agents: 0 });

      const another = yield* launch(ALAN.userId, false);
      assert.equal(another.machines?.rows, undefined, "another account draws none of Dana's");
      assert.equal(another.page?.rows, undefined, "another account draws none of Dana's");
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

/** Every telling of the live follow's slice `read` the host told the windows, whole, the latest last, as the subject keeps it by its slice. */
function toldOn(pushed: readonly (readonly [string, WireValue])[], read: LiveRead): WireValue[] {
  return pushed.flatMap(([kind, payload]) => (kind === read ? [payload] : []));
}

/** A config of the workspace as the environment read delivers it, its value beside it. */
const REGION_ROW = {
  name: "REGION",
  secret: false,
  createdAt: 1,
  updatedAt: 1,
  createdById: DANA.userId,
  createdByName: DANA.name,
  updatedById: null,
  updatedByName: null,
};

/** The variables the host last told the windows of the workspace; none where it told none. */
function variablesShown(
  pushed: readonly (readonly [string, WireValue])[],
): readonly AppWorkspaceVariable[] | undefined {
  const told = toldOn(pushed, LIVE_READ.WORKSPACE_ENVIRONMENT).at(-1);
  const read = isRecord(told) ? told[ACME.id] : undefined;

  // SAFETY: the host tells its held variables whole on their slice, each workspace's read under its id.
  return (isRecord(read) ? read.rows : undefined) as readonly AppWorkspaceVariable[] | undefined;
}

it.effect(
  "under Instant surfaces a save draws its variables at once, a secret's with no value, a refused one is taken back, and what is kept on the disk holds no value",
  () =>
    Effect.gen(function* () {
      const service = fakeService([]);
      service.memberships = [PERSONAL, { ...ACME, role: WORKSPACE_ROLE.OWNER }];
      service.environmentConfigs = [{ name: "REGION", value: "us-east-1" }];
      const disk = new Map<string, string>();
      const typed = "typed-secret-value";

      const held: HeldKeptStore = {
        loaded: ({ read, key }) => Effect.sync(() => disk.get(`${read}/${key}`)),
        kept: ({ read, key }, json) => Effect.sync(() => void disk.set(`${read}/${key}`, json)),
        forgotten: ({ read, key }) => Effect.sync(() => void disk.delete(`${read}/${key}`)),
      };

      yield* Effect.scoped(
        Effect.gen(function* () {
          const { workspaces, act, pushed, settled } = yield* subject(service, {
            held,
            instant: () => true,
          });

          yield* workspaces.acts.WORKSPACE_ENVIRONMENT_FOLLOW.hold({ workspaceId: ACME.id });
          yield* settled;
          service.live.environment.set({ variables: [REGION_ROW] });
          yield* settled;
          const answered = yield* Deferred.make<void>();
          service.variablesAnswered = Deferred.await(answered);
          service.variablesSaved = { ok: false, failure: WORKSPACE_CALL_FAILURE.NOT_PERMITTED };

          const saving = yield* Effect.forkChild(
            act("WORKSPACE_ENVIRONMENT_SAVE", {
              workspaceId: ACME.id,
              secret: true,
              variables: [{ name: "API_TOKEN", value: typed }],
            }),
          );

          yield* settled;
          const region = { name: "REGION", secret: false, value: "us-east-1" };

          assert.deepEqual(
            variablesShown(pushed)?.map(({ name, secret, value, sending }) => ({
              name,
              secret,
              value,
              sending,
            })),
            [
              { name: "API_TOKEN", secret: true, value: undefined, sending: true },
              { ...region, sending: undefined },
            ],
          );
          assert.ok(!JSON.stringify(pushed).includes(typed), "a secret typed is never drawn");
          yield* Deferred.succeed(answered, undefined);

          assert.deepEqual(yield* Fiber.join(saving), {
            refused: WORKSPACE_NOT_PERMITTED_REFUSAL,
          });

          assert.deepEqual(
            variablesShown(pushed)?.map(({ name }) => name),
            ["REGION"],
          );
        }),
      );

      const kept = disk.get(`workspaceEnvironment/${ACME.id}`);
      assert.deepEqual(JSON.parse(kept ?? "null"), [
        {
          name: "REGION",
          secret: false,
          createdAt: 1,
          updatedAt: 1,
          createdBy: { userId: DANA.userId, name: DANA.name },
        },
      ]);
      assert.ok(!kept?.includes("us-east-1"), "no config's value on the disk");
    }),
);

it.effect(
  "under Instant surfaces a delete draws at once over the kept variables before the service answers, and a refused one is taken back",
  () =>
    Effect.gen(function* () {
      const service = fakeService([]);
      service.memberships = [PERSONAL, { ...ACME, role: WORKSPACE_ROLE.OWNER }];
      // Note that the read never answers, so only the copy kept at the last launch stands.
      service.environmentGate = Effect.never;
      const kept = { name: "REGION", secret: false, createdAt: 1, updatedAt: 1 };
      const disk = new Map([[`workspaceEnvironment/${ACME.id}`, JSON.stringify([kept])]]);

      const held: HeldKeptStore = {
        loaded: ({ read, key }) => Effect.sync(() => disk.get(`${read}/${key}`)),
        kept: ({ read, key }, json) => Effect.sync(() => void disk.set(`${read}/${key}`, json)),
        forgotten: ({ read, key }) => Effect.sync(() => void disk.delete(`${read}/${key}`)),
      };

      const { workspaces, act, pushed, settled } = yield* subject(service, {
        held,
        instant: () => true,
      });

      yield* workspaces.acts.WORKSPACE_ENVIRONMENT_FOLLOW.hold({ workspaceId: ACME.id });
      yield* settled;
      assert.deepEqual(variablesShown(pushed), [kept]);
      const answered = yield* Deferred.make<void>();
      service.variablesAnswered = Deferred.await(answered);
      service.variableDeleted = { ok: false, failure: WORKSPACE_CALL_FAILURE.NOT_PERMITTED };

      const deleting = yield* Effect.forkChild(
        act("WORKSPACE_ENVIRONMENT_DELETE", { workspaceId: ACME.id, name: "REGION" }),
      );

      yield* settled;
      assert.deepEqual(variablesShown(pushed), []);
      yield* Deferred.succeed(answered, undefined);
      assert.deepEqual(yield* Fiber.join(deleting), { refused: WORKSPACE_NOT_PERMITTED_REFUSAL });
      assert.deepEqual(variablesShown(pushed), [kept]);
    }),
);

it.effect(
  "under Instant surfaces a variable added and deleted over the kept variables stays deleted when the first answer, read between them, carries it",
  () =>
    Effect.gen(function* () {
      const service = fakeService([]);
      service.memberships = [PERSONAL, { ...ACME, role: WORKSPACE_ROLE.OWNER }];
      const gate = yield* Deferred.make<void>();
      service.environmentGate = Deferred.await(gate);
      const kept = { name: "REGION", secret: false, createdAt: 1, updatedAt: 1 };
      const disk = new Map([[`workspaceEnvironment/${ACME.id}`, JSON.stringify([kept])]]);

      const held: HeldKeptStore = {
        loaded: ({ read, key }) => Effect.sync(() => disk.get(`${read}/${key}`)),
        kept: ({ read, key }, json) => Effect.sync(() => void disk.set(`${read}/${key}`, json)),
        forgotten: ({ read, key }) => Effect.sync(() => void disk.delete(`${read}/${key}`)),
      };

      const { workspaces, act, pushed, settled } = yield* subject(service, {
        held,
        instant: () => true,
      });

      yield* workspaces.acts.WORKSPACE_ENVIRONMENT_FOLLOW.hold({ workspaceId: ACME.id });
      yield* settled;
      const added = { name: "API_TOKEN", secret: true, createdAt: 5, updatedAt: 5 };
      service.variablesSaved = { ok: true, answer: { variables: [added] } };
      service.variableDeleted = { ok: true, answer: { variables: [] } };

      yield* act("WORKSPACE_ENVIRONMENT_SAVE", {
        workspaceId: ACME.id,
        secret: true,
        variables: [{ name: "API_TOKEN", value: "typed" }],
      });

      yield* act("WORKSPACE_ENVIRONMENT_DELETE", { workspaceId: ACME.id, name: "API_TOKEN" });
      // Note that the first answer was read after the save and before the delete.
      service.live.environment.set({
        variables: [REGION_ROW, { ...REGION_ROW, ...added, createdById: DANA.userId }],
      });
      yield* Deferred.succeed(gate, undefined);
      yield* settled;

      assert.deepEqual(
        variablesShown(pushed)?.map(({ name }) => name),
        ["REGION"],
      );
    }),
);

it.effect(
  "under Instant surfaces a teammate's replacement a read answered before a delete's own answer does not bring the deleted variable back",
  () =>
    Effect.gen(function* () {
      const service = fakeService([]);
      service.memberships = [PERSONAL, { ...ACME, role: WORKSPACE_ROLE.OWNER }];
      service.environmentConfigs = [{ name: "REGION", value: "us-east-1" }];
      const { workspaces, act, pushed, settled } = yield* subject(service, { instant: () => true });
      yield* workspaces.acts.WORKSPACE_ENVIRONMENT_FOLLOW.hold({ workspaceId: ACME.id });
      yield* settled;
      service.live.environment.set({ variables: [REGION_ROW] });
      yield* settled;
      const answered = yield* Deferred.make<void>();
      service.variablesAnswered = Deferred.await(answered);
      service.variableDeleted = { ok: true, answer: { variables: [] } };

      const deleting = yield* Effect.forkChild(
        act("WORKSPACE_ENVIRONMENT_DELETE", { workspaceId: ACME.id, name: "REGION" }),
      );

      yield* settled;
      // Note that the teammate's replacement, which the delete then removes by name, is read before the delete answers.
      service.live.environment.set({ variables: [{ ...REGION_ROW, createdAt: 5, updatedAt: 5 }] });
      yield* nextPoll(settled);
      yield* Deferred.succeed(answered, undefined);
      yield* Fiber.join(deleting);
      yield* settled;

      assert.deepEqual(variablesShown(pushed), []);
    }),
);

it.effect(
  "under Instant surfaces a variable deleted and added again before the read answers stands settled once the read carries the new one",
  () =>
    Effect.gen(function* () {
      const service = fakeService([]);
      service.memberships = [PERSONAL, { ...ACME, role: WORKSPACE_ROLE.OWNER }];
      service.environmentConfigs = [{ name: "REGION", value: "eu-west-1" }];
      const { workspaces, act, pushed, settled } = yield* subject(service, { instant: () => true });
      yield* workspaces.acts.WORKSPACE_ENVIRONMENT_FOLLOW.hold({ workspaceId: ACME.id });
      yield* settled;
      service.live.environment.set({ variables: [REGION_ROW] });
      yield* settled;

      const again = {
        name: "REGION",
        secret: false,
        value: "eu-west-1",
        createdAt: 5,
        updatedAt: 5,
      };

      service.variableDeleted = { ok: true, answer: { variables: [] } };
      service.variablesSaved = { ok: true, answer: { variables: [again] } };

      yield* act("WORKSPACE_ENVIRONMENT_DELETE", { workspaceId: ACME.id, name: "REGION" });

      yield* act("WORKSPACE_ENVIRONMENT_SAVE", {
        workspaceId: ACME.id,
        secret: false,
        variables: [{ name: "REGION", value: "eu-west-1" }],
      });

      service.live.environment.set({ variables: [{ ...REGION_ROW, createdAt: 5, updatedAt: 5 }] });
      yield* nextPoll(settled);

      assert.deepEqual(variablesShown(pushed), [
        { ...again, createdBy: { userId: DANA.userId, name: DANA.name } },
      ]);
    }),
);
