import { DEVICE_BEAT, MAC_PRESENCE } from "@repo/features/agent-wire";
import {
  DEVICE_ARCH,
  DEVICE_CAPABILITY,
  DEVICE_PLATFORM,
  DEVICE_SETUP,
  DEVICE_VMS_UNAVAILABLE,
  type DeviceArch,
  type DeviceCapability,
  type DeviceMachine,
  type DevicePlatform,
  type DeviceSetup,
  type DeviceVmsUnavailable,
  deviceSetupSchema,
  HOST_UPDATE,
  type HostUpdate,
  hostUpdateSchema,
} from "@repo/features/device-agent-wire";
import {
  type AllowedAppLook,
  allowedAppLookSchema,
  type MachineCommandMode,
  type MachineDeviceJoinRequest,
  type MachineDeviceSettings,
  type MachineUsage,
  machineCommandModeSchema,
} from "@repo/features/machine-command-wire";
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
  lte,
  ne,
  type SQL,
  type SQLWrapper,
  sql,
} from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import { DateTime, Effect, Option, Schema } from "effect";
import { SqlClient, SqlSchema } from "effect/sql";
import { Database, type DatabaseServices, queryBuilder, type StoreFailure } from "../core/query.js";
import { TXID_RETURNING, TxidRowSchema } from "../core/txid.js";
import { member } from "../schemas/auth.js";
import { device, deviceWorkspaceShare } from "../schemas/device.js";
import { machineCommandDeviceListener } from "../schemas/machine-command.js";
import { armDueCheck, DUE_CHECK_KIND } from "./due-checks.js";
import { markHostSandboxesOnDeviceDeleted } from "./host-sandboxes.js";
import { workspaceReachableBy } from "./workspace-store.js";

export const MACHINE_LISTENER_FRESH_MS = 45_000;

type DeviceEffect<A> = Effect.Effect<A, StoreFailure, DatabaseServices>;

const DeviceKeySchema = Schema.Struct({ userId: Schema.String, id: Schema.String });

const StoredSettingsSchema = Schema.Struct({
  commandMode: machineCommandModeSchema,
  alwaysAllowedApps: Schema.Array(Schema.String),
  computerUse: Schema.NullOr(Schema.Boolean),
});

function settingsOfStored(stored: typeof StoredSettingsSchema.Type): MachineDeviceSettings {
  return {
    commandMode: stored.commandMode,
    alwaysAllowedApps: stored.alwaysAllowedApps,
    ...(stored.computerUse === null ? undefined : { computerUse: stored.computerUse }),
  };
}

const DeviceSchema = Schema.Struct({
  id: Schema.String,
  userId: Schema.String,
  name: Schema.String,
  platform: Schema.Literals(Object.values(DEVICE_PLATFORM)),
  machineId: Schema.NullOr(Schema.String),
  model: Schema.NullOr(Schema.String),
  lastSeenAt: Schema.Date,
  codexExecutable: Schema.NullOr(Schema.String),
  cursorSdk: Schema.NullOr(Schema.String),
  agyExecutable: Schema.NullOr(Schema.String),
  setup: Schema.NullOr(deviceSetupSchema),
  setupFailure: Schema.NullOr(Schema.String),
  agentsPausedAt: Schema.NullOr(Schema.Date),
});

export type Device = typeof DeviceSchema.Type;

const DeviceLayoutSchema = Schema.Struct({
  home: Schema.String,
  agentsFolder: Schema.NullOr(Schema.String),
  tempFolder: Schema.String,
  attachmentsFolder: Schema.String,
  claudeExecutable: Schema.String,
  codexExecutable: Schema.NullOr(Schema.String),
  cursorSdk: Schema.NullOr(Schema.String),
  agyExecutable: Schema.NullOr(Schema.String),
});

const DeviceStandingSchema = Schema.Struct({
  ...DeviceLayoutSchema.fields,
  capabilities: Schema.Array(Schema.Literals(Object.values(DEVICE_CAPABILITY))),
});

const DeviceLaidOutSchema = Schema.Struct({
  ...DeviceStandingSchema.fields,
  version: Schema.NullOr(Schema.String),
});

type DeviceLaidOut = typeof DeviceLaidOutSchema.Type;

type DeviceLayout = typeof DeviceLayoutSchema.Type;

export const MachineColumnsSchema = Schema.Struct({
  machineId: Schema.optionalKey(Schema.String),
  model: Schema.optionalKey(Schema.String),
});

export function machineColumns(machine: {
  readonly machineId?: string | undefined;
  readonly model?: string | undefined;
}): DeviceMachine {
  return {
    ...(machine.machineId === undefined ? undefined : { machineId: machine.machineId }),
    ...(machine.model === undefined ? undefined : { model: machine.model }),
  };
}

export type DeviceRegistration = Omit<
  DeviceLayout,
  "agentsFolder" | "codexExecutable" | "cursorSdk" | "agyExecutable"
> &
  DeviceMachine & {
    readonly platform: DevicePlatform;
    readonly arch: DeviceArch;
    readonly agentsFolder?: string | undefined;
    readonly codexExecutable?: string | undefined;
    readonly cursorSdk?: string | undefined;
    readonly agyExecutable?: string | undefined;
    readonly capabilities?: readonly DeviceCapability[] | undefined;
    readonly setup?: DeviceSetup | undefined;
    readonly setupFailure?: string | undefined;
    readonly vmsUnavailable?: DeviceVmsUnavailable | undefined;
  };

const hostStandsOnline: SQL | undefined = and(
  isNull(device.awayAt),
  isNull(device.removedAt),
  isNotNull(device.home),
);

const upsertDevice = SqlSchema.findAll({
  Request: Schema.Struct({
    ...DeviceKeySchema.fields,
    ...DeviceStandingSchema.fields,
    name: Schema.String,
    platform: Schema.Literals(Object.values(DEVICE_PLATFORM)),
    arch: Schema.Literals(Object.values(DEVICE_ARCH)),
    ...MachineColumnsSchema.fields,
    setup: Schema.NullOr(deviceSetupSchema),
    setupFailure: Schema.NullOr(Schema.String),
    vmsUnavailable: Schema.NullOr(Schema.Literals(Object.values(DEVICE_VMS_UNAVAILABLE))),
    now: Schema.Date,
  }),
  Result: Schema.Struct({ id: Schema.String }),
  execute: ({
    userId,
    id,
    name,
    platform,
    arch,
    machineId,
    model,
    home,
    agentsFolder,
    tempFolder,
    attachmentsFolder,
    claudeExecutable,
    codexExecutable,
    cursorSdk,
    agyExecutable,
    capabilities,
    setup,
    setupFailure,
    vmsUnavailable,
    now,
  }) =>
    Database.use((db) =>
      db
        .insert(device)
        .values({
          id,
          userId,
          name,
          platform,
          arch,
          ...machineColumns({ machineId, model }),
          home,
          agentsFolder,
          tempFolder,
          attachmentsFolder,
          claudeExecutable,
          codexExecutable,
          cursorSdk,
          agyExecutable,
          capabilities: [...capabilities],
          setup,
          setupFailure,
          vmsUnavailable,
          lastSeenAt: now,
          awayAt: null,
        })
        .onConflictDoUpdate({
          target: device.id,
          set: {
            name,
            platform,
            arch,
            ...machineColumns({ machineId, model }),
            home,
            agentsFolder,
            tempFolder,
            attachmentsFolder,
            claudeExecutable,
            codexExecutable,
            cursorSdk,
            agyExecutable,
            capabilities: [...capabilities],
            setup,
            setupFailure,
            vmsUnavailable,
            lastSeenAt: now,
            awayAt: null,
          },
          setWhere: eq(device.userId, userId),
        })
        .returning({ id: device.id }),
    ),
});

const touchDevice = SqlSchema.findAll({
  Request: Schema.Struct({
    ...DeviceKeySchema.fields,
    now: Schema.Date,
    updating: Schema.UndefinedOr(
      Schema.Struct({
        phase: Schema.NullOr(hostUpdateSchema),
        failure: Schema.NullOr(Schema.String),
      }),
    ),
  }),
  Result: Schema.Struct({ id: Schema.String, wasAway: Schema.Boolean }),
  execute: ({ userId, id, now, updating }) =>
    Database.use((db) => {
      const prior = db.$with("prior").as(
        db
          .select({
            id: device.id,
            wasAway: sql<boolean>`${device.awayAt} is not null`.as("was_away"),
          })
          .from(device)
          .where(and(eq(device.id, id), eq(device.userId, userId)))
          .for("update"),
      );

      return db
        .with(prior)
        .update(device)
        .set({
          lastSeenAt: now,
          awayAt: null,
          ...(updating === undefined
            ? undefined
            : { updatePhase: updating.phase, updateFailure: updating.failure }),
        })
        .from(prior)
        .where(eq(device.id, prior.id))
        .returning({ id: device.id, wasAway: prior.wasAway });
    }),
});

const findAwayDue = SqlSchema.findOneOption({
  Request: Schema.Struct({ id: Schema.String }),
  Result: Schema.Struct({ lastSeenAt: Schema.Date }),
  execute: ({ id }) =>
    Database.use((db) =>
      db
        .select({ lastSeenAt: device.lastSeenAt })
        .from(device)
        .where(and(eq(device.id, id), hostStandsOnline)),
    ),
});

const markOneAway = SqlSchema.findAll({
  Request: Schema.Struct({ id: Schema.String, now: Schema.Date, staleBy: Schema.Date }),
  Result: Schema.Struct({ id: Schema.String }),
  execute: ({ id, now, staleBy }) =>
    Database.use((db) =>
      db
        .update(device)
        .set({ awayAt: now })
        .where(and(eq(device.id, id), hostStandsOnline, lte(device.lastSeenAt, staleBy)))
        .returning({ id: device.id }),
    ),
});

const findOverdueAway = SqlSchema.findAll({
  Request: Schema.Struct({ staleBefore: Schema.Date, limit: Schema.Int }),
  Result: Schema.Struct({ id: Schema.String, lastSeenAt: Schema.Date }),
  execute: ({ staleBefore, limit }) =>
    Database.use((db) =>
      db
        .select({ id: device.id, lastSeenAt: device.lastSeenAt })
        .from(device)
        .where(and(hostStandsOnline, lt(device.lastSeenAt, staleBefore)))
        .orderBy(asc(device.lastSeenAt), asc(device.id))
        .limit(limit),
    ),
});

const markAway = SqlSchema.findAll({
  Request: Schema.Struct({ now: Schema.Date, staleBefore: Schema.Date }),
  Result: Schema.Struct({ id: Schema.String, lastSeenAt: Schema.Date }),
  execute: ({ now, staleBefore }) =>
    Database.use((db) =>
      db
        .update(device)
        .set({ awayAt: now })
        .where(and(hostStandsOnline, lt(device.lastSeenAt, staleBefore)))
        .returning({ id: device.id, lastSeenAt: device.lastSeenAt }),
    ),
});

const findSeen = SqlSchema.findAll({
  Request: Schema.Struct({ userId: Schema.String, since: Schema.Date }),
  Result: DeviceSchema,
  execute: ({ userId, since }) =>
    Database.use((db) =>
      db
        .select({
          id: device.id,
          userId: device.userId,
          name: device.name,
          platform: device.platform,
          machineId: device.machineId,
          model: device.model,
          lastSeenAt: device.lastSeenAt,
          codexExecutable: device.codexExecutable,
          cursorSdk: device.cursorSdk,
          agyExecutable: device.agyExecutable,
          setup: device.setup,
          setupFailure: device.setupFailure,
          agentsPausedAt: device.agentsPausedAt,
        })
        .from(device)
        .where(
          and(
            eq(device.userId, userId),
            gte(device.lastSeenAt, since),
            isNotNull(device.home),
            isNotNull(device.tempFolder),
            isNotNull(device.attachmentsFolder),
            isNull(device.removedAt),
          ),
        )
        .orderBy(desc(device.lastSeenAt)),
    ),
});

const findNamed = SqlSchema.findAll({
  Request: Schema.Struct({ ids: Schema.Array(Schema.String) }),
  Result: DeviceSchema,
  execute: ({ ids }) =>
    Database.use((db) =>
      db
        .select({
          id: device.id,
          userId: device.userId,
          name: device.name,
          platform: device.platform,
          machineId: device.machineId,
          model: device.model,
          lastSeenAt: device.lastSeenAt,
          codexExecutable: device.codexExecutable,
          cursorSdk: device.cursorSdk,
          agyExecutable: device.agyExecutable,
          setup: device.setup,
          setupFailure: device.setupFailure,
          agentsPausedAt: device.agentsPausedAt,
        })
        .from(device)
        .where(inArray(device.id, [...ids])),
    ),
});

const findLayout = SqlSchema.findOneOption({
  Request: DeviceKeySchema,
  Result: DeviceLaidOutSchema,
  execute: ({ userId, id }) =>
    Database.use((db) =>
      db
        .select({
          home: device.home,
          agentsFolder: device.agentsFolder,
          tempFolder: device.tempFolder,
          attachmentsFolder: device.attachmentsFolder,
          claudeExecutable: device.claudeExecutable,
          codexExecutable: device.codexExecutable,
          cursorSdk: device.cursorSdk,
          agyExecutable: device.agyExecutable,
          capabilities: device.capabilities,
          version: device.version,
        })
        .from(device)
        .where(
          and(
            eq(device.id, id),
            eq(device.userId, userId),
            isNotNull(device.home),
            isNotNull(device.claudeExecutable),
            isNotNull(device.tempFolder),
            isNotNull(device.attachmentsFolder),
            isNull(device.removedAt),
          ),
        ),
    ),
});

const joinDevice = SqlSchema.findAll({
  Request: Schema.Struct({
    userId: Schema.String,
    id: Schema.String,
    name: Schema.String,
    platform: Schema.Literals(Object.values(DEVICE_PLATFORM)),
    arch: Schema.Literals(Object.values(DEVICE_ARCH)),
    ...MachineColumnsSchema.fields,
    commandMode: machineCommandModeSchema,
    alwaysAllowedApps: Schema.Array(Schema.String),
    computerUse: Schema.NullOr(Schema.Boolean),
    now: Schema.Date,
  }),
  Result: StoredSettingsSchema,
  execute: ({
    userId,
    id,
    name,
    platform,
    arch,
    machineId,
    model,
    commandMode,
    alwaysAllowedApps,
    computerUse,
    now,
  }) =>
    Database.use((db) =>
      db
        .insert(device)
        .values({
          id,
          userId,
          name,
          platform,
          arch,
          ...machineColumns({ machineId, model }),
          commandMode,
          alwaysAllowedApps,
          computerUse,
          lastSeenAt: now,
          commandsAwayAt: now,
        })
        .onConflictDoUpdate({
          target: device.id,
          set: {
            ...machineColumns({ machineId, model }),
            removedAt: null,
            commandMode: sql`coalesce(${device.commandMode}, excluded.command_mode)`,
            alwaysAllowedApps: sql`coalesce(${device.alwaysAllowedApps}, excluded.always_allowed_apps)`,
            computerUse: sql`coalesce(${device.computerUse}, excluded.computer_use)`,
            commandsAwayAt: now,
          },
          setWhere: sql`${device.userId} = ${userId}`,
        })
        .returning({
          commandMode: sql<MachineCommandMode>`${device.commandMode}`,
          alwaysAllowedApps: sql<readonly string[]>`${device.alwaysAllowedApps}`,
          computerUse: device.computerUse,
        }),
    ),
});

const writeAppLooks = SqlSchema.findAll({
  Request: Schema.Struct({
    ...DeviceKeySchema.fields,
    looks: Schema.Array(allowedAppLookSchema),
  }),
  Result: Schema.Struct({ id: Schema.String }),
  execute: ({ userId, id, looks }) =>
    Database.use((db) =>
      db
        .update(device)
        .set({ allowedAppLooks: looks })
        .where(and(eq(device.id, id), eq(device.userId, userId)))
        .returning({ id: device.id }),
    ),
});

const writeSettings = SqlSchema.findAll({
  Request: Schema.Struct({
    ...DeviceKeySchema.fields,
    commandMode: machineCommandModeSchema,
    alwaysAllowedApps: Schema.Array(Schema.String),
    computerUse: Schema.UndefinedOr(Schema.Boolean),
  }),
  Result: Schema.Struct({ id: Schema.String }),
  execute: ({ userId, id, commandMode, alwaysAllowedApps, computerUse }) =>
    Database.use((db) =>
      db
        .update(device)
        .set({
          commandMode,
          alwaysAllowedApps,
          ...(computerUse === undefined ? undefined : { computerUse }),
        })
        .where(and(eq(device.id, id), eq(device.userId, userId)))
        .returning({ id: device.id }),
    ),
});

const changeSettings = SqlSchema.findAll({
  Request: Schema.Struct({
    ...DeviceKeySchema.fields,
    commandMode: Schema.UndefinedOr(machineCommandModeSchema),
    computerUse: Schema.UndefinedOr(Schema.Boolean),
    removeApp: Schema.UndefinedOr(Schema.String),
    addApp: Schema.UndefinedOr(Schema.String),
  }),
  Result: TxidRowSchema,
  execute: ({ userId, id, commandMode, computerUse, removeApp, addApp }) =>
    Database.use((db) =>
      db
        .update(device)
        .set({
          commandMode: commandMode ?? sql`${device.commandMode}`,
          ...(computerUse === undefined ? undefined : { computerUse }),
          ...(removeApp === undefined
            ? undefined
            : { alwaysAllowedApps: sql`${device.alwaysAllowedApps} - ${removeApp}::text` }),
          ...(addApp === undefined
            ? undefined
            : {
                alwaysAllowedApps: sql`(coalesce(${device.alwaysAllowedApps}, '[]'::jsonb) - ${addApp}::text) || jsonb_build_array(${addApp}::text)`,
              }),
        })
        .where(
          and(
            eq(device.id, id),
            eq(device.userId, userId),
            isNull(device.removedAt),
            isNotNull(device.commandMode),
          ),
        )
        .returning(TXID_RETURNING),
    ),
});

const writeAgentsPaused = SqlSchema.findAll({
  Request: Schema.Struct({ ...DeviceKeySchema.fields, pausedAt: Schema.NullOr(Schema.Date) }),
  Result: TxidRowSchema,
  execute: ({ userId, id, pausedAt }) =>
    Database.use((db) =>
      db
        .update(device)
        .set({ agentsPausedAt: pausedAt })
        .where(and(eq(device.id, id), eq(device.userId, userId), isNull(device.removedAt)))
        .returning(TXID_RETURNING),
    ),
});

const accountMachine = alias(device, "account_machine");

export const isDefaultMachine: SQL<boolean> = sql<boolean>`coalesce(${device.id} = (${queryBuilder
  .select({ id: accountMachine.id })
  .from(accountMachine)
  .where(
    and(
      eq(accountMachine.userId, device.userId),
      isNull(accountMachine.removedAt),
      isNotNull(accountMachine.commandMode),
    ),
  )
  .orderBy(desc(accountMachine.isDefault), asc(accountMachine.createdAt), asc(accountMachine.id))
  .limit(1)}), false)`;

const clearDefault = SqlSchema.void({
  Request: DeviceKeySchema,
  execute: ({ userId, id }) =>
    Database.use((db) =>
      db
        .update(device)
        .set({ isDefault: false })
        .where(and(eq(device.userId, userId), eq(device.isDefault, true), ne(device.id, id))),
    ),
});

const markDefault = SqlSchema.void({
  Request: DeviceKeySchema,
  execute: ({ userId, id }) =>
    Database.use((db) =>
      db
        .update(device)
        .set({ isDefault: true })
        .where(and(eq(device.id, id), eq(device.userId, userId))),
    ),
});

const stampMachineRemoved = SqlSchema.findAll({
  Request: Schema.Struct({ ...DeviceKeySchema.fields, now: Schema.Date }),
  Result: TxidRowSchema,
  execute: ({ userId, id, now }) =>
    Database.use((db) =>
      db
        .update(device)
        .set({ removedAt: now, secretHash: null })
        .where(and(eq(device.id, id), eq(device.userId, userId), isNull(device.removedAt)))
        .returning(TXID_RETURNING),
    ),
});

const listenerStandsOnline: SQL | undefined = and(
  isNull(device.commandsAwayAt),
  isNull(device.removedAt),
);

const findCommandsAwayDue = SqlSchema.findOneOption({
  Request: Schema.Struct({ id: Schema.String }),
  Result: Schema.Struct({ seenAt: Schema.Date }),
  execute: ({ id }) =>
    Database.use((db) =>
      db
        .select({ seenAt: machineCommandDeviceListener.seenAt })
        .from(device)
        .innerJoin(
          machineCommandDeviceListener,
          eq(machineCommandDeviceListener.deviceId, device.id),
        )
        .where(and(eq(device.id, id), listenerStandsOnline)),
    ),
});

const markOneCommandsAway = SqlSchema.findAll({
  Request: Schema.Struct({ id: Schema.String, now: Schema.Date, staleBy: Schema.Date }),
  Result: Schema.Struct({ id: Schema.String }),
  execute: ({ id, now, staleBy }) =>
    Database.use((db) =>
      db
        .update(device)
        .set({ commandsAwayAt: now })
        .where(
          and(
            eq(device.id, id),
            listenerStandsOnline,
            exists(
              db
                .select({ one: sql`1` })
                .from(machineCommandDeviceListener)
                .where(
                  and(
                    eq(machineCommandDeviceListener.deviceId, device.id),
                    lte(machineCommandDeviceListener.seenAt, staleBy),
                  ),
                ),
            ),
          ),
        )
        .returning({ id: device.id }),
    ),
});

const findOverdueCommandsAway = SqlSchema.findAll({
  Request: Schema.Struct({ staleBefore: Schema.Date, limit: Schema.Int }),
  Result: Schema.Struct({ id: Schema.String, seenAt: Schema.Date }),
  execute: ({ staleBefore, limit }) =>
    Database.use((db) =>
      db
        .select({ id: device.id, seenAt: machineCommandDeviceListener.seenAt })
        .from(device)
        .innerJoin(
          machineCommandDeviceListener,
          eq(machineCommandDeviceListener.deviceId, device.id),
        )
        .where(and(listenerStandsOnline, lt(machineCommandDeviceListener.seenAt, staleBefore)))
        .orderBy(asc(machineCommandDeviceListener.seenAt), asc(device.id))
        .limit(limit),
    ),
});

const findAllowedApps = SqlSchema.findAll({
  Request: Schema.Struct({ userId: Schema.String }),
  Result: Schema.Struct({
    id: Schema.String,
    name: Schema.String,
    alwaysAllowedApps: Schema.Array(Schema.String),
    allowedAppLooks: Schema.NullOr(Schema.Array(allowedAppLookSchema)),
  }),
  execute: ({ userId }) =>
    Database.use((db) =>
      db
        .select({
          id: device.id,
          name: device.name,
          alwaysAllowedApps: sql<readonly string[]>`${device.alwaysAllowedApps}`,
          allowedAppLooks: device.allowedAppLooks,
        })
        .from(device)
        .where(
          and(
            eq(device.userId, userId),
            isNotNull(device.alwaysAllowedApps),
            isNull(device.removedAt),
          ),
        )
        .orderBy(device.name, device.id),
    ),
});

function machineOnline(listenedSince: Date) {
  const listened = exists(
    queryBuilder
      .select({ one: sql`1` })
      .from(machineCommandDeviceListener)
      .where(
        and(
          eq(machineCommandDeviceListener.deviceId, device.id),
          gte(machineCommandDeviceListener.seenAt, listenedSince),
        ),
      ),
  );

  return sql<boolean>`(${listened} or (${device.home} is not null and ${device.awayAt} is null))`;
}

const findWorkspaceMachines = SqlSchema.findAll({
  Request: Schema.Struct({
    readerId: Schema.String,
    workspaceId: Schema.String,
    memberId: Schema.NullOr(Schema.String),
    listenedSince: Schema.Date,
  }),
  Result: Schema.Struct({
    id: Schema.String,
    name: Schema.String,
    platform: Schema.Literals(Object.values(DEVICE_PLATFORM)),
    userId: Schema.String,
    online: Schema.Boolean,
    shared: Schema.Boolean,
    commandMode: Schema.NullOr(machineCommandModeSchema),
    computerUse: Schema.NullOr(Schema.Boolean),
    cpuPercent: Schema.NullOr(Schema.Number),
    memoryPercent: Schema.NullOr(Schema.Number),
  }),
  execute: ({ readerId, workspaceId, memberId, listenedSince }) =>
    Database.use((db) =>
      db
        .select({
          id: device.id,
          name: device.name,
          platform: device.platform,
          userId: device.userId,
          online: machineOnline(listenedSince),
          shared: sql<boolean>`${sharedIn(workspaceId)}`,
          commandMode: device.commandMode,
          computerUse: device.computerUse,
          cpuPercent: machineCommandDeviceListener.cpuPercent,
          memoryPercent: machineCommandDeviceListener.memoryPercent,
        })
        .from(device)
        .innerJoin(
          member,
          and(eq(member.userId, device.userId), eq(member.organizationId, workspaceId)),
        )
        .leftJoin(
          machineCommandDeviceListener,
          and(
            eq(machineCommandDeviceListener.deviceId, device.id),
            gte(machineCommandDeviceListener.seenAt, listenedSince),
          ),
        )
        .where(
          and(
            isNull(device.removedAt),
            workspaceReachableBy(readerId, workspaceId),
            memberId === null ? undefined : eq(device.userId, memberId),
          ),
        )
        .orderBy(asc(device.name), asc(device.id)),
    ),
});

export function awayDueAt(seenAt: number, freshMs: number): number {
  return Math.ceil((seenAt + freshMs) / DEVICE_BEAT.EVERY_MS) * DEVICE_BEAT.EVERY_MS;
}

const armHostAway = (id: string, seenAt: Date) =>
  armDueCheck({
    kind: DUE_CHECK_KIND.HOST_AWAY,
    id,
    dueAt: awayDueAt(seenAt.getTime(), MAC_PRESENCE.FRESH_MS),
  });

export function armCommandsAway(id: string, seenAt: Date): DeviceEffect<void> {
  return armDueCheck({
    kind: DUE_CHECK_KIND.COMMANDS_AWAY,
    id,
    dueAt: awayDueAt(seenAt.getTime(), MACHINE_LISTENER_FRESH_MS),
  });
}

export function registerDevice(
  userId: string,
  registered: { readonly id: string; readonly name: string } & DeviceRegistration,
): DeviceEffect<boolean> {
  return Effect.flatMap(DateTime.nowAsDate, (now) =>
    Effect.flatMap(
      upsertDevice({
        userId,
        ...registered,
        agentsFolder: registered.agentsFolder ?? null,
        codexExecutable: registered.codexExecutable ?? null,
        cursorSdk: registered.cursorSdk ?? null,
        agyExecutable: registered.agyExecutable ?? null,
        capabilities: registered.capabilities ?? [],
        setup: registered.setup ?? null,
        setupFailure:
          registered.setup === DEVICE_SETUP.FAILED ? (registered.setupFailure ?? null) : null,
        vmsUnavailable: registered.vmsUnavailable ?? null,
        now,
      }),
      (rows) =>
        Effect.as(rows.length > 0 ? armHostAway(registered.id, now) : Effect.void, rows.length > 0),
    ),
  );
}

export function deviceLayout(
  userId: string,
  id: string,
): DeviceEffect<Option.Option<DeviceLaidOut>> {
  return findLayout({ userId, id });
}

export interface DeviceUpdating {
  readonly update?: HostUpdate | undefined;
  readonly updateFailure?: string | undefined;
}

export function beatDevice(
  userId: string,
  id: string,
  updating?: DeviceUpdating,
): DeviceEffect<boolean> {
  const update = updating?.update ?? null;

  const said =
    updating === undefined
      ? undefined
      : {
          phase: update,
          failure: update === HOST_UPDATE.FAILED ? (updating.updateFailure ?? null) : null,
        };

  return Effect.flatMap(DateTime.nowAsDate, (now) =>
    Effect.flatMap(touchDevice({ userId, id, now, updating: said }), ([touched]) =>
      touched === undefined
        ? Effect.succeed(false)
        : Effect.as(touched.wasAway ? armHostAway(id, now) : Effect.void, true),
    ),
  );
}

export function hostAwayDue(id: string): DeviceEffect<Option.Option<Date>> {
  return Effect.map(
    findAwayDue({ id }),
    Option.map((row) => row.lastSeenAt),
  );
}

export function markHostAway(id: string, now: number, freshMs: number): DeviceEffect<boolean> {
  return Effect.map(
    markOneAway({ id, now: new Date(now), staleBy: new Date(now - freshMs) }),
    (rows) => rows.length > 0,
  );
}

export function hostsOverdueAway(
  staleBefore: number,
  limit: number,
): DeviceEffect<readonly { readonly id: string; readonly seenAt: Date }[]> {
  return Effect.map(findOverdueAway({ staleBefore: new Date(staleBefore), limit }), (rows) =>
    rows.map((row) => ({ id: row.id, seenAt: row.lastSeenAt })),
  );
}

export function markAwayDevices(now: number, freshMs: number): DeviceEffect<readonly Date[]> {
  return Effect.map(
    markAway({ now: new Date(now), staleBefore: new Date(now - freshMs) }),
    (rows) => rows.map((row) => row.lastSeenAt),
  );
}

const sharer = alias(member, "sharer");

function sharedIn(workspaceId: string | SQLWrapper): SQL {
  return exists(
    queryBuilder
      .select({ one: sql`1` })
      .from(deviceWorkspaceShare)
      .where(
        and(
          eq(deviceWorkspaceShare.deviceId, device.id),
          eq(deviceWorkspaceShare.organizationId, workspaceId),
        ),
      ),
  );
}

function deviceUsableBy(readerId: string, workspaceId: string | SQLWrapper): SQL {
  const teammates = sql`(${workspaceReachableBy(readerId, workspaceId)} and ${workspaceReachableBy(device.userId, workspaceId)} and ${sharedIn(workspaceId)})`;

  return sql`(${eq(device.userId, readerId)} or ${teammates})`;
}

const findTeammatesSeen = SqlSchema.findAll({
  Request: Schema.Struct({ readerId: Schema.String, since: Schema.Date }),
  Result: Schema.Struct({ ...DeviceSchema.fields, workspaceId: Schema.String }),
  execute: ({ readerId, since }) =>
    Database.use((db) =>
      db
        .select({
          id: device.id,
          userId: device.userId,
          name: device.name,
          platform: device.platform,
          machineId: device.machineId,
          model: device.model,
          lastSeenAt: device.lastSeenAt,
          codexExecutable: device.codexExecutable,
          cursorSdk: device.cursorSdk,
          agyExecutable: device.agyExecutable,
          setup: device.setup,
          setupFailure: device.setupFailure,
          agentsPausedAt: device.agentsPausedAt,
          workspaceId: member.organizationId,
        })
        .from(device)
        .innerJoin(member, eq(member.userId, device.userId))
        .innerJoin(
          sharer,
          and(eq(sharer.organizationId, member.organizationId), eq(sharer.userId, readerId)),
        )
        .where(
          and(
            ne(device.userId, readerId),
            deviceUsableBy(readerId, member.organizationId),
            gte(device.lastSeenAt, since),
            isNotNull(device.home),
            isNotNull(device.tempFolder),
            isNotNull(device.attachmentsFolder),
            isNull(device.removedAt),
            isNull(device.agentsPausedAt),
          ),
        )
        .orderBy(asc(device.name), asc(device.id), asc(member.organizationId)),
    ),
});

export function teammateDevicesSeenSince(
  readerId: string,
  since: Date,
): DeviceEffect<readonly (Device & { readonly workspaceId: string })[]> {
  return findTeammatesSeen({ readerId, since });
}

const findUsable = SqlSchema.findOneOption({
  Request: Schema.Struct({
    readerId: Schema.String,
    deviceId: Schema.String,
    workspaceId: Schema.String,
  }),
  Result: Schema.Struct({ id: Schema.String }),
  execute: ({ readerId, deviceId, workspaceId }) =>
    Database.use((db) =>
      db
        .select({ id: device.id })
        .from(device)
        .where(
          and(
            eq(device.id, deviceId),
            isNull(device.removedAt),
            deviceUsableBy(readerId, workspaceId),
          ),
        ),
    ),
});

export function isDeviceUsableBy(
  readerId: string,
  deviceId: string,
  workspaceId: string,
): DeviceEffect<boolean> {
  return Effect.map(findUsable({ readerId, deviceId, workspaceId }), Option.isSome);
}

export function devicesSeenSince(userId: string, since: Date): DeviceEffect<readonly Device[]> {
  return findSeen({ userId, since });
}

export function devicesNamed(ids: readonly string[]): DeviceEffect<ReadonlyMap<string, Device>> {
  if (ids.length === 0) return Effect.succeed(new Map());

  return Effect.map(
    findNamed({ ids: [...new Set(ids)] }),
    (devices) => new Map(devices.map((device) => [device.id, device])),
  );
}

export function joinCommandDevice(
  userId: string,
  joining: MachineDeviceJoinRequest,
): DeviceEffect<Option.Option<MachineDeviceSettings>> {
  return Effect.flatMap(DateTime.nowAsDate, (now) =>
    Effect.map(
      joinDevice({
        userId,
        id: joining.deviceId,
        name: joining.name,
        platform: joining.platform,
        arch: joining.arch,
        ...machineColumns(joining),
        commandMode: joining.settings.commandMode,
        alwaysAllowedApps: joining.settings.alwaysAllowedApps,
        computerUse: joining.settings.computerUse ?? null,
        now,
      }),
      (rows) => Option.map(Option.fromUndefinedOr(rows[0]), settingsOfStored),
    ),
  );
}

export interface MachineAllowedApps {
  readonly deviceId: string;
  readonly name: string;
  readonly apps: readonly string[];
  readonly looks: readonly AllowedAppLook[];
}

export function allowedAppsOf(userId: string): DeviceEffect<readonly MachineAllowedApps[]> {
  return Effect.map(findAllowedApps({ userId }), (rows) =>
    rows.flatMap((row) =>
      row.alwaysAllowedApps.length === 0
        ? []
        : [
            {
              deviceId: row.id,
              name: row.name,
              apps: row.alwaysAllowedApps,
              looks: (row.allowedAppLooks ?? []).filter((look) =>
                row.alwaysAllowedApps.includes(look.app),
              ),
            },
          ],
    ),
  );
}

export function saveDeviceAppLooks(
  userId: string,
  id: string,
  looks: readonly AllowedAppLook[],
): DeviceEffect<boolean> {
  return Effect.map(writeAppLooks({ userId, id, looks }), (rows) => rows.length > 0);
}

export function saveCommandDeviceSettings(
  userId: string,
  id: string,
  settings: MachineDeviceSettings,
): DeviceEffect<boolean> {
  return Effect.map(
    writeSettings({
      userId,
      id,
      commandMode: settings.commandMode,
      alwaysAllowedApps: settings.alwaysAllowedApps,
      computerUse: settings.computerUse,
    }),
    (rows) => rows.length > 0,
  );
}

export interface MachineChange {
  readonly commandMode?: MachineCommandMode | undefined;
  readonly computerUse?: boolean | undefined;
  readonly removeApp?: string | undefined;
  readonly addApp?: string | undefined;
  readonly makeDefault?: true | undefined;
  readonly runsAgents?: boolean | undefined;
  readonly share?: MachineShare | undefined;
}

interface MachineShare {
  readonly workspaceId: string;
  readonly on: boolean;
}

const ShareKeySchema = Schema.Struct({
  ...DeviceKeySchema.fields,
  workspaceId: Schema.String,
});

const insertShare = SqlSchema.findAll({
  Request: ShareKeySchema,
  Result: TxidRowSchema,
  execute: ({ userId, id, workspaceId }) =>
    Database.use((db) =>
      db
        .insert(deviceWorkspaceShare)
        .select(
          db
            .select({
              deviceId: device.id,
              organizationId: sql<string>`${workspaceId}`.as("organization_id"),
              sharedBy: device.userId,
              createdAt: sql<Date>`now()`.as("created_at"),
            })
            .from(device)
            .where(
              and(
                eq(device.id, id),
                eq(device.userId, userId),
                isNull(device.removedAt),
                workspaceReachableBy(userId, workspaceId),
              ),
            ),
        )
        .onConflictDoUpdate({
          target: [deviceWorkspaceShare.deviceId, deviceWorkspaceShare.organizationId],
          set: { sharedBy: sql`excluded.shared_by` },
        })
        .returning(TXID_RETURNING),
    ),
});

const deleteShare = SqlSchema.findAll({
  Request: ShareKeySchema,
  Result: TxidRowSchema,
  execute: ({ userId, id, workspaceId }) =>
    Database.use((db) =>
      db
        .delete(deviceWorkspaceShare)
        .where(
          and(
            eq(deviceWorkspaceShare.deviceId, id),
            eq(deviceWorkspaceShare.organizationId, workspaceId),
            eq(deviceWorkspaceShare.sharedBy, userId),
          ),
        )
        .returning(TXID_RETURNING),
    ),
});

const findOwnedMachine = SqlSchema.findOneOption({
  Request: DeviceKeySchema,
  Result: TxidRowSchema,
  execute: ({ userId, id }) =>
    Database.use((db) =>
      db
        .select(TXID_RETURNING)
        .from(device)
        .where(and(eq(device.id, id), eq(device.userId, userId), isNull(device.removedAt))),
    ),
});

function changeShare(
  userId: string,
  id: string,
  { workspaceId, on }: MachineShare,
): DeviceEffect<string | undefined> {
  if (on) {
    return Effect.map(insertShare({ userId, id, workspaceId }), ([shared]) => shared?.txid);
  }

  return Effect.flatMap(deleteShare({ userId, id, workspaceId }), ([removed]) =>
    removed === undefined
      ? Effect.map(findOwnedMachine({ userId, id }), (owned) =>
          Option.getOrUndefined(Option.map(owned, (row) => row.txid)),
        )
      : Effect.succeed(removed.txid),
  );
}

function changeAgentsPaused(
  userId: string,
  id: string,
  runsAgents: boolean,
): DeviceEffect<string | undefined> {
  return Effect.flatMap(DateTime.nowAsDate, (now) =>
    Effect.map(
      writeAgentsPaused({ userId, id, pausedAt: runsAgents ? null : now }),
      ([paused]) => paused?.txid,
    ),
  );
}

export function changeMachine(
  userId: string,
  id: string,
  change: MachineChange,
): DeviceEffect<string | undefined> {
  const { runsAgents, share, ...settings } = change;
  const settingsUnchanged = Object.values(settings).every((each) => each === undefined);

  if (share !== undefined && runsAgents === undefined && settingsUnchanged) {
    return changeShare(userId, id, share);
  }

  if (runsAgents !== undefined && share === undefined && settingsUnchanged) {
    return changeAgentsPaused(userId, id, runsAgents);
  }

  const write = Effect.gen(function* () {
    if (share !== undefined && (yield* changeShare(userId, id, share)) === undefined) {
      return undefined;
    }

    const [changed] = yield* changeSettings({
      userId,
      id,
      commandMode: change.commandMode,
      computerUse: change.computerUse,
      removeApp: change.removeApp,
      addApp: change.addApp,
    });

    if (changed === undefined) return undefined;

    if (change.makeDefault === true) {
      yield* clearDefault({ userId, id });
      yield* markDefault({ userId, id });
    }

    if (runsAgents !== undefined) yield* changeAgentsPaused(userId, id, runsAgents);

    return changed.txid;
  });

  return Effect.flatMap(SqlClient.SqlClient, (client) => client.withTransaction(write));
}

export function removeMachine(userId: string, id: string): DeviceEffect<string | undefined> {
  const write = Effect.gen(function* () {
    const now = yield* DateTime.nowAsDate;
    const [removed] = yield* stampMachineRemoved({ userId, id, now });

    if (removed === undefined) return undefined;
    yield* markHostSandboxesOnDeviceDeleted(userId, id);

    return removed.txid;
  });

  return Effect.flatMap(SqlClient.SqlClient, (client) => client.withTransaction(write));
}

export function commandsAwayDue(id: string): DeviceEffect<Option.Option<Date>> {
  return Effect.map(
    findCommandsAwayDue({ id }),
    Option.map((row) => row.seenAt),
  );
}

export function markCommandsAwayDevice(
  id: string,
  now: number,
  freshMs: number,
): DeviceEffect<boolean> {
  return Effect.map(
    markOneCommandsAway({ id, now: new Date(now), staleBy: new Date(now - freshMs) }),
    (rows) => rows.length > 0,
  );
}

export function commandsOverdueAway(
  staleBefore: number,
  limit: number,
): DeviceEffect<readonly { readonly id: string; readonly seenAt: Date }[]> {
  return findOverdueCommandsAway({ staleBefore: new Date(staleBefore), limit });
}

export interface WorkspaceMachine {
  readonly id: string;
  readonly name: string;
  readonly platform: DevicePlatform;
  readonly userId: string;
  readonly online: boolean;
  readonly shared: boolean;
  readonly commandMode?: MachineCommandMode;
  readonly computerUse?: boolean;
  readonly usage?: MachineUsage;
}

export function workspaceMachinesOf(
  readerId: string,
  workspaceId: string,
  listenedSince: Date,
  memberId?: string,
): DeviceEffect<readonly WorkspaceMachine[]> {
  return Effect.map(
    findWorkspaceMachines({
      readerId,
      workspaceId,
      memberId: memberId ?? null,
      listenedSince,
    }),
    (rows) =>
      rows.map(({ commandMode, computerUse, cpuPercent, memoryPercent, ...machine }) => ({
        ...machine,
        ...(commandMode === null ? undefined : { commandMode }),
        ...(computerUse === null ? undefined : { computerUse }),
        ...(cpuPercent === null || memoryPercent === null
          ? undefined
          : { usage: { cpu: cpuPercent, memory: memoryPercent } }),
      })),
  );
}
