import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { it } from "@effect/vitest";
import {
  MACHINE_COMMAND_KIND,
  type MachineCommand,
  type MachineCommandResult,
} from "@repo/features/machine-command-wire";
import {
  type GitHubLineMetadata,
  MESSAGE_ROLE,
  type MessageRole,
  type SlackLineMetadata,
} from "@repo/wire";
import { eq } from "drizzle-orm";
import { Clock, Effect, Option } from "effect";
import { Database } from "../../core/query.js";
import { agentTable } from "../../schemas/agent.js";
import { user } from "../../schemas/auth.js";
import { device } from "../../schemas/device.js";
import { conversations, messages } from "../../schemas/storage.js";
import { CONVERSATION_KIND, MESSAGE_SENDER, type MessageSender } from "../../storage-vocabulary.js";
import {
  DEVICE_LAYOUT,
  getTestDB,
  joinWorkspace,
  leaveWorkspace,
  openWorkspace,
} from "../../testing/index.js";
import { registerDevice } from "../device-store.js";
import {
  claimMachineCommand,
  claimMachineCommands,
  commandMachinesOf,
  heardFromAnotherAccount,
  machineCommandResult,
  machineCommandsWaiting,
  machineOwnerOf,
  macListeningSince,
  markMachineListening,
  queueMachineCommand,
  settleMachineCommand,
} from "../machine-command-store.js";
import { createTask } from "../task-store.js";

/**
 * The commands an account's agents queue for its Mac, over a real dialect:
 * a command is claimed once and settled once, by its own account alone, a
 * row its call has stopped waiting for is never claimed, a read claims and
 * waits on only the kinds it names, so a row of a kind no read names now
 * is left be, a row queued before kinds were reads as a shell command, and
 * a Mac counts as listening from its last read on. A command queued for a
 * device is claimed by that device alone. The live statement
 * delivers what a Mac following live would claim: the account's unclaimed
 * commands of its kinds and no one else's.
 *
 * Synthetic accounts and commands throughout.
 */

/** The instant the clock reads now, which every command these tests queue is at or after. */
const now = Effect.map(Clock.currentTimeMillis, (millis) => new Date(millis));

const RESULT: MachineCommandResult = {
  exitCode: 0,
  stdout: "main\n",
  stderr: "",
  truncated: false,
  timedOut: false,
};

const openAccounts = Effect.gen(function* () {
  const db = yield* Database;
  const [owner, other] = [`user-${randomUUID()}`, `user-${randomUUID()}`];

  for (const id of [owner, other]) {
    yield* db.insert(user).values({ id, name: "Test User", email: `${id}@app.test` });
  }

  return { owner, other };
});

const command = (timeoutSeconds = 60): MachineCommand => ({
  id: randomUUID(),
  kind: MACHINE_COMMAND_KIND.SHELL,
  command: "git branch --show-current",
  timeoutSeconds,
});

/** Registers a Mac of the account; its id. */
const openDevice = (userId: string, name: string) =>
  Effect.gen(function* () {
    const id = randomUUID();
    yield* registerDevice(userId, { id, name, ...DEVICE_LAYOUT });

    return id;
  });

/** What every Mac's read names: shell alone. */
const SHELL_ONLY = [MACHINE_COMMAND_KIND.SHELL];

it.layer(getTestDB())("the Mac command store", (it) => {
  it.effect(
    "a command is claimed and settled once, by its own account, and its result read by that account alone",
    () =>
      Effect.gen(function* () {
        const { owner, other } = yield* openAccounts;
        const since = yield* now;
        const queued = command();
        yield* queueMachineCommand(owner, queued);

        const claimedByOther = yield* claimMachineCommands(other, since, SHELL_ONLY);
        const settledByOther = yield* settleMachineCommand(other, queued.id, RESULT);
        const settledUnclaimed = yield* settleMachineCommand(owner, queued.id, RESULT);
        const claimed = yield* claimMachineCommands(owner, since, SHELL_ONLY);
        const claimedAgain = yield* claimMachineCommands(owner, since, SHELL_ONLY);
        const settled = yield* settleMachineCommand(owner, queued.id, RESULT);

        const settledAgain = yield* settleMachineCommand(owner, queued.id, {
          ...RESULT,
          exitCode: 1,
        });

        assert.deepEqual(claimedByOther, []);
        assert.equal(settledByOther, false, "another account settles nothing");
        assert.equal(settledUnclaimed, false, "nothing is settled before a Mac claims it");
        assert.deepEqual(claimed, [queued]);
        assert.deepEqual(claimedAgain, [], "a claimed command is not handed out twice");
        assert.equal(settled, true);
        assert.equal(settledAgain, false, "the first result stands");
        assert.deepEqual(yield* machineCommandResult(owner, queued.id), Option.some(RESULT));
        assert.deepEqual(yield* machineCommandResult(other, queued.id), Option.none());
      }),
  );

  it.effect(
    "a command queued for a device is claimed by that device alone, never by another account naming it",
    () =>
      Effect.gen(function* () {
        const { owner, other } = yield* openAccounts;
        const since = yield* now;

        const [laptop, studio, othersMac] = [
          yield* openDevice(owner, "Laptop"),
          yield* openDevice(owner, "Studio"),
          yield* openDevice(other, "Other's Mac"),
        ];

        const queued = command();
        const queuedForStudio = yield* queueMachineCommand(owner, queued, studio);
        const queuedForOthersMac = yield* queueMachineCommand(owner, command(), othersMac);
        const retired = yield* openDevice(owner, "Retired");

        yield* Database.use((db) =>
          db
            .update(device)
            .set({ removedAt: new Date(0) })
            .where(eq(device.id, retired)),
        );

        const queuedForRemoved = yield* queueMachineCommand(owner, command(), retired);

        const byOtherNamingIt = yield* claimMachineCommand(
          other,
          queued.id,
          since,
          SHELL_ONLY,
          studio,
        );

        const byOtherDevice = yield* claimMachineCommands(other, since, SHELL_ONLY, othersMac);
        const byAccountAlone = yield* claimMachineCommands(owner, since, SHELL_ONLY);

        const byAnotherOfTheirs = yield* claimMachineCommand(
          owner,
          queued.id,
          since,
          SHELL_ONLY,
          laptop,
        );

        const waitsForStudio = yield* machineCommandsWaiting(owner, since, SHELL_ONLY, studio);
        const byStudio = yield* claimMachineCommands(owner, since, SHELL_ONLY, studio);

        assert.equal(queuedForStudio, true);
        assert.equal(queuedForOthersMac, false, "nothing is queued for another account's Mac");
        assert.equal(queuedForRemoved, false, "nothing is queued for a removed Mac");
        assert.deepEqual(byOtherNamingIt, Option.none(), "another account claims nothing");
        assert.deepEqual(byOtherDevice, []);
        assert.deepEqual(byAccountAlone, [], "a Mac claiming as the account takes no device's");
        assert.deepEqual(byAnotherOfTheirs, Option.none(), "another Mac of theirs takes none");
        assert.equal(waitsForStudio, true);
        assert.deepEqual(byStudio, [queued]);
      }),
  );

  it.effect(
    "the machines a call may reach are the accounts' own, not removed, the one that listened last first",
    () =>
      Effect.gen(function* () {
        const { owner, other } = yield* openAccounts;

        const [quiet, heard, removed] = [
          yield* openDevice(owner, "Quiet"),
          yield* openDevice(owner, "Heard"),
          yield* openDevice(owner, "Removed"),
        ];

        yield* openDevice(other, "Other's Mac");
        yield* markMachineListening(owner, heard);
        yield* markMachineListening(owner, removed);

        yield* Database.use((db) =>
          db
            .update(device)
            .set({ removedAt: new Date(0) })
            .where(eq(device.id, removed)),
        );

        const machines = yield* commandMachinesOf([owner]);

        assert.deepEqual(
          machines.map((machine) => [machine.id, machine.seenAt === null]),
          [
            [heard, false],
            [quiet, true],
          ],
        );
      }),
  );

  it.effect("a Mac counts as listening from its read on, for its own account alone", () =>
    Effect.gen(function* () {
      const { owner, other } = yield* openAccounts;
      const since = yield* now;

      const before = yield* macListeningSince(owner, since);
      yield* markMachineListening(owner);
      const after = yield* macListeningSince(owner, since);
      const forOther = yield* macListeningSince(other, since);

      assert.equal(before, false);
      assert.equal(after, true);
      assert.equal(forOther, false);
    }),
  );
});

/** A coding agent's conversation under the account, with the agent itself in the workspace given, started on the prompt given or blank, answering both ids. */
const openAgent = (userId: string, organizationId: string, prompt: string | null = null) =>
  Effect.gen(function* () {
    const db = yield* Database;
    const [id, conversationId] = [randomUUID(), randomUUID()];
    const { id: taskId } = yield* createTask(userId, { organizationId, name: "Mac commands" });
    yield* db
      .insert(conversations)
      .values({ id: conversationId, userId, kind: CONVERSATION_KIND.AGENT });
    yield* db.insert(agentTable).values({
      id,
      organizationId,
      userId,
      taskId,
      conversationId,
      prompt,
      model: "anthropic/claude-opus-5.5",
      effort: "high",
      repository: "acme/api",
      idempotencyKey: randomUUID(),
    });

    return { id, conversationId };
  });

/** A worker's conversation delegated from the one given, under the same account. */
const openWorker = (userId: string, parentConversationId: string) =>
  Effect.gen(function* () {
    const db = yield* Database;
    const id = randomUUID();
    yield* db.insert(conversations).values({
      id,
      userId,
      kind: CONVERSATION_KIND.CHILD,
      parentConversationId,
    });

    return id;
  });

/**
 * One line sent into the conversation, as the writer keeps a developer's or
 * an agent's line to a coding agent, with the metadata given; with no
 * sender, as a line was kept before senders were, or as the model's own
 * reply is.
 */
const sendLine = (
  owner: string,
  conversationId: string,
  seq: number,
  sender?: {
    readonly kind: MessageSender;
    readonly userId?: string;
    readonly agentId?: string;
  },
  role: MessageRole = MESSAGE_ROLE.USER,
  metadata?: GitHubLineMetadata | SlackLineMetadata,
) =>
  Effect.gen(function* () {
    const db = yield* Database;
    yield* db.insert(messages).values({
      userId: owner,
      conversationId,
      seq,
      clientId: randomUUID(),
      role,
      parts: [],
      placedAt: yield* now,
      sender: sender?.kind ?? null,
      senderUserId: sender?.userId ?? null,
      senderAgentId: sender?.agentId ?? null,
      metadata: metadata ?? null,
    });
  });

it.layer(getTestDB())("who has put words into an agent's conversation", (it) => {
  const people = Effect.gen(function* () {
    const { owner: starter, other: teammate } = yield* openAccounts;
    const workspace = yield* openWorkspace(starter);

    return { starter, teammate, workspace };
  });

  it.effect(
    "only the starter, their own agents, and the service's wakes leave it the starter's",
    () =>
      Effect.gen(function* () {
        const { starter, workspace } = yield* people;
        const agent = yield* openAgent(starter, workspace);
        const own = yield* openAgent(starter, workspace);
        yield* sendLine(starter, agent.conversationId, 1, {
          kind: MESSAGE_SENDER.MEMBER,
          userId: starter,
        });
        yield* sendLine(starter, agent.conversationId, 2, {
          kind: MESSAGE_SENDER.AGENT,
          agentId: own.id,
        });
        yield* sendLine(starter, agent.conversationId, 3, { kind: MESSAGE_SENDER.APP });
        const target = { userId: starter, conversationId: agent.conversationId };
        assert.equal(yield* heardFromAnotherAccount(target), false);
      }),
  );

  it.effect("a teammate's line, or a line from their agent, counts as another account's", () =>
    Effect.gen(function* () {
      const { starter, teammate, workspace } = yield* people;
      const messaged = yield* openAgent(starter, workspace);
      yield* sendLine(starter, messaged.conversationId, 1, {
        kind: MESSAGE_SENDER.MEMBER,
        userId: teammate,
      });
      const theirs = yield* openAgent(teammate, workspace);
      const reached = yield* openAgent(starter, workspace);
      yield* sendLine(starter, reached.conversationId, 1, {
        kind: MESSAGE_SENDER.AGENT,
        agentId: theirs.id,
      });

      for (const { conversationId } of [messaged, reached]) {
        assert.equal(yield* heardFromAnotherAccount({ userId: starter, conversationId }), true);
      }
    }),
  );

  it.effect(
    "an agent's commands go to its task's assignee's Mac, whoever has written to it, and to its starter's where no one is assigned or the assignee left",
    () =>
      Effect.gen(function* () {
        const { starter, teammate, workspace } = yield* people;
        yield* joinWorkspace(workspace, teammate);
        const db = yield* Database;
        const agent = yield* openAgent(starter, workspace);
        const target = { userId: starter, conversationId: agent.conversationId };
        assert.equal(yield* machineOwnerOf(target), starter, "no one assigned");

        const handed = yield* createTask(starter, {
          organizationId: workspace,
          assigneeId: teammate,
        });

        yield* db.update(agentTable).set({ taskId: handed.id }).where(eq(agentTable.id, agent.id));
        yield* sendLine(starter, agent.conversationId, 1, {
          kind: MESSAGE_SENDER.MEMBER,
          userId: starter,
        });
        const worker = yield* openWorker(starter, agent.conversationId);
        assert.equal(yield* machineOwnerOf(target), teammate, "handed to a teammate");
        assert.equal(
          yield* machineOwnerOf({ userId: starter, conversationId: worker }),
          teammate,
          "its worker's too",
        );
        yield* leaveWorkspace(workspace, teammate);
        assert.equal(yield* machineOwnerOf(target), starter, "an assignee who left hands it back");
      }),
  );

  it.effect("a line whose sender is gone counts as another account's", () =>
    Effect.gen(function* () {
      const { starter, workspace } = yield* people;
      const agent = yield* openAgent(starter, workspace);
      yield* sendLine(starter, agent.conversationId, 1, { kind: MESSAGE_SENDER.MEMBER });
      yield* sendLine(starter, agent.conversationId, 2, {
        kind: MESSAGE_SENDER.AGENT,
        agentId: randomUUID(),
      });
      const target = { userId: starter, conversationId: agent.conversationId };
      assert.equal(yield* heardFromAnotherAccount(target), true);
    }),
  );

  it.effect("an account reads nothing of a conversation that is not its own", () =>
    Effect.gen(function* () {
      const { starter, teammate, workspace } = yield* people;
      const agent = yield* openAgent(starter, workspace);
      yield* sendLine(starter, agent.conversationId, 1, {
        kind: MESSAGE_SENDER.MEMBER,
        userId: teammate,
      });
      const target = { userId: teammate, conversationId: agent.conversationId };
      assert.equal(yield* heardFromAnotherAccount(target), false);
    }),
  );
});
