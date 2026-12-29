import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { it } from "@effect/vitest";
import { Database } from "@repo/database/core/query";
import { memberDb } from "@repo/database/core/scoped-db";
import { followAgent, setAgentFollowerMachines } from "@repo/database/models/agent-follower-store";
import { forkUnder } from "@repo/database/models/agent-forks";
import { changeMachine, registerDevice } from "@repo/database/models/device-store";
import { markMachineListening } from "@repo/database/models/machine-command-store";
import { makeManagerPrivate, makeManagerPublic } from "@repo/database/models/manager-member-store";
import { followTask, setFollowerMachines } from "@repo/database/models/task-follower-store";
import { agentTable } from "@repo/database/schemas/agent";
import { agentFollower } from "@repo/database/schemas/agent-follower";
import { user } from "@repo/database/schemas/auth";
import { device } from "@repo/database/schemas/device";
import {
  createTask,
  DEVICE_LAYOUT,
  getTestDB,
  joinWorkspace,
  openManagerAgent,
  openTaskAgent,
  openWorkspace,
  updateTask,
} from "@repo/database/testing";
import { DEVICE_PLATFORM } from "@repo/features/device-agent-wire";
import {
  MACHINE_COMMAND_KIND,
  MACHINE_COMMAND_MODE,
  MACHINE_UNREACHED,
  type MachineCommandKind,
  type MachineCommandMode,
} from "@repo/features/machine-command-wire";
import { eq } from "drizzle-orm";
import { Effect, Option } from "effect";
import { defaultMachinesOf, MACHINE_ROUTE, type MachineRoute, routeOf } from "./machine-routing.js";
import { runAgentListMachines } from "./machines-tool.js";

const NO_MACHINE = "Not run: no machine can take it.";

const openPeople = Effect.gen(function* () {
  const db = yield* Database;
  const [owner, teammate] = [`user-${randomUUID()}`, `user-${randomUUID()}`];

  for (const [id, name] of [
    [owner, "Ana"],
    [teammate, "Ben"],
  ] as const) {
    yield* db.insert(user).values({ id, name, email: `${id}@app.test` });
  }

  const workspace = yield* openWorkspace(owner);
  yield* joinWorkspace(workspace, teammate);
  const { id: taskId } = yield* createTask(owner, { organizationId: workspace, name: "Release" });
  const agentId = yield* openTaskAgent(owner, workspace, taskId);

  const [row] = yield* db
    .select({ conversationId: agentTable.conversationId })
    .from(agentTable)
    .where(eq(agentTable.id, agentId));

  assert.ok(row !== undefined);
  const target = { userId: owner, conversationId: row.conversationId };

  return { owner, teammate, workspace, taskId, agentId, target };
});

const openManager = (owner: string, workspace: string) =>
  Effect.map(openManagerAgent(owner, workspace), ({ id, conversationId }) => ({
    managerId: id,
    target: { userId: owner, conversationId },
  }));

let joined = 0;

const openMachine = (
  userId: string,
  name: string,
  online: boolean,
  commandMode: MachineCommandMode | null = MACHINE_COMMAND_MODE.ASK,
) =>
  Effect.gen(function* () {
    const id = randomUUID();
    yield* registerDevice(userId, { id, name, ...DEVICE_LAYOUT });
    joined += 1;
    const createdAt = new Date(joined * 1_000);

    yield* Database.use((db) =>
      db.update(device).set({ commandMode, createdAt }).where(eq(device.id, id)),
    );

    if (online) yield* markMachineListening(yield* memberDb(userId), id);

    return id;
  });

const route = (
  target: { readonly userId: string; readonly conversationId: string },
  ask: {
    readonly kind?: MachineCommandKind;
    readonly machine?: string;
  },
) =>
  routeOf(target, {
    kind: ask.kind ?? MACHINE_COMMAND_KIND.SHELL,
    machine: ask.machine,
    noMachine: NO_MACHINE,
  });

const setAgent = (agentId: string, set: { deviceId?: string; targetDeviceId?: string | null }) =>
  Database.use((db) => db.update(agentTable).set(set).where(eq(agentTable.id, agentId)));

const routedTo = (route: MachineRoute) =>
  route.kind === MACHINE_ROUTE.MACHINE ? route.machine.id : undefined;

it.layer(getTestDB())("which machine an agent's call goes to", (it) => {
  it.effect("a call naming a machine by its id or its name goes there over the agent's pick", () =>
    Effect.gen(function* () {
      const { owner, agentId, target } = yield* openPeople;
      const laptop = yield* openMachine(owner, "Laptop", true);
      const studio = yield* openMachine(owner, "Studio", true);
      yield* setAgent(agentId, { targetDeviceId: studio });

      assert.equal(routedTo(yield* route(target, {})), studio, "the pick, where none is named");
      assert.equal(routedTo(yield* route(target, { machine: laptop })), laptop);
      assert.equal(routedTo(yield* route(target, { machine: "laptop" })), laptop);
    }),
  );

  it.effect(
    "a name matching no machine the call may use, or several, is refused listing the ids of those that can take it",
    () =>
      Effect.gen(function* () {
        const { owner, target } = yield* openPeople;
        const laptop = yield* openMachine(owner, "Laptop", true);
        yield* openMachine(owner, "Studio", false);
        yield* openMachine(owner, "Studio", false);

        assert.deepEqual(yield* route(target, { machine: "Mac Mini" }), {
          kind: MACHINE_ROUTE.REFUSED,
          reason: `Not run: no machine this agent may use has the id or name "Mac Mini". Leave \`machine\` out to send it where your calls go by default. It can go to Laptop (Ana), id "${laptop}": pass one's id in \`machine\`, or a member can make one this agent's machine from its composer or this call's card.`,
          why: MACHINE_UNREACHED.UNKNOWN_MACHINE,
          others: [{ id: laptop, name: "Laptop", owner: { userId: owner, name: "Ana" } }],
        });

        const several = yield* route(target, { machine: "Studio" });

        assert.match(
          several.kind === MACHINE_ROUTE.REFUSED ? several.reason : "",
          /^Not run: 2 machines this agent may use are named "Studio", so name the one you mean by its id\./u,
        );
      }),
  );

  it.effect(
    "a headless host the app never joined is refused as taking no commands, named or as the owner's only machines, never as offline",
    () =>
      Effect.gen(function* () {
        const { owner, target } = yield* openPeople;
        const host = yield* openMachine(owner, "msa2-linux", false, null);

        const reason =
          "Not run: msa2-linux runs agents but takes no commands. Start an agent on it instead. No other machine can take it now.";

        assert.deepEqual(yield* route(target, { machine: "msa2-linux" }), {
          kind: MACHINE_ROUTE.REFUSED,
          reason,
          why: MACHINE_UNREACHED.NO_COMMANDS,
          others: [],
          machine: { id: host, name: "msa2-linux", owner: { userId: owner, name: "Ana" } },
        });
        assert.deepEqual(yield* route(target, {}), {
          kind: MACHINE_ROUTE.REFUSED,
          reason,
          why: MACHINE_UNREACHED.NO_COMMANDS,
          others: [],
        });
      }),
  );

  it.effect.each([
    {
      owner: "with no machine and no listener",
      open: () => Effect.void,
      why: MACHINE_UNREACHED.NO_MAC,
      needs: true,
      others: [],
    },
    {
      owner: "whose only machine is an offline Mac",
      open: ({ owner }: { owner: string }) => openMachine(owner, "Laptop", false),
      why: MACHINE_UNREACHED.OFFLINE,
      needs: false,
      others: [],
    },
    {
      owner: "whose only machine is a headless Mac host",
      open: ({ owner }: { owner: string }) => openMachine(owner, "Mac mini", false, null),
      why: MACHINE_UNREACHED.NO_COMMANDS,
      needs: false,
      others: [],
    },
    {
      owner: "whose only machine is a Linux host",
      open: ({ owner }: { owner: string }) =>
        Effect.gen(function* () {
          const host = yield* openMachine(owner, "msa2-linux", false, null);
          yield* Database.use((db) =>
            db.update(device).set({ platform: DEVICE_PLATFORM.LINUX }).where(eq(device.id, host)),
          );
        }),
      why: MACHINE_UNREACHED.NO_COMMANDS,
      needs: true,
      others: [],
    },
    {
      owner: "with no Mac but a follower whose Mac may take it",
      open: ({ owner, teammate, taskId }: { owner: string; teammate: string; taskId: string }) =>
        Effect.andThen(
          openMachine(teammate, "Studio", true),
          Effect.flatMap(memberDb(owner), (db) =>
            followTask(db, { taskId, followerId: teammate, machines: true }),
          ),
        ),
      why: MACHINE_UNREACHED.NO_MAC,
      needs: true,
      others: ["Studio (Ben)"],
    },
  ])("an owner $owner is told to connect a Mac only where they have none", (row) =>
    Effect.gen(function* () {
      const people = yield* openPeople;
      yield* row.open(people);
      const ana = { userId: people.owner, name: "Ana" };
      const refused = yield* route(people.target, {});
      const listed = yield* runAgentListMachines(people.owner, people.target, {});

      assert.ok(refused.kind === MACHINE_ROUTE.REFUSED);
      const noMac = row.why === MACHINE_UNREACHED.NO_MAC;
      assert.equal(refused.why, row.why);
      assert.deepEqual(refused.owner, noMac ? ana : undefined);
      assert.deepEqual(
        refused.others.map((machine) => `${machine.name} (${machine.owner.name})`),
        row.others,
      );
      assert.deepEqual(
        listed.connectMac,
        row.needs
          ? {
              owner: ana,
              words:
                "Ana has no Mac connected to Vespin. This conversation now shows them a card to get the Mac app, so don't explain how to install it.",
            }
          : undefined,
      );

      if (noMac) {
        assert.match(
          refused.reason,
          /^Not run: Ana has no Mac connected to Vespin\. This conversation now shows them a card to get the Mac app, so don't explain how to install it\. Carry on with what you can do without it, and try again once they say it's connected\./u,
        );
      }
    }),
  );

  it.effect(
    "a local agent's call naming no machine goes to its pick, else the machine it runs on ahead of the owner's default",
    () =>
      Effect.gen(function* () {
        const { owner, agentId, target } = yield* openPeople;
        const laptop = yield* openMachine(owner, "Laptop", true);
        const studio = yield* openMachine(owner, "Studio", true);
        yield* changeMachine(yield* memberDb(owner), studio, { makeDefault: true });
        yield* setAgent(agentId, { deviceId: laptop });

        assert.equal(routedTo(yield* route(target, {})), laptop);
        assert.equal(
          routedTo(yield* route(target, { kind: MACHINE_COMMAND_KIND.COMPUTER })),
          laptop,
        );

        yield* changeMachine(yield* memberDb(owner), laptop, {
          commandMode: MACHINE_COMMAND_MODE.NEVER,
        });
        assert.equal(
          routedTo(yield* route(target, {})),
          studio,
          "its own machine that would refuse is passed over",
        );

        yield* changeMachine(yield* memberDb(owner), laptop, {
          commandMode: MACHINE_COMMAND_MODE.ASK,
        });
        yield* setAgent(agentId, { targetDeviceId: studio });
        assert.equal(routedTo(yield* route(target, {})), studio, "a member's pick wins");
      }),
  );

  it.effect(
    "a follower's machine is reached only while their switch is on, and never by a shell command where it is set to Never",
    () =>
      Effect.gen(function* () {
        const { owner, teammate, taskId, agentId, target } = yield* openPeople;
        const bens = yield* openMachine(teammate, "Studio", true, MACHINE_COMMAND_MODE.NEVER);
        yield* followTask(yield* memberDb(owner), { taskId, followerId: teammate, machines: true });
        yield* setAgent(agentId, { targetDeviceId: bens });
        const computer = { kind: MACHINE_COMMAND_KIND.COMPUTER };
        const on = yield* route(target, computer);
        const shell = yield* route(target, {});
        yield* setFollowerMachines(yield* memberDb(teammate), taskId, false);
        const switchedOff = yield* route(target, computer);
        const namedOff = yield* route(target, { machine: "Studio" });

        assert.deepEqual(on, {
          kind: MACHINE_ROUTE.MACHINE,
          machine: { id: bens, name: "Studio", owner: { userId: teammate, name: "Ben" } },
        });
        assert.match(shell.kind === MACHINE_ROUTE.REFUSED ? shell.reason : "", /set to Never/u);
        assert.match(
          switchedOff.kind === MACHINE_ROUTE.REFUSED ? switchedOff.reason : "",
          /^Not run: Ben doesn't let this task's or Manager's agents use their machines\./u,
        );
        assert.ok(
          namedOff.kind === MACHINE_ROUTE.REFUSED &&
            namedOff.why === MACHINE_UNREACHED.UNKNOWN_MACHINE &&
            namedOff.machine === undefined,
          "a machine it may not use is never named back",
        );
      }),
  );

  it.effect(
    "a Manager's call reaches a follower's machine while their switch is on, and never a machine of a member who does not follow it or of someone outside its workspace",
    () =>
      Effect.gen(function* () {
        const { owner, teammate, workspace } = yield* openPeople;
        const { managerId, target } = yield* openManager(owner, workspace);
        const outsider = `user-${randomUUID()}`;
        yield* Database.use((db) =>
          db.insert(user).values({ id: outsider, name: "Eve", email: `${outsider}@app.test` }),
        );
        yield* openWorkspace(outsider);
        const bens = yield* openMachine(teammate, "Studio", true);
        const eves = yield* openMachine(outsider, "Mini", true);
        yield* Database.use((db) =>
          db.insert(agentFollower).values({ agentId: managerId, userId: outsider, machines: true }),
        );

        yield* setAgent(managerId, { targetDeviceId: bens });
        const notFollowing = yield* route(target, {});
        yield* followAgent(yield* memberDb(teammate), {
          agentId: managerId,
          followerId: teammate,
          machines: false,
        });
        const switchedOff = yield* route(target, {});
        yield* setAgentFollowerMachines(yield* memberDb(teammate), managerId, true);
        const following = yield* route(target, {});
        yield* setAgent(managerId, { targetDeviceId: eves });
        const outside = yield* route(target, {});

        const why = (route: MachineRoute) =>
          route.kind === MACHINE_ROUTE.REFUSED ? route.why : undefined;

        assert.equal(why(notFollowing), MACHINE_UNREACHED.DEFAULT_GONE);
        assert.equal(why(switchedOff), MACHINE_UNREACHED.NOT_LET);
        assert.deepEqual(following, {
          kind: MACHINE_ROUTE.MACHINE,
          machine: { id: bens, name: "Studio", owner: { userId: teammate, name: "Ben" } },
        });
        assert.equal(why(outside), MACHINE_UNREACHED.DEFAULT_GONE);
        assert.deepEqual(
          (yield* defaultMachinesOf(target)).map(({ id }) => id),
          [bens],
          "the composer's list offers the follower's machine alone",
        );
      }),
  );

  it.effect("a Manager's open fork goes where its Manager's machine is set now", () =>
    Effect.gen(function* () {
      const { owner, teammate, workspace } = yield* openPeople;
      const manager = yield* openManagerAgent(owner, workspace);
      const laptop = yield* openMachine(owner, "Laptop", true);
      const bens = yield* openMachine(teammate, "Studio", true);
      yield* setAgent(manager.id, { targetDeviceId: laptop });
      const fork = Option.getOrThrow(yield* forkUnder(manager, "thread:a"));

      assert.equal(routedTo(yield* route(fork, {})), laptop);

      yield* followAgent(yield* memberDb(owner), {
        agentId: manager.id,
        followerId: teammate,
        machines: true,
      });
      yield* setAgent(manager.id, { targetDeviceId: bens });

      assert.equal(routedTo(yield* route(fork, {})), bens);
    }),
  );

  it.effect(
    "a private task's call never reaches a machine of its assignee, follower, or starter who can no longer open it, until it is public again",
    () =>
      Effect.gen(function* () {
        const { owner, teammate, workspace, taskId, target } = yield* openPeople;
        const { managerId } = yield* openManager(owner, workspace);
        const agentId = yield* openTaskAgent(teammate, workspace, taskId);
        const laptop = yield* openMachine(owner, "Laptop", true);
        const studio = yield* openMachine(teammate, "Studio", true);
        yield* setAgent(agentId, { deviceId: studio });

        const [started] = yield* Database.use((db) =>
          db
            .select({ conversationId: agentTable.conversationId })
            .from(agentTable)
            .where(eq(agentTable.id, agentId)),
        );

        const theirs = { userId: teammate, conversationId: started?.conversationId ?? "" };

        yield* updateTask(owner, taskId, { managerAgentId: managerId, assigneeId: teammate });
        yield* followTask(yield* memberDb(owner), { taskId, followerId: teammate, machines: true });

        const reached = Effect.forEach([target, theirs], (from) =>
          Effect.map(defaultMachinesOf(from), (machines) => machines.map(({ id }) => id).sort()),
        );

        const open = yield* reached;
        yield* makeManagerPrivate(yield* memberDb(owner), managerId);
        const hidden = yield* reached;
        const ran = routedTo(yield* route(theirs, {}));
        yield* makeManagerPublic(yield* memberDb(owner), managerId);

        assert.ok(open.every((ids) => ids.includes(studio)));
        assert.deepEqual(hidden, [[laptop], [laptop]]);
        assert.equal(ran, laptop);
        assert.deepEqual(yield* reached, open);
      }),
  );

  it.effect(
    "an agent's default may be set to a machine of anyone who lets the task's agents use theirs, online or not, each with its platform, and to no machine of a follower whose switch is off",
    () =>
      Effect.gen(function* () {
        const { owner, teammate, taskId, target } = yield* openPeople;
        const laptop = yield* openMachine(owner, "Laptop", false);
        const studio = yield* openMachine(teammate, "Studio", true);
        yield* Database.use((db) =>
          db.update(device).set({ platform: DEVICE_PLATFORM.LINUX }).where(eq(device.id, studio)),
        );
        yield* followTask(yield* memberDb(owner), { taskId, followerId: teammate, machines: true });

        const listed = (yield* defaultMachinesOf(target)).map(({ id, platform, online }) => ({
          id,
          platform,
          online,
        }));

        yield* setFollowerMachines(yield* memberDb(teammate), taskId, false);
        const switchedOff = (yield* defaultMachinesOf(target)).map(({ id }) => id);

        assert.deepEqual(
          [...listed].sort((a, b) => a.id.localeCompare(b.id)),
          [
            { id: laptop, platform: DEVICE_PLATFORM.DARWIN, online: false },
            { id: studio, platform: DEVICE_PLATFORM.LINUX, online: true },
          ].sort((a, b) => a.id.localeCompare(b.id)),
        );
        assert.deepEqual(switchedOff, [laptop]);
      }),
  );
});
