import {
  AUTOMATION_FIRING,
  AUTOMATION_RUN_STATUS,
  FIRING_HANDS_OUTSIDE_WORDS,
} from "@repo/features/automation-wire";
import { DEVICE_PLATFORM, type DevicePlatform } from "@repo/features/device-agent-wire";
import {
  MACHINE_COMMAND_KIND,
  MACHINE_COMMAND_MODE,
  type MachineCommand,
  type MachineCommandKind,
  type MachineCommandMode,
  type MachineCommandResult,
  machineCommandOfStored,
  machineCommandResultSchema,
  storedMachineCommandText,
} from "@repo/features/machine-command-wire";
import { MESSAGE_CHANNEL, MESSAGE_ROLE } from "@repo/wire";
import {
  and,
  asc,
  desc,
  eq,
  exists,
  gte,
  inArray,
  isNotNull,
  isNull,
  lt,
  ne,
  notLike,
  or,
  type SQL,
  sql,
} from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import { DateTime, Effect, Option, Schema } from "effect";
import { SqlSchema } from "effect/sql";
import { Database, queryBuilder } from "../core/query.js";
import { agentTable } from "../schemas/agent.js";
import { member, user } from "../schemas/auth.js";
import { automationRun } from "../schemas/automation.js";
import { device } from "../schemas/device.js";
import {
  machineCommand,
  machineCommandDeviceListener,
  machineCommandListener,
} from "../schemas/machine-command.js";
import { conversations, messages, standingLine } from "../schemas/storage.js";
import { task } from "../schemas/task.js";
import { MESSAGE_SENDER, messageSenderSchema } from "../storage-vocabulary.js";
import { InstantColumnSchema } from "./columns.js";
import { armCommandsAway, isDefaultMachine } from "./device-store.js";
import type { TaskStoreEffect } from "./task-store.js";
import type { ConversationTarget } from "./writer.js";

const CommandKeySchema = Schema.Struct({ userId: Schema.String, id: Schema.String });

const KindSchema = Schema.Literals(Object.values(MACHINE_COMMAND_KIND));

const KindsSchema = Schema.Array(KindSchema);

const ClaimingDeviceSchema = Schema.NullOr(Schema.String);

const ClaimedSchema = Schema.Struct({
  id: Schema.String,
  kind: KindSchema,
  command: Schema.String,
  timeoutSeconds: Schema.Number,
});

const upsertListener = SqlSchema.void({
  Request: Schema.Struct({ userId: Schema.String, now: Schema.Date }),
  execute: ({ userId, now }) =>
    Database.use((db) =>
      db
        .insert(machineCommandListener)
        .values({ userId, seenAt: now })
        .onConflictDoUpdate({ target: machineCommandListener.userId, set: { seenAt: now } }),
    ),
});

const upsertDeviceListener = SqlSchema.findAll({
  Request: Schema.Struct({ userId: Schema.String, deviceId: Schema.String, now: Schema.Date }),
  Result: Schema.Struct({ inserted: Schema.Boolean }),
  execute: ({ userId, deviceId, now }) =>
    Database.use((db) =>
      db
        .insert(machineCommandDeviceListener)
        .select((qb) =>
          qb
            .select({
              deviceId: sql<string>`${device.id}`.as("device_id"),
              seenAt: sql<Date>`${now}::timestamptz`.as("seen_at"),
            })
            .from(device)
            .where(and(eq(device.id, deviceId), eq(device.userId, userId))),
        )
        .onConflictDoUpdate({
          target: machineCommandDeviceListener.deviceId,
          set: { seenAt: now },
        })
        // Note that `xmax` is zero only on a row the statement inserted rather than updated.
        .returning({ inserted: sql<boolean>`(${machineCommandDeviceListener}.xmax = 0)` }),
    ),
});

const clearCommandsAway = SqlSchema.findAll({
  Request: Schema.Struct({ userId: Schema.String, deviceId: Schema.String }),
  Result: Schema.Struct({ id: Schema.String }),
  execute: ({ userId, deviceId }) =>
    Database.use((db) =>
      db
        .update(device)
        .set({ commandsAwayAt: null })
        .where(
          and(eq(device.id, deviceId), eq(device.userId, userId), isNotNull(device.commandsAwayAt)),
        )
        .returning({ id: device.id }),
    ),
});

const findListener = SqlSchema.findOneOption({
  Request: Schema.Struct({ userId: Schema.String, since: Schema.Date }),
  Result: Schema.Struct({ userId: Schema.String }),
  execute: ({ userId, since }) =>
    Database.use((db) =>
      db
        .select({ userId: machineCommandListener.userId })
        .from(machineCommandListener)
        .where(
          and(eq(machineCommandListener.userId, userId), gte(machineCommandListener.seenAt, since)),
        ),
    ),
});

const QueuedRowSchema = Schema.Struct({
  id: Schema.String,
  userId: Schema.String,
  kind: KindSchema,
  command: Schema.String,
  timeoutSeconds: Schema.Number,
  agentId: Schema.NullOr(Schema.String),
  now: Schema.Date,
});

const insertCommand = SqlSchema.void({
  Request: QueuedRowSchema,
  execute: (row) =>
    Database.use((db) =>
      db.insert(machineCommand).values({
        id: row.id,
        userId: row.userId,
        kind: row.kind,
        command: row.command,
        timeoutSeconds: row.timeoutSeconds,
        agentId: row.agentId,
        queuedAt: row.now,
      }),
    ),
});

const insertDeviceCommand = SqlSchema.findAll({
  Request: Schema.Struct({ ...QueuedRowSchema.fields, deviceId: Schema.String }),
  Result: Schema.Struct({ id: Schema.String }),
  execute: (row) =>
    Database.use((db) =>
      db
        .insert(machineCommand)
        .select((qb) =>
          qb
            .select({
              id: sql<string>`${row.id}::uuid`.as("id"),
              userId: sql<string>`${device.userId}`.as("user_id"),
              deviceId: sql<string>`${device.id}`.as("device_id"),
              kind: sql<MachineCommandKind>`${row.kind}`.as("kind"),
              command: sql<string>`${row.command}::text`.as("command"),
              timeoutSeconds: sql<number>`${row.timeoutSeconds}::integer`.as("timeout_seconds"),
              agentId: sql<string | null>`${row.agentId}::uuid`.as("agent_id"),
              queuedAt: sql<Date>`${row.now}::timestamptz`.as("queued_at"),
            })
            .from(device)
            .where(
              and(
                eq(device.id, row.deviceId),
                eq(device.userId, row.userId),
                isNull(device.removedAt),
              ),
            ),
        )
        .returning({ id: machineCommand.id }),
    ),
});

function waiting(
  userId: string,
  deviceId: string | null,
  queuedSince: Date,
  kinds: readonly MachineCommandKind[],
): SQL | undefined {
  return and(
    eq(machineCommand.userId, userId),
    deviceId === null
      ? isNull(machineCommand.deviceId)
      : or(isNull(machineCommand.deviceId), eq(machineCommand.deviceId, deviceId)),
    inArray(machineCommand.kind, kinds),
    isNull(machineCommand.claimedAt),
    gte(machineCommand.queuedAt, queuedSince),
  );
}

const claimWaiting = SqlSchema.findAll({
  Request: Schema.Struct({
    userId: Schema.String,
    deviceId: ClaimingDeviceSchema,
    queuedSince: Schema.Date,
    kinds: KindsSchema,
    now: Schema.Date,
  }),
  Result: ClaimedSchema,
  execute: ({ userId, deviceId, queuedSince, kinds, now }) =>
    Database.use((db) =>
      db
        .update(machineCommand)
        .set({ claimedAt: now })
        .where(waiting(userId, deviceId, queuedSince, kinds))
        .returning({
          id: machineCommand.id,
          kind: machineCommand.kind,
          command: machineCommand.command,
          timeoutSeconds: machineCommand.timeoutSeconds,
        }),
    ),
});

const claimOne = SqlSchema.findOneOption({
  Request: Schema.Struct({
    ...CommandKeySchema.fields,
    deviceId: ClaimingDeviceSchema,
    queuedSince: Schema.Date,
    kinds: KindsSchema,
    now: Schema.Date,
  }),
  Result: ClaimedSchema,
  execute: ({ userId, id, deviceId, queuedSince, kinds, now }) =>
    Database.use((db) =>
      db
        .update(machineCommand)
        .set({ claimedAt: now })
        .where(and(eq(machineCommand.id, id), waiting(userId, deviceId, queuedSince, kinds)))
        .returning({
          id: machineCommand.id,
          kind: machineCommand.kind,
          command: machineCommand.command,
          timeoutSeconds: machineCommand.timeoutSeconds,
        }),
    ),
});

const findWaiting = SqlSchema.findAll({
  Request: Schema.Struct({
    userId: Schema.String,
    deviceId: ClaimingDeviceSchema,
    queuedSince: Schema.Date,
    kinds: KindsSchema,
  }),
  Result: Schema.Struct({ id: Schema.String }),
  execute: ({ userId, deviceId, queuedSince, kinds }) =>
    Database.use((db) =>
      db
        .select({ id: machineCommand.id })
        .from(machineCommand)
        .where(waiting(userId, deviceId, queuedSince, kinds))
        .orderBy(asc(machineCommand.queuedAt)),
    ),
});

const writeResult = SqlSchema.findAll({
  Request: Schema.Struct({ ...CommandKeySchema.fields, result: machineCommandResultSchema }),
  Result: Schema.Struct({ id: Schema.String }),
  execute: ({ userId, id, result }) =>
    Database.use((db) =>
      db
        .update(machineCommand)
        .set({ result })
        .where(
          and(
            eq(machineCommand.id, id),
            eq(machineCommand.userId, userId),
            isNotNull(machineCommand.claimedAt),
            isNull(machineCommand.result),
          ),
        )
        .returning({ id: machineCommand.id }),
    ),
});

const writeRecording = SqlSchema.findAll({
  Request: Schema.Struct({ ...CommandKeySchema.fields, recording: Schema.Uint8Array }),
  Result: Schema.Struct({ id: Schema.String }),
  execute: ({ userId, id, recording }) =>
    Database.use((db) =>
      db
        .update(machineCommand)
        .set({ recording })
        .where(
          and(
            eq(machineCommand.id, id),
            eq(machineCommand.userId, userId),
            eq(machineCommand.kind, MACHINE_COMMAND_KIND.COMPUTER),
            isNotNull(machineCommand.claimedAt),
            isNull(machineCommand.result),
          ),
        )
        .returning({ id: machineCommand.id }),
    ),
});

const findRecording = SqlSchema.findOneOption({
  Request: CommandKeySchema,
  Result: Schema.Struct({ recording: Schema.Uint8Array }),
  execute: ({ userId, id }) =>
    Database.use((db) =>
      db
        .select({ recording: machineCommand.recording })
        .from(machineCommand)
        .where(
          and(
            eq(machineCommand.id, id),
            eq(machineCommand.userId, userId),
            isNotNull(machineCommand.recording),
          ),
        ),
    ),
});

const findResult = SqlSchema.findOneOption({
  Request: CommandKeySchema,
  Result: Schema.Struct({ result: machineCommandResultSchema }),
  execute: ({ userId, id }) =>
    Database.use((db) =>
      db
        .select({ result: machineCommand.result })
        .from(machineCommand)
        .where(
          and(
            eq(machineCommand.id, id),
            eq(machineCommand.userId, userId),
            isNotNull(machineCommand.result),
          ),
        ),
    ),
});

const parent = alias(conversations, "parent");

const sendingAgent = alias(agentTable, "sending_agent");

const earlierLine = alias(messages, "earlier_line");

const startedAgent = alias(agentTable, "started_agent");

const OUTSIDE_FIRINGS = Object.values(AUTOMATION_FIRING).filter(
  (kind) => FIRING_HANDS_OUTSIDE_WORDS[kind],
);

const STARTED_ON_OUTSIDE_WORDS = inArray(
  sql<string | null>`${startedAgent.automationOrigin} -> 'firing' ->> 'kind'`,
  OUTSIDE_FIRINGS,
);

const HANDED_OUTSIDE_RUN = exists(
  queryBuilder
    .select({ id: automationRun.id })
    .from(automationRun)
    .where(
      and(
        or(
          eq(automationRun.claimedAgentId, startedAgent.id),
          eq(automationRun.agentId, startedAgent.id),
        ),
        eq(automationRun.status, AUTOMATION_RUN_STATUS.STARTED),
        inArray(sql<string>`${automationRun.firing} ->> 'kind'`, OUTSIDE_FIRINGS),
      ),
    ),
);

const LINE_OUTSIDE_WORDS = sql<string | null>`${messages.metadata} ->> 'outside_words'`;

const LINE_CHANNEL = sql<string | null>`${messages.metadata} ->> 'channel'`;

const APP_LOGINS = "%[bot]";

const GITHUB_LINE_HAS_PERSONS_WORDS = and(
  or(
    isNotNull(sql`${messages.metadata} ->> 'words'`),
    isNotNull(sql`${messages.metadata} -> 'comments'`),
  ),
  notLike(sql<string>`${messages.metadata} ->> 'by'`, APP_LOGINS),
);

const ForeignLineSchema = Schema.Struct({
  sender: Schema.NullOr(messageSenderSchema),
  createdAt: InstantColumnSchema,
  shown: Schema.Boolean,
});

const findForeignLine = SqlSchema.findOneOption({
  Request: Schema.Struct({ userId: Schema.String, conversationId: Schema.String }),
  Result: ForeignLineSchema,
  execute: ({ userId, conversationId }) =>
    Database.use((db) =>
      db
        .select({
          sender: messages.sender,
          createdAt: messages.createdAt,
          shown: sql<boolean>`${standingLine(messages)}`,
        })
        .from(conversations)
        .leftJoin(parent, eq(parent.id, conversations.parentConversationId))
        .innerJoin(
          messages,
          eq(messages.conversationId, sql`coalesce(${parent.id}, ${conversations.id})`),
        )
        .leftJoin(sendingAgent, eq(sendingAgent.id, messages.senderAgentId))
        .leftJoin(
          startedAgent,
          eq(startedAgent.conversationId, sql`coalesce(${parent.id}, ${conversations.id})`),
        )
        .where(
          and(
            eq(conversations.id, conversationId),
            eq(conversations.userId, userId),
            or(
              and(
                eq(messages.sender, MESSAGE_SENDER.MEMBER),
                or(isNull(messages.senderUserId), ne(messages.senderUserId, userId)),
              ),
              and(
                eq(messages.sender, MESSAGE_SENDER.AGENT),
                or(isNull(sendingAgent.userId), ne(sendingAgent.userId, userId)),
              ),
              and(
                eq(messages.sender, MESSAGE_SENDER.AUTOMATION),
                or(
                  eq(LINE_OUTSIDE_WORDS, "true"),
                  and(isNull(LINE_OUTSIDE_WORDS), or(STARTED_ON_OUTSIDE_WORDS, HANDED_OUTSIDE_RUN)),
                ),
              ),
              and(
                eq(messages.sender, MESSAGE_SENDER.MEMBER),
                eq(LINE_CHANNEL, MESSAGE_CHANNEL.SLACK),
                eq(LINE_OUTSIDE_WORDS, "true"),
              ),
              and(
                eq(messages.sender, MESSAGE_SENDER.GITHUB),
                or(
                  eq(LINE_OUTSIDE_WORDS, "true"),
                  and(isNull(LINE_OUTSIDE_WORDS), GITHUB_LINE_HAS_PERSONS_WORDS),
                ),
              ),
              and(
                eq(messages.role, MESSAGE_ROLE.USER),
                isNull(messages.sender),
                or(
                  and(isNull(startedAgent.prompt), isNull(startedAgent.descriptionSnapshot)),
                  STARTED_ON_OUTSIDE_WORDS,
                  exists(
                    db
                      .select({ seq: earlierLine.seq })
                      .from(earlierLine)
                      .where(
                        and(
                          eq(earlierLine.conversationId, messages.conversationId),
                          eq(earlierLine.role, MESSAGE_ROLE.USER),
                          lt(earlierLine.seq, messages.seq),
                        ),
                      ),
                  ),
                ),
              ),
            ),
          ),
        )
        .orderBy(asc(messages.seq))
        .limit(1),
    ),
});

const findNewestWriter = SqlSchema.findOneOption({
  Request: Schema.Struct({ userId: Schema.String, conversationId: Schema.String }),
  Result: Schema.Struct({ foreign: Schema.Boolean }),
  execute: ({ userId, conversationId }) =>
    Database.use((db) =>
      db
        .select({
          foreign: sql<boolean>`${or(
            and(
              eq(messages.sender, MESSAGE_SENDER.MEMBER),
              or(isNull(messages.senderUserId), ne(messages.senderUserId, userId)),
            ),
            and(
              eq(messages.sender, MESSAGE_SENDER.AGENT),
              or(isNull(sendingAgent.userId), ne(sendingAgent.userId, userId)),
            ),
          )}`,
        })
        .from(conversations)
        .leftJoin(parent, eq(parent.id, conversations.parentConversationId))
        .innerJoin(
          messages,
          eq(messages.conversationId, sql`coalesce(${parent.id}, ${conversations.id})`),
        )
        .leftJoin(sendingAgent, eq(sendingAgent.id, messages.senderAgentId))
        .where(
          and(
            eq(conversations.id, conversationId),
            eq(conversations.userId, userId),
            inArray(messages.sender, [MESSAGE_SENDER.MEMBER, MESSAGE_SENDER.AGENT]),
          ),
        )
        .orderBy(desc(messages.seq))
        .limit(1),
    ),
});

export function ledByAnotherAccount(target: ConversationTarget): TaskStoreEffect<boolean> {
  return Effect.map(
    findNewestWriter(target),
    Option.match({ onNone: () => false, onSome: (newest) => newest.foreign }),
  );
}

const ownAgent = alias(agentTable, "own_agent");

const findMacOwner = SqlSchema.findOneOption({
  Request: Schema.Struct({ userId: Schema.String, conversationId: Schema.String }),
  Result: Schema.Struct({
    userId: Schema.String,
    taskId: Schema.NullOr(Schema.String),
    managerId: Schema.NullOr(Schema.String),
    workspaceId: Schema.NullOr(Schema.String),
    targetDeviceId: Schema.NullOr(Schema.String),
    deviceId: Schema.NullOr(Schema.String),
    starterId: Schema.String,
  }),
  execute: ({ userId, conversationId }) =>
    Database.use((db) =>
      db
        .select({
          userId: sql<string>`coalesce(${member.userId}, ${ownAgent.userId})`,
          taskId: task.id,
          managerId: sql<
            string | null
          >`case when ${ownAgent.taskId} is null then ${ownAgent.id} end`,
          workspaceId: task.organizationId,
          targetDeviceId: ownAgent.targetDeviceId,
          deviceId: ownAgent.deviceId,
          starterId: ownAgent.userId,
        })
        .from(conversations)
        .leftJoin(parent, eq(parent.id, conversations.parentConversationId))
        .innerJoin(
          ownAgent,
          eq(ownAgent.conversationId, sql`coalesce(${parent.id}, ${conversations.id})`),
        )
        .leftJoin(task, eq(task.id, ownAgent.taskId))
        .leftJoin(
          member,
          and(eq(member.organizationId, task.organizationId), eq(member.userId, task.assigneeId)),
        )
        .where(and(eq(conversations.id, conversationId), eq(conversations.userId, userId)))
        .limit(1),
    ),
});

const findCommandMachines = SqlSchema.findAll({
  Request: Schema.Struct({ userIds: Schema.Array(Schema.String) }),
  Result: Schema.Struct({
    id: Schema.String,
    name: Schema.String,
    platform: Schema.Literals(Object.values(DEVICE_PLATFORM)),
    userId: Schema.String,
    ownerName: Schema.String,
    commandMode: Schema.NullOr(Schema.Literals(Object.values(MACHINE_COMMAND_MODE))),
    computerUse: Schema.NullOr(Schema.Boolean),
    isDefault: Schema.Boolean,
    seenAt: Schema.NullOr(InstantColumnSchema),
  }),
  execute: ({ userIds }) =>
    Database.use((db) =>
      db
        .select({
          id: device.id,
          name: device.name,
          platform: device.platform,
          userId: device.userId,
          ownerName: user.name,
          commandMode: device.commandMode,
          computerUse: device.computerUse,
          isDefault: isDefaultMachine,
          seenAt: machineCommandDeviceListener.seenAt,
        })
        .from(device)
        .innerJoin(user, eq(user.id, device.userId))
        .leftJoin(
          machineCommandDeviceListener,
          eq(machineCommandDeviceListener.deviceId, device.id),
        )
        .where(and(inArray(device.userId, [...userIds]), isNull(device.removedAt)))
        .orderBy(sql`${machineCommandDeviceListener.seenAt} desc nulls last`, asc(device.name)),
    ),
});

const deleteCommand = SqlSchema.void({
  Request: CommandKeySchema,
  execute: ({ userId, id }) =>
    Database.use((db) =>
      db
        .delete(machineCommand)
        .where(and(eq(machineCommand.id, id), eq(machineCommand.userId, userId))),
    ),
});

export function markMachineListening(userId: string, deviceId?: string): TaskStoreEffect<void> {
  return Effect.flatMap(DateTime.nowAsDate, (now) =>
    Effect.andThen(
      upsertListener({ userId, now }),
      deviceId === undefined
        ? Effect.void
        : Effect.gen(function* () {
            const [listener] = yield* upsertDeviceListener({ userId, deviceId, now });
            const cleared = yield* clearCommandsAway({ userId, deviceId });

            // Note that only a first listen, or one that brings the listener back from away, arms its timer.
            if (listener?.inserted === true || cleared.length > 0) {
              yield* armCommandsAway(deviceId, now);
            }
          }),
    ),
  );
}

export function macListeningSince(userId: string, since: Date): TaskStoreEffect<boolean> {
  return Effect.map(findListener({ userId, since }), Option.isSome);
}

export function heardFromAnotherAccount(target: ConversationTarget): TaskStoreEffect<boolean> {
  return Effect.map(findForeignLine(target), Option.isSome);
}

export function machineOwnerOf(target: ConversationTarget): TaskStoreEffect<string> {
  return Effect.map(machineRoutingOf(target), (routing) => routing.userId);
}

export interface MachineRouting {
  readonly userId: string;
  readonly taskId: string | null;
  readonly managerId: string | null;
  readonly workspaceId: string | null;
  readonly targetDeviceId: string | null;
  readonly deviceId: string | null;
  readonly starterId: string | null;
}

export function machineRoutingOf(target: ConversationTarget): TaskStoreEffect<MachineRouting> {
  return Effect.map(
    findMacOwner(target),
    Option.getOrElse(() => ({
      userId: target.userId,
      taskId: null,
      managerId: null,
      workspaceId: null,
      targetDeviceId: null,
      deviceId: null,
      starterId: null,
    })),
  );
}

export interface CommandMachine {
  readonly id: string;
  readonly name: string;
  readonly platform: DevicePlatform;
  readonly userId: string;
  readonly ownerName: string;
  readonly commandMode: MachineCommandMode | null;
  readonly computerUse: boolean | null;
  readonly isDefault: boolean;
  readonly seenAt: Date | null;
}

export function commandMachinesOf(
  userIds: readonly string[],
): TaskStoreEffect<readonly CommandMachine[]> {
  return userIds.length === 0 ? Effect.succeed([]) : findCommandMachines({ userIds });
}

export function queueMachineCommand(
  userId: string,
  queued: MachineCommand,
  deviceId?: string,
  agentId?: string,
): TaskStoreEffect<boolean> {
  return Effect.flatMap(DateTime.nowAsDate, (now) => {
    const row = {
      id: queued.id,
      userId,
      kind: queued.kind,
      command: storedMachineCommandText(queued),
      timeoutSeconds: queued.timeoutSeconds,
      agentId: agentId ?? null,
      now,
    };

    return deviceId === undefined
      ? Effect.as(insertCommand(row), true)
      : Effect.map(insertDeviceCommand({ ...row, deviceId }), (rows) => rows.length > 0);
  });
}

export function machineCommandsWaiting(
  userId: string,
  queuedSince: Date,
  kinds: readonly MachineCommandKind[],
  deviceId?: string,
): TaskStoreEffect<boolean> {
  return Effect.map(
    findWaiting({ userId, deviceId: deviceId ?? null, queuedSince, kinds }),
    (rows) => rows.length > 0,
  );
}

export function claimMachineCommands(
  userId: string,
  queuedSince: Date,
  kinds: readonly MachineCommandKind[],
  deviceId?: string,
): TaskStoreEffect<readonly MachineCommand[]> {
  return Effect.flatMap(DateTime.nowAsDate, (now) =>
    Effect.map(
      claimWaiting({ userId, deviceId: deviceId ?? null, queuedSince, kinds, now }),
      (rows) =>
        rows.flatMap((row) => {
          const command = machineCommandOfStored(row);

          return command === undefined ? [] : [command];
        }),
    ),
  );
}

export function claimMachineCommand(
  userId: string,
  id: string,
  queuedSince: Date,
  kinds: readonly MachineCommandKind[],
  deviceId?: string,
): TaskStoreEffect<Option.Option<MachineCommand>> {
  return Effect.flatMap(DateTime.nowAsDate, (now) =>
    Effect.map(
      claimOne({ userId, id, deviceId: deviceId ?? null, queuedSince, kinds, now }),
      Option.flatMap((row) => Option.fromUndefinedOr(machineCommandOfStored(row))),
    ),
  );
}

export function settleMachineCommand(
  userId: string,
  id: string,
  result: MachineCommandResult,
): TaskStoreEffect<boolean> {
  return Effect.map(writeResult({ userId, id, result }), (rows) => rows.length > 0);
}

export function keepMachineCommandRecording(
  userId: string,
  id: string,
  recording: Uint8Array,
): TaskStoreEffect<boolean> {
  return Effect.map(writeRecording({ userId, id, recording }), (rows) => rows.length > 0);
}

export function machineCommandRecording(
  userId: string,
  id: string,
): TaskStoreEffect<Option.Option<Uint8Array>> {
  return Effect.map(
    findRecording({ userId, id }),
    Option.map(({ recording }) => recording),
  );
}

export function machineCommandResult(
  userId: string,
  id: string,
): TaskStoreEffect<Option.Option<MachineCommandResult>> {
  return Effect.map(
    findResult({ userId, id }),
    Option.map(({ result }) => result),
  );
}

export function withdrawMachineCommand(userId: string, id: string): TaskStoreEffect<void> {
  return deleteCommand({ userId, id });
}
