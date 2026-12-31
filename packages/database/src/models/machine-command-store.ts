import { AGENT_MACHINE, type AgentMachineKind } from "@repo/features/agent-wire";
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
  type MachineUsage,
  machineCommandOfStored,
  machineCommandResultSchema,
  storedMachineCommandText,
} from "@repo/features/machine-command-wire";
import { MESSAGE_CHANNEL, MESSAGE_ROLE } from "@repo/wire";
import {
  and,
  asc,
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
import { MemberDatabaseSchema } from "../core/member-database.js";
import { Database, queryBuilder } from "../core/query.js";
import type { MemberDatabase } from "../core/scoped-db.js";
import { agentTable } from "../schemas/agent.js";
import { member, user } from "../schemas/auth.js";
import { automationRun } from "../schemas/automation.js";
import { COMMAND_FAMILY, type CommandFamily, commandTable } from "../schemas/command.js";
import { device } from "../schemas/device.js";
import {
  machineCommandDeviceListener,
  machineCommandListener,
} from "../schemas/machine-command.js";
import { conversations, messages } from "../schemas/storage.js";
import { task } from "../schemas/task.js";
import { MESSAGE_SENDER } from "../storage-vocabulary.js";
import { attachmentBlobPurgeNudged } from "./attachment-blob-tombstones.js";
import { InstantColumnSchema } from "./columns.js";
import { armCommandsAway, isDefaultMachine } from "./device-store.js";
import type { TaskStoreEffect } from "./task-store.js";
import { firstTaskReader, taskReadableBy } from "./workspace-store.js";
import type { ConversationTarget } from "./writer.js";

const CommandKeySchema = Schema.Struct({ userId: Schema.String, id: Schema.String });

const OwnCommandKeySchema = Schema.Struct({ db: MemberDatabaseSchema, id: Schema.String });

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
  Request: Schema.Struct({
    db: MemberDatabaseSchema,
    deviceId: Schema.String,
    now: Schema.Date,
    cpuPercent: Schema.NullOr(Schema.Number),
    memoryPercent: Schema.NullOr(Schema.Number),
  }),
  Result: Schema.Struct({ inserted: Schema.Boolean }),
  execute: ({ db, deviceId, now, cpuPercent, memoryPercent }) =>
    Database.use((all) =>
      all
        .insert(machineCommandDeviceListener)
        .select(
          db.selectOwnDevices(
            {
              deviceId: sql<string>`${device.id}`.as("device_id"),
              seenAt: sql<Date>`${now}::timestamptz`.as("seen_at"),
              cpuPercent: sql<number | null>`${cpuPercent}::integer`.as("cpu_percent"),
              memoryPercent: sql<number | null>`${memoryPercent}::integer`.as("memory_percent"),
            },
            eq(device.id, deviceId),
          ),
        )
        .onConflictDoUpdate({
          target: machineCommandDeviceListener.deviceId,
          set: { seenAt: now, cpuPercent, memoryPercent },
        })
        .returning({ inserted: sql<boolean>`(${machineCommandDeviceListener}.xmax = 0)` }),
    ),
});

const clearCommandsAway = SqlSchema.findAll({
  Request: Schema.Struct({ db: MemberDatabaseSchema, deviceId: Schema.String }),
  Result: Schema.Struct({ id: Schema.String }),
  execute: ({ db, deviceId }) =>
    db
      .updateOwnDevices(
        { commandsAwayAt: null },
        and(eq(device.id, deviceId), isNotNull(device.commandsAwayAt)),
      )
      .returning({ id: device.id }),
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

const IS_COMMAND = eq(commandTable.family, COMMAND_FAMILY.MACHINE_COMMAND);

const workspaceOf = (agentId: string | null) =>
  sql<
    string | null
  >`(select ${agentTable.organizationId} from ${agentTable} where ${agentTable.id} = ${agentId}::uuid)`;

const insertCommand = SqlSchema.void({
  Request: QueuedRowSchema,
  execute: (row) =>
    Database.use((db) =>
      db.insert(commandTable).values({
        id: row.id,
        family: COMMAND_FAMILY.MACHINE_COMMAND,
        organizationId: workspaceOf(row.agentId),
        userId: row.userId,
        kind: row.kind,
        command: row.command,
        timeoutSeconds: row.timeoutSeconds,
        agentId: row.agentId,
        createdAt: row.now,
      }),
    ),
});

const insertDeviceCommand = SqlSchema.findAll({
  Request: Schema.Struct({ ...QueuedRowSchema.fields, deviceId: Schema.String }),
  Result: Schema.Struct({ id: Schema.String }),
  execute: (row) =>
    Database.use((db) =>
      db
        .insert(commandTable)
        .select((qb) =>
          qb
            .select({
              id: sql<string>`${row.id}::uuid`.as("id"),
              family: sql<CommandFamily>`${COMMAND_FAMILY.MACHINE_COMMAND}`.as("family"),
              organizationId: workspaceOf(row.agentId).as("organization_id"),
              userId: sql<string>`${device.userId}`.as("user_id"),
              deviceId: sql<string>`${device.id}`.as("device_id"),
              kind: sql<MachineCommandKind>`${row.kind}`.as("kind"),
              command: sql<string>`${row.command}::text`.as("command"),
              timeoutSeconds: sql<number>`${row.timeoutSeconds}::integer`.as("timeout_seconds"),
              agentId: sql<string | null>`${row.agentId}::uuid`.as("agent_id"),
              createdAt: sql<Date>`${row.now}::timestamptz`.as("created_at"),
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
        .returning({ id: commandTable.id }),
    ),
});

function waiting(
  deviceId: string | null,
  queuedSince: Date,
  kinds: readonly MachineCommandKind[],
): SQL | undefined {
  return and(
    deviceId === null
      ? isNull(commandTable.deviceId)
      : or(isNull(commandTable.deviceId), eq(commandTable.deviceId, deviceId)),
    inArray(commandTable.kind, kinds),
    isNull(commandTable.claimedAt),
    gte(commandTable.createdAt, queuedSince),
  );
}

const claimWaiting = SqlSchema.findAll({
  Request: Schema.Struct({
    db: MemberDatabaseSchema,
    deviceId: ClaimingDeviceSchema,
    queuedSince: Schema.Date,
    kinds: KindsSchema,
    now: Schema.Date,
  }),
  Result: ClaimedSchema,
  execute: ({ db, deviceId, queuedSince, kinds, now }) =>
    db
      .updateCommands(
        COMMAND_FAMILY.MACHINE_COMMAND,
        { claimedAt: now },
        waiting(deviceId, queuedSince, kinds),
      )
      .returning({
        id: commandTable.id,
        kind: commandTable.kind,
        command: commandTable.command,
        timeoutSeconds: commandTable.timeoutSeconds,
      }),
});

const claimOne = SqlSchema.findOneOption({
  Request: Schema.Struct({
    ...OwnCommandKeySchema.fields,
    deviceId: ClaimingDeviceSchema,
    queuedSince: Schema.Date,
    kinds: KindsSchema,
    now: Schema.Date,
  }),
  Result: ClaimedSchema,
  execute: ({ db, id, deviceId, queuedSince, kinds, now }) =>
    db
      .updateCommands(
        COMMAND_FAMILY.MACHINE_COMMAND,
        { claimedAt: now },
        and(eq(commandTable.id, id), waiting(deviceId, queuedSince, kinds)),
      )
      .returning({
        id: commandTable.id,
        kind: commandTable.kind,
        command: commandTable.command,
        timeoutSeconds: commandTable.timeoutSeconds,
      }),
});

const findWaiting = SqlSchema.findAll({
  Request: Schema.Struct({
    db: MemberDatabaseSchema,
    deviceId: ClaimingDeviceSchema,
    queuedSince: Schema.Date,
    kinds: KindsSchema,
  }),
  Result: Schema.Struct({ id: Schema.String }),
  execute: ({ db, deviceId, queuedSince, kinds }) =>
    db
      .selectCommands(
        COMMAND_FAMILY.MACHINE_COMMAND,
        { id: commandTable.id },
        waiting(deviceId, queuedSince, kinds),
      )
      .orderBy(asc(commandTable.createdAt)),
});

const writeResult = SqlSchema.findAll({
  Request: Schema.Struct({
    ...OwnCommandKeySchema.fields,
    result: machineCommandResultSchema,
    now: Schema.Date,
  }),
  Result: Schema.Struct({ id: Schema.String }),
  execute: ({ db, id, result, now }) =>
    db
      .updateCommands(
        COMMAND_FAMILY.MACHINE_COMMAND,
        { result, settledAt: now },
        and(
          eq(commandTable.id, id),
          isNotNull(commandTable.claimedAt),
          isNull(commandTable.result),
        ),
      )
      .returning({ id: commandTable.id }),
});

const writeAgentResults = SqlSchema.void({
  Request: Schema.Struct({
    agentId: Schema.String,
    result: machineCommandResultSchema,
    now: Schema.Date,
  }),
  execute: ({ agentId, result, now }) =>
    Database.use((db) =>
      db
        .update(commandTable)
        .set({
          result,
          claimedAt: sql`coalesce(${commandTable.claimedAt}, ${now})`,
          settledAt: now,
        })
        .where(and(IS_COMMAND, eq(commandTable.agentId, agentId), isNull(commandTable.result))),
    ),
});

const writeRecording = SqlSchema.findAll({
  Request: Schema.Struct({
    ...OwnCommandKeySchema.fields,
    blobKey: Schema.String,
    byteCount: Schema.Number,
  }),
  Result: Schema.Struct({ id: Schema.String }),
  execute: ({ db, id, blobKey, byteCount }) =>
    db
      .updateCommands(
        COMMAND_FAMILY.MACHINE_COMMAND,
        { blobKey, blobBytes: byteCount },
        and(
          eq(commandTable.id, id),
          eq(commandTable.kind, MACHINE_COMMAND_KIND.COMPUTER),
          isNotNull(commandTable.claimedAt),
          isNull(commandTable.result),
        ),
      )
      .returning({ id: commandTable.id }),
});

const findRecording = SqlSchema.findOneOption({
  Request: CommandKeySchema,
  Result: Schema.Struct({ blobKey: Schema.String }),
  execute: ({ userId, id }) =>
    Database.use((db) =>
      db
        .select({ blobKey: commandTable.blobKey })
        .from(commandTable)
        .where(
          and(
            eq(commandTable.id, id),
            eq(commandTable.userId, userId),
            IS_COMMAND,
            isNotNull(commandTable.blobKey),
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
        .select({ result: commandTable.result })
        .from(commandTable)
        .where(
          and(
            eq(commandTable.id, id),
            eq(commandTable.userId, userId),
            IS_COMMAND,
            isNotNull(commandTable.result),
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

const findForeignLine = SqlSchema.findOneOption({
  Request: Schema.Struct({ userId: Schema.String, conversationId: Schema.String }),
  Result: Schema.Struct({ seq: Schema.Number }),
  execute: ({ userId, conversationId }) =>
    Database.use((db) =>
      db
        .select({ seq: messages.seq })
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
              eq(messages.sender, MESSAGE_SENDER.SLACK),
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

const ownAgent = alias(agentTable, "own_agent");

const findMacOwner = SqlSchema.findOneOption({
  Request: Schema.Struct({ userId: Schema.String, conversationId: Schema.String }),
  Result: Schema.Struct({
    userId: Schema.String,
    taskId: Schema.NullOr(Schema.String),
    managerId: Schema.NullOr(Schema.String),
    workspaceId: Schema.NullOr(Schema.String),
    targetDeviceId: Schema.NullOr(Schema.String),
    machine: Schema.Literals(Object.values(AGENT_MACHINE)),
    deviceId: Schema.NullOr(Schema.String),
    starterId: Schema.NullOr(Schema.String),
  }),
  execute: ({ userId, conversationId }) =>
    Database.use((db) =>
      db
        .select({
          userId: sql<string>`coalesce(${firstTaskReader(member.userId, ownAgent.userId)}, ${ownAgent.userId})`,
          taskId: task.id,
          managerId: sql<
            string | null
          >`case when ${ownAgent.taskId} is null then ${ownAgent.id} end`,
          workspaceId: task.organizationId,
          targetDeviceId: ownAgent.targetDeviceId,
          machine: ownAgent.machine,
          deviceId: ownAgent.deviceId,
          starterId: sql<
            string | null
          >`case when ${task.id} is null or ${taskReadableBy(ownAgent.userId)} then ${ownAgent.userId} end`,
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
    model: Schema.NullOr(Schema.String),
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
          model: device.model,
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

const deleteCommand = SqlSchema.findAll({
  Request: CommandKeySchema,
  Result: Schema.Struct({ blobKey: Schema.NullOr(Schema.String) }),
  execute: ({ userId, id }) =>
    Database.use((db) =>
      db
        .delete(commandTable)
        .where(and(eq(commandTable.id, id), eq(commandTable.userId, userId), IS_COMMAND))
        .returning({ blobKey: commandTable.blobKey }),
    ),
});

export function markMachineListening(
  db: MemberDatabase,
  deviceId?: string,
  usage?: MachineUsage,
): TaskStoreEffect<void> {
  return Effect.flatMap(DateTime.nowAsDate, (now) =>
    Effect.andThen(
      upsertListener({ userId: db.userId, now }),
      deviceId === undefined
        ? Effect.void
        : Effect.gen(function* () {
            const [listener] = yield* upsertDeviceListener({
              db,
              deviceId,
              now,
              cpuPercent: usage?.cpu ?? null,
              memoryPercent: usage?.memory ?? null,
            });

            const cleared = yield* clearCommandsAway({ db, deviceId });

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
  readonly machine: AgentMachineKind;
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
      machine: AGENT_MACHINE.VERCEL,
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
  readonly model: string | null;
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
  db: MemberDatabase,
  queuedSince: Date,
  kinds: readonly MachineCommandKind[],
  deviceId?: string,
): TaskStoreEffect<boolean> {
  return Effect.map(
    findWaiting({ db, deviceId: deviceId ?? null, queuedSince, kinds }),
    (rows) => rows.length > 0,
  );
}

export function claimMachineCommands(
  db: MemberDatabase,
  queuedSince: Date,
  kinds: readonly MachineCommandKind[],
  deviceId?: string,
): TaskStoreEffect<readonly MachineCommand[]> {
  return Effect.flatMap(DateTime.nowAsDate, (now) =>
    Effect.map(claimWaiting({ db, deviceId: deviceId ?? null, queuedSince, kinds, now }), (rows) =>
      rows.flatMap((row) => {
        const command = machineCommandOfStored(row);

        return command === undefined ? [] : [command];
      }),
    ),
  );
}

export function claimMachineCommand(
  db: MemberDatabase,
  id: string,
  queuedSince: Date,
  kinds: readonly MachineCommandKind[],
  deviceId?: string,
): TaskStoreEffect<Option.Option<MachineCommand>> {
  return Effect.flatMap(DateTime.nowAsDate, (now) =>
    Effect.map(
      claimOne({ db, id, deviceId: deviceId ?? null, queuedSince, kinds, now }),
      Option.flatMap((row) => Option.fromUndefinedOr(machineCommandOfStored(row))),
    ),
  );
}

export function settleMachineCommand(
  db: MemberDatabase,
  id: string,
  result: MachineCommandResult,
): TaskStoreEffect<boolean> {
  return Effect.flatMap(DateTime.nowAsDate, (now) =>
    Effect.map(writeResult({ db, id, result, now }), (rows) => rows.length > 0),
  );
}

export function settleAgentMachineCommands(
  agent: { readonly id: string },
  result: MachineCommandResult,
): TaskStoreEffect<void> {
  return Effect.flatMap(DateTime.nowAsDate, (now) =>
    writeAgentResults({ agentId: agent.id, result, now }),
  );
}

export function keepMachineCommandRecording(
  db: MemberDatabase,
  id: string,
  recording: { readonly blobKey: string; readonly byteCount: number },
): TaskStoreEffect<boolean> {
  return Effect.map(writeRecording({ db, id, ...recording }), (rows) => rows.length > 0);
}

export function machineCommandRecording(
  userId: string,
  id: string,
): TaskStoreEffect<Option.Option<string>> {
  return Effect.map(
    findRecording({ userId, id }),
    Option.map(({ blobKey }) => blobKey),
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
  return Effect.flatMap(deleteCommand({ userId, id }), (rows) =>
    rows.some((row) => row.blobKey !== null) ? attachmentBlobPurgeNudged : Effect.void,
  );
}
