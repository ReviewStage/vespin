import assert from "node:assert/strict";
import { expect, it } from "@effect/vitest";
import { WORKSPACE_CALL_FAILURE } from "@repo/features";
import type { BillingDailyUsageAnswer, BillingStatusAnswer } from "@repo/features/billing-wire";
import { DEVICE_PLATFORM } from "@repo/features/device-agent-wire";
import { FAILURE_FACT } from "@repo/features/failure-facts";
import {
  GITHUB_ACCESS,
  type GitHubRepositoriesAnswer,
  type GitHubRepository,
} from "@repo/features/github-repositories-wire";
import {
  LIVE_POLL_URL,
  LIVE_READ,
  type LiveRead,
  type SealedLiveQueryWire,
} from "@repo/features/live-wire";
import { TASKS_READ } from "@repo/features/tasks-view";
import type { WorkspaceMembersLiveAnswer } from "@repo/features/workspace-live";
import { WORKSPACE_ROLE, type WorkspaceMember } from "@repo/features/workspace-wire";
import { entityPool } from "@repo/sync";
import { isRecord, type WireValue } from "@repo/wire";
import { Deferred, Duration, Effect, Fiber } from "effect";
import { TestClock } from "effect/testing";
import { vi } from "vitest";
import { WORKSPACE_NOT_PERMITTED_REFUSAL } from "./acts.js";
import type {
  AppPersonMachines,
  AppPersonPages,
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

const LEE = { userId: "user-lee", name: "Lee Park" };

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

it.effect("a refused workspace create carries its trace", () =>
  Effect.gen(function* () {
    const service = fakeService([]);
    service.editCause = {
      _tag: FAILURE_FACT.HOSTED_UNANSWERED,
      status: 503,
      traceId: "0af7651916cd43dd8448eb211c80319c",
    };

    const { workspaces } = yield* subject(service);
    const refused = yield* Effect.flip(workspaces.acts.WORKSPACE_CREATE({ name: "Refused" }));

    expect(refused).toMatchObject({ cause: service.editCause });
  }),
);

it.effect(
  "a workspace's billing is kept by the account that read it, drawn at once on its next launch, and never for another account",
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

      const launch = (reader: string, answers: boolean) =>
        Effect.scoped(
          Effect.gen(function* () {
            service.billing = answers ? status : undefined;

            const { workspaces, pushed, settled } = yield* subject(service, {
              held: store,
              accountId: () => reader,
            });

            yield* workspaces.acts.WORKSPACE_BILLING_FOLLOW.hold({ workspaceId: ACME.id });
            yield* settled;
            const told = pushed.filter(([read]) => read === LIVE_READ.WORKSPACE_BILLING).at(-1);
            // SAFETY: a held read's slice is told whole as its name's slice (`liveTold`).
            const billing = told?.[1] as AppWorkspaceBilling | undefined;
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
  "a workspace's usage this month is kept as the reader may see it now, so one no longer its admin draws their own days alone",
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

      const launch = Effect.scoped(
        Effect.gen(function* () {
          const { call, workspaces, pushed, settled } = yield* subject(service, {
            held: store,
            accountId: () => DANA.userId,
          });

          yield* call("TASKS_REFRESH", undefined);
          yield* settled;
          yield* workspaces.acts.WORKSPACE_BILLING_USAGE_FOLLOW.hold({ workspaceId: ACME.id });
          yield* settled;

          const told = pushed.filter(([read]) => read === LIVE_READ.WORKSPACE_BILLING_USAGE).at(-1);

          // SAFETY: a held read's slice is told whole as its name's slice (`liveTold`).
          const held = told?.[1] as AppWorkspaceBillingUsage | undefined;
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
  "a member's machines and their person page are kept by the account that read them, drawn at once on its next launch, and never for another account",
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

      const launch = (reader: string, answers: boolean) =>
        Effect.scoped(
          Effect.gen(function* () {
            service.machines = answers ? { machines: [graceMac] } : undefined;

            const { call, tasks, workspaces, pushed, settled, listed } = yield* subject(service, {
              held: store,
              accountId: () => reader,
            });

            if (answers) yield* call("TASKS_REFRESH", undefined);
            yield* settled;
            const grace = { workspaceId: ACME.id, userId: GRACE.userId };
            yield* workspaces.acts.WORKSPACE_PERSON_MACHINES_FOLLOW.hold(grace);
            yield* tasks.acts.TASKS_PERSON_PAGE_FOLLOW.hold({ ...grace, personId: GRACE.userId });
            yield* settled;

            if (answers) yield* listed();
            const shown = (read: LiveRead) => pushed.filter(([told]) => told === read).at(-1)?.[1];
            // SAFETY: each held read's slice is told whole as its name's slice (`liveTold`).
            const machines = shown(LIVE_READ.PERSON_MACHINES) as AppPersonMachines | undefined;
            // SAFETY: as above.
            const page = shown(LIVE_READ.PERSON_PAGE) as AppPersonPages | undefined;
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
  "an install script saved draws over its workspace's setup at once, and one the service refuses is taken back",
  () =>
    Effect.gen(function* () {
      const service = fakeService([]);

      service.memberships = [PERSONAL, { ...ACME, role: WORKSPACE_ROLE.OWNER }];

      const before = {
        install: { script: "echo before", updatedAt: 1 },
        setups: [],
        archives: [],
        runActions: [],
      };

      service.sandboxSetup = before;
      const { call, workspaces, act, pushed, settled } = yield* subject(service);

      const shown = (): WireValue | undefined =>
        pushed.filter(([read]) => read === LIVE_READ.WORKSPACE_SANDBOX_SETUP).at(-1)?.[1];

      const live = () =>
        workspaces.acts.WORKSPACE_SANDBOX_SETUP_FOLLOW.live?.({ workspaceId: ACME.id });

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
      assert.deepEqual({ [ACME.id]: live()?.read }, shown());
      yield* Deferred.succeed(answered, undefined);

      assert.deepEqual(yield* Fiber.join(saving), {
        refused: WORKSPACE_NOT_PERMITTED_REFUSAL,
      });
      assert.deepEqual(shown(), { [ACME.id]: { rows: before } });
      assert.deepEqual({ [ACME.id]: live()?.read }, shown());
    }),
);

it.effect(
  "a workspace's people are read past a sync id, a member's move drawn alone and one who left let go, asked whole again in time, let go once it is no longer reached, and kept rows of another shape are read again whole",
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
      let reached = true;

      let whole = {
        members: [DANA, GRACE, ALAN].map((each) => memberRow(each)),
        former: [{ ...LEE, image: null }],
      };

      const pool = yield* entityPool({
        mintKey: () => "key",
        replayedForMs: Number.POSITIVE_INFINITY,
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
        tell: (held) => told.push(held),
        seal: () => (_poll, _after, sync) =>
          Effect.suspend((): Effect.Effect<WorkspaceMembersLiveAnswer | LiveFailure> => {
            asked.push(sync);

            if (!reached)
              return Effect.succeed({ failure: WORKSPACE_CALL_FAILURE.NOT_FOUND, gone: true });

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

      reached = false;
      yield* TestClock.adjust(Duration.seconds(25));
      yield* nextPoll(turns);
      assert.deepEqual(told.at(-1)?.[ACME.id], { rows: { members: [] } });
    }),
);

function toldOn(pushed: readonly (readonly [string, WireValue])[], read: LiveRead): WireValue[] {
  return pushed.flatMap(([kind, payload]) => (kind === read ? [payload] : []));
}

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

function variablesShown(
  pushed: readonly (readonly [string, WireValue])[],
): readonly AppWorkspaceVariable[] | undefined {
  const told = toldOn(pushed, LIVE_READ.WORKSPACE_ENVIRONMENT).at(-1);
  const read = isRecord(told) ? told[ACME.id] : undefined;

  // SAFETY: the host tells its held variables whole on their slice, each workspace's read under its id.
  return (isRecord(read) ? read.rows : undefined) as readonly AppWorkspaceVariable[] | undefined;
}

const environmentKept = (variables: readonly unknown[]) =>
  memoryKept([{ read: "workspaceEnvironment", key: ACME.id, json: JSON.stringify(variables) }]);

it.effect("two holders opening one workspace's variables cold read its kept copy once", () =>
  Effect.gen(function* () {
    const service = fakeService([]);
    service.memberships = [PERSONAL, { ...ACME, role: WORKSPACE_ROLE.OWNER }];
    const kept = environmentKept([]);
    const reading = yield* Deferred.make<void>();
    let loads = 0;

    const held: HeldKeptStore = {
      ...kept,
      loaded: (name) =>
        Effect.andThen(
          Effect.sync(() => loads++),
          Effect.andThen(Deferred.await(reading), kept.loaded(name)),
        ),
    };

    yield* Effect.scoped(
      Effect.gen(function* () {
        const { workspaces, settled } = yield* subject(service, { held });
        const hold = workspaces.acts.WORKSPACE_ENVIRONMENT_FOLLOW.hold({ workspaceId: ACME.id });

        const holders = yield* Effect.forkChild(
          Effect.all([hold, hold], { concurrency: "unbounded" }),
        );

        yield* Effect.repeat(Effect.yieldNow, { times: 50 });
        yield* Deferred.succeed(reading, undefined);
        yield* Fiber.join(holders);
        yield* settled;
      }),
    );

    assert.equal(loads, 1);
  }),
);

it.effect(
  "a save draws its variables at once, a secret's with no value, a refused one is taken back, and what is kept on the disk holds no value",
  () =>
    Effect.gen(function* () {
      const service = fakeService([]);
      service.memberships = [PERSONAL, { ...ACME, role: WORKSPACE_ROLE.OWNER }];
      service.environmentConfigs = [{ name: "REGION", value: "us-east-1" }];
      const held = memoryKept();
      const typed = "typed-secret-value";

      yield* Effect.scoped(
        Effect.gen(function* () {
          const { workspaces, act, pushed, settled } = yield* subject(service, {
            held,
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

      const kept = yield* held.loaded({
        read: "workspaceEnvironment",
        version: 1,
        key: ACME.id,
      });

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
  "a delete draws at once over the kept variables before the service answers, and a refused one is taken back",
  () =>
    Effect.gen(function* () {
      const service = fakeService([]);
      service.memberships = [PERSONAL, { ...ACME, role: WORKSPACE_ROLE.OWNER }];
      service.environmentGate = Effect.never;
      const kept = { name: "REGION", secret: false, createdAt: 1, updatedAt: 1 };
      const held = environmentKept([kept]);

      const { workspaces, act, pushed, settled } = yield* subject(service, {
        held,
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
  "a variable added and deleted over the kept variables stays deleted when the first answer, read between them, carries it",
  () =>
    Effect.gen(function* () {
      const service = fakeService([]);
      service.memberships = [PERSONAL, { ...ACME, role: WORKSPACE_ROLE.OWNER }];
      const gate = yield* Deferred.make<void>();
      service.environmentGate = Deferred.await(gate);
      const kept = { name: "REGION", secret: false, createdAt: 1, updatedAt: 1 };
      const held = environmentKept([kept]);

      const { workspaces, act, pushed, settled } = yield* subject(service, {
        held,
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
  "a teammate's replacement a read answered before a delete's own answer does not bring the deleted variable back",
  () =>
    Effect.gen(function* () {
      const service = fakeService([]);
      service.memberships = [PERSONAL, { ...ACME, role: WORKSPACE_ROLE.OWNER }];
      service.environmentConfigs = [{ name: "REGION", value: "us-east-1" }];
      const { workspaces, act, pushed, settled } = yield* subject(service);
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
      service.live.environment.set({ variables: [{ ...REGION_ROW, createdAt: 5, updatedAt: 5 }] });
      yield* nextPoll(settled);
      yield* Deferred.succeed(answered, undefined);
      yield* Fiber.join(deleting);
      yield* settled;

      assert.deepEqual(variablesShown(pushed), []);
    }),
);

it.effect(
  "a variable deleted and added again before the read answers stands settled once the read carries the new one",
  () =>
    Effect.gen(function* () {
      const service = fakeService([]);
      service.memberships = [PERSONAL, { ...ACME, role: WORKSPACE_ROLE.OWNER }];
      service.environmentConfigs = [{ name: "REGION", value: "eu-west-1" }];
      const { workspaces, act, pushed, settled } = yield* subject(service);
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

it.effect(
  "Discord leaves a workspace's integrations once the service stops naming it, with no row moved",
  () =>
    Effect.gen(function* () {
      const service = fakeService([]);
      service.memberships = [PERSONAL, ACME];
      const configured = { linearConfigured: true, sentryConfigured: true, slackConfigured: true };
      service.integrationsConfigured = { ...configured, discordConnected: true };
      service.live.integrations.set({
        linearOrganizations: [],
        sentryInstallations: [],
        slackInstallation: [],
      });
      const { workspaces, pushed, settled } = yield* subject(service);

      const shown = () =>
        pushed.filter(([read]) => read === LIVE_READ.WORKSPACE_INTEGRATIONS).at(-1)?.[1];

      const rows = {
        linear: { configured: true, organizations: [] },
        sentry: { configured: true, installations: [] },
        slack: { configured: true },
      };

      yield* workspaces.acts.WORKSPACE_INTEGRATIONS_FOLLOW.hold({ workspaceId: ACME.id });
      yield* settled;
      expect(shown()).toEqual({ [ACME.id]: { rows: { ...rows, discordConnected: true } } });

      service.integrationsConfigured = configured;
      service.live.integrations.move();
      yield* nextPoll(settled);
      expect(shown()).toEqual({ [ACME.id]: { rows } });
    }),
);

it.effect("a workspace integrations read ends when the service refuses with not permitted", () =>
  Effect.gen(function* () {
    const service = fakeService([]);
    service.memberships = [PERSONAL, { ...ACME, role: WORKSPACE_ROLE.MEMBER }];
    service.notPermitted = true;
    const { workspaces, pushed, settled } = yield* subject(service);

    yield* workspaces.acts.WORKSPACE_INTEGRATIONS_FOLLOW.hold({ workspaceId: ACME.id });
    yield* settled;
    yield* TestClock.adjust(Duration.minutes(1));
    yield* settled;

    expect(service.reads.filter((each) => each === `integrations-live:${ACME.id}`)).toHaveLength(1);
    expect(
      pushed.filter(([read]) => read === LIVE_READ.WORKSPACE_INTEGRATIONS).at(-1)?.[1],
    ).toEqual({ [ACME.id]: { failed: true } });
  }),
);

it.effect(
  "a repository unchecked for the App streams from its workspace's list at once, and comes back where refused",
  () =>
    Effect.gen(function* () {
      const service = fakeService([]);
      service.memberships = [PERSONAL, { ...ACME, role: WORKSPACE_ROLE.OWNER }];

      const relay: GitHubRepository = {
        owner: "acme",
        name: "relay",
        fullName: "acme/relay",
        defaultBranch: "main",
        private: true,
        updatedAt: 1,
        access: GITHUB_ACCESS.APP,
        checked: true,
      };

      const listing: GitHubRepositoriesAnswer = {
        installed: true,
        installationUrl: "https://github.com/apps/vespin-agent",
        repositories: [relay],
        unchecked: [],
      };

      const answered = yield* Deferred.make<void>();
      vi.spyOn(service, "repositories").mockReturnValue(
        Effect.succeed({ ok: true, answer: listing }),
      );
      vi.spyOn(service.workspaces, "setAppRepositories").mockReturnValue(
        Effect.as(Deferred.await(answered), {
          ok: false,
          failure: WORKSPACE_CALL_FAILURE.NOT_PERMITTED,
        }),
      );
      const { call, tasks, act, settled } = yield* subject(service);
      yield* call("TASKS_REFRESH", undefined);
      yield* settled;

      const live = tasks.acts.TASKS_REPOSITORIES_FOLLOW.live?.({ workspaceId: ACME.id });
      assert.ok(live);
      const streamed: unknown[] = [];
      live.subscribe(() => streamed.push(live.read));
      yield* tasks.acts.TASKS_REPOSITORIES_FOLLOW.hold({ workspaceId: ACME.id });
      yield* settled;

      const saving = yield* Effect.forkChild(
        act("WORKSPACE_APP_REPOSITORIES_SET", {
          workspaceId: ACME.id,
          checked: false,
          repositories: [relay.fullName],
        }),
      );

      yield* settled;
      yield* Deferred.succeed(answered, undefined);
      yield* Fiber.join(saving);
      yield* settled;

      const unchecked = { ...listing, repositories: [], unchecked: [{ ...relay, checked: false }] };
      assert.deepEqual(streamed, [{ rows: listing }, { rows: unchecked }, { rows: listing }]);
    }),
);
