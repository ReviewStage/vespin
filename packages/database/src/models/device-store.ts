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
  inArray,
  isNotNull,
  isNull,
  lt,
  lte,
  ne,
  or,
  type SQL,
  sql,
} from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import { Array as Arr, DateTime, Effect, Option, Schema, Struct } from "effect";
import { SqlClient, SqlSchema } from "effect/sql";
import {
  AccountDatabaseSchema,
  DeviceDatabaseSchema,
  MemberDatabaseSchema,
} from "../core/member-database.js";
import { Database, type DatabaseServices, queryBuilder, type StoreFailure } from "../core/query.js";
import type { AccountDatabase, DeviceDatabase, MemberDatabase } from "../core/scoped-db.js";
import { TXID_RETURNING, TxidRowSchema } from "../core/txid.js";
import { member } from "../schemas/auth.js";
import { device } from "../schemas/device.js";
import { recordDeviceBeat, seenSince, withLatestBeat } from "./device-presence.js";
import { armDueCheck, DUE_CHECK_KIND, transactionArmingDueChecks } from "./due-checks.js";
import { deviceTakesVmRequests, markHostSandboxesOnDeviceDeleted } from "./host-sandboxes.js";
import { devicesHeard, MACHINE_LISTENER_FRESH_MS } from "./machine-listeners.js";
import { workspaceReachableBy } from "./workspace-store.js";

type DeviceEffect<A> = Effect.Effect<A, StoreFailure, DatabaseServices>;

const DeviceKeySchema = Schema.Struct({ userId: Schema.String, id: Schema.String });

const OwnDeviceKeySchema = Schema.Struct({ db: MemberDatabaseSchema, id: Schema.String });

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

const DEVICE_COLUMNS = {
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
};

const laidOutHost = and(
  isNotNull(device.home),
  isNotNull(device.tempFolder),
  isNotNull(device.attachmentsFolder),
  isNull(device.removedAt),
);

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

export const awayOnceReturned = (now: Date): SQL =>
  sql`case when ${device.removedAt} is not null then ${now}::timestamptz else ${device.awayAt} end`;

const lockHostOnline = SqlSchema.findAll({
  Request: DeviceKeySchema,
  Result: Schema.Struct({ online: Schema.Boolean }),
  execute: ({ userId, id }) =>
    Database.use((db) =>
      db
        .select({ online: sql<boolean>`${hostStandsOnline}` })
        .from(device)
        .where(and(eq(device.id, id), eq(device.userId, userId)))
        .for("update"),
    ),
});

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

const takesVmAgents = sql<boolean>`${and(deviceTakesVmRequests, isNull(device.agentsPausedAt))}`;

const findBeating = SqlSchema.findOneOption({
  Request: Schema.Struct({ db: DeviceDatabaseSchema }),
  Result: Schema.Struct({
    away: Schema.Boolean,
    phase: Schema.NullOr(Schema.String),
    failure: Schema.NullOr(Schema.String),
    takesVmAgents: Schema.Boolean,
  }),
  execute: ({ db }) =>
    db.selectOwnDevices({
      away: sql<boolean>`${device.awayAt} is not null`,
      phase: device.updatePhase,
      failure: device.updateFailure,
      takesVmAgents,
    }),
});

const touchDevice = SqlSchema.findAll({
  Request: Schema.Struct({
    db: DeviceDatabaseSchema,
    now: Schema.Date,
    updating: Schema.UndefinedOr(
      Schema.Struct({
        phase: Schema.NullOr(hostUpdateSchema),
        failure: Schema.NullOr(Schema.String),
      }),
    ),
  }),
  Result: Schema.Struct({
    wasAway: Schema.Boolean,
    takesVmAgents: Schema.Boolean,
  }),
  execute: ({ db, now, updating }) =>
    Database.use((all) => {
      const prior = all.$with("prior").as(
        db
          .selectOwnDevices({
            id: device.id,
            wasAway: sql<boolean>`${device.awayAt} is not null`.as("was_away"),
          })
          .for("update"),
      );

      return all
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
        .returning({
          wasAway: prior.wasAway,
          takesVmAgents,
        });
    }),
});

const SeenDeviceSchema = Schema.Struct({
  id: Schema.String,
  userId: Schema.String,
  lastSeenAt: Schema.Date,
});

const SEEN_DEVICE_COLUMNS = {
  id: device.id,
  userId: device.userId,
  lastSeenAt: device.lastSeenAt,
};

const findAwayDue = SqlSchema.findOneOption({
  Request: Schema.Struct({ id: Schema.String }),
  Result: SeenDeviceSchema,
  execute: ({ id }) =>
    Database.use((db) =>
      db
        .select(SEEN_DEVICE_COLUMNS)
        .from(device)
        .where(and(eq(device.id, id), hostStandsOnline)),
    ),
});

const markOneAway = SqlSchema.findAll({
  Request: Schema.Struct({
    id: Schema.String,
    now: Schema.Date,
    lastSeenAt: Schema.Date,
    staleBy: Schema.Date,
  }),
  Result: Schema.Struct({ id: Schema.String }),
  execute: ({ id, now, lastSeenAt, staleBy }) =>
    Database.use((db) =>
      db
        .update(device)
        .set({ awayAt: now, lastSeenAt })
        .where(and(eq(device.id, id), hostStandsOnline, lte(device.lastSeenAt, staleBy)))
        .returning({ id: device.id }),
    ),
});

const findOverdueAway = SqlSchema.findAll({
  Request: Schema.Struct({ staleBefore: Schema.Date }),
  Result: SeenDeviceSchema,
  execute: ({ staleBefore }) =>
    Database.use((db) =>
      db
        .select(SEEN_DEVICE_COLUMNS)
        .from(device)
        .where(and(hostStandsOnline, lt(device.lastSeenAt, staleBefore))),
    ),
});

const findSeen = SqlSchema.findAll({
  Request: Schema.Struct({ db: MemberDatabaseSchema }),
  Result: DeviceSchema,
  execute: ({ db }) => db.selectOwnDevices(DEVICE_COLUMNS, laidOutHost),
});

const findNamed = SqlSchema.findAll({
  Request: Schema.Struct({ ids: Schema.Array(Schema.String) }),
  Result: DeviceSchema,
  execute: ({ ids }) =>
    Database.use((db) =>
      db
        .select(DEVICE_COLUMNS)
        .from(device)
        .where(inArray(device.id, [...ids])),
    ),
});

const findLayout = SqlSchema.findOneOption({
  Request: Schema.Struct({ db: AccountDatabaseSchema, id: Schema.String }),
  Result: DeviceLaidOutSchema,
  execute: ({ db, id }) =>
    db.selectOwnDevices(
      {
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
      },
      and(
        eq(device.id, id),
        isNotNull(device.home),
        isNotNull(device.claudeExecutable),
        isNotNull(device.tempFolder),
        isNotNull(device.attachmentsFolder),
        isNull(device.removedAt),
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
            awayAt: awayOnceReturned(now),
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
    ...OwnDeviceKeySchema.fields,
    looks: Schema.Array(allowedAppLookSchema),
  }),
  Result: Schema.Struct({ id: Schema.String }),
  execute: ({ db, id, looks }) =>
    db.updateOwnDevices({ allowedAppLooks: looks }, eq(device.id, id)).returning({ id: device.id }),
});

const writeSettings = SqlSchema.findAll({
  Request: Schema.Struct({
    ...OwnDeviceKeySchema.fields,
    commandMode: machineCommandModeSchema,
    alwaysAllowedApps: Schema.Array(Schema.String),
    computerUse: Schema.UndefinedOr(Schema.Boolean),
  }),
  Result: Schema.Struct({ id: Schema.String }),
  execute: ({ db, id, commandMode, alwaysAllowedApps, computerUse }) =>
    db
      .updateOwnDevices(
        {
          commandMode,
          alwaysAllowedApps,
          ...(computerUse === undefined ? undefined : { computerUse }),
        },
        eq(device.id, id),
      )
      .returning({ id: device.id }),
});

const changeSettings = SqlSchema.findAll({
  Request: Schema.Struct({
    ...OwnDeviceKeySchema.fields,
    commandMode: Schema.UndefinedOr(machineCommandModeSchema),
    computerUse: Schema.UndefinedOr(Schema.Boolean),
    removeApp: Schema.UndefinedOr(Schema.String),
    addApp: Schema.UndefinedOr(Schema.String),
  }),
  Result: TxidRowSchema,
  execute: ({ db, id, commandMode, computerUse, removeApp, addApp }) =>
    db
      .updateOwnDevices(
        {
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
        },
        and(eq(device.id, id), isNull(device.removedAt), isNotNull(device.commandMode)),
      )
      .returning(TXID_RETURNING),
});

const writeAgentsPaused = SqlSchema.findAll({
  Request: Schema.Struct({ ...OwnDeviceKeySchema.fields, pausedAt: Schema.NullOr(Schema.Date) }),
  Result: TxidRowSchema,
  execute: ({ db, id, pausedAt }) =>
    db
      .updateOwnDevices(
        { agentsPausedAt: pausedAt },
        and(eq(device.id, id), isNull(device.removedAt)),
      )
      .returning(TXID_RETURNING),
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
  Request: OwnDeviceKeySchema,
  execute: ({ db, id }) =>
    db.updateOwnDevices({ isDefault: false }, and(eq(device.isDefault, true), ne(device.id, id))),
});

const markDefault = SqlSchema.void({
  Request: OwnDeviceKeySchema,
  execute: ({ db, id }) => db.updateOwnDevices({ isDefault: true }, eq(device.id, id)),
});

const stampMachineRemoved = SqlSchema.findAll({
  Request: Schema.Struct({ ...OwnDeviceKeySchema.fields, now: Schema.Date }),
  Result: TxidRowSchema,
  execute: ({ db, id, now }) =>
    db
      .updateOwnDevices(
        { removedAt: now, secretHash: null },
        and(eq(device.id, id), isNull(device.removedAt)),
      )
      .returning(TXID_RETURNING),
});

const listenerStandsOnline: SQL | undefined = and(
  isNull(device.commandsAwayAt),
  isNull(device.removedAt),
);

const markOneCommandsAway = SqlSchema.findAll({
  Request: Schema.Struct({ id: Schema.String, now: Schema.Date }),
  Result: Schema.Struct({ id: Schema.String }),
  execute: ({ id, now }) =>
    Database.use((db) =>
      db
        .update(device)
        .set({ commandsAwayAt: now })
        .where(and(eq(device.id, id), listenerStandsOnline))
        .returning({ id: device.id }),
    ),
});

const findCommandsOnline = SqlSchema.findAll({
  Request: Schema.Void,
  Result: Schema.Struct({ id: Schema.String }),
  execute: () =>
    Database.use((db) =>
      db
        .select({ id: device.id })
        .from(device)
        .where(and(listenerStandsOnline, isNotNull(device.commandMode)))
        .orderBy(asc(device.id)),
    ),
});

const findAllowedApps = SqlSchema.findAll({
  Request: Schema.Struct({ db: MemberDatabaseSchema }),
  Result: Schema.Struct({
    id: Schema.String,
    name: Schema.String,
    alwaysAllowedApps: Schema.Array(Schema.String),
    allowedAppLooks: Schema.NullOr(Schema.Array(allowedAppLookSchema)),
  }),
  execute: ({ db }) =>
    db
      .selectOwnDevices(
        {
          id: device.id,
          name: device.name,
          alwaysAllowedApps: sql<readonly string[]>`${device.alwaysAllowedApps}`,
          allowedAppLooks: device.allowedAppLooks,
        },
        and(isNotNull(device.alwaysAllowedApps), isNull(device.removedAt)),
      )
      .orderBy(device.name, device.id),
});

const findWorkspaceMachines = SqlSchema.findAll({
  Request: Schema.Struct({
    readerId: Schema.String,
    workspaceId: Schema.String,
    memberId: Schema.NullOr(Schema.String),
  }),
  Result: Schema.Struct({
    id: Schema.String,
    name: Schema.String,
    platform: Schema.Literals(Object.values(DEVICE_PLATFORM)),
    userId: Schema.String,
    hostOnline: Schema.Boolean,
    commandMode: Schema.NullOr(machineCommandModeSchema),
    computerUse: Schema.NullOr(Schema.Boolean),
  }),
  execute: ({ readerId, workspaceId, memberId }) =>
    Database.use((db) =>
      db
        .select({
          id: device.id,
          name: device.name,
          platform: device.platform,
          userId: device.userId,
          hostOnline: sql<boolean>`(${device.home} is not null and ${device.awayAt} is null)`,
          commandMode: device.commandMode,
          computerUse: device.computerUse,
        })
        .from(device)
        .innerJoin(
          member,
          and(eq(member.userId, device.userId), eq(member.organizationId, workspaceId)),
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
  return transactionArmingDueChecks(
    Effect.gen(function* () {
      const [prior] = yield* lockHostOnline({ userId, id: registered.id });
      const now = yield* DateTime.nowAsDate;

      const rows = yield* upsertDevice({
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
      });

      if (rows.length === 0) return false;

      if (prior?.online !== true) yield* armHostAway(registered.id, now);

      return true;
    }),
  );
}

export function deviceLayout(
  db: AccountDatabase,
  id: string,
): DeviceEffect<Option.Option<DeviceLaidOut>> {
  return findLayout({ db, id });
}

export interface DeviceUpdating {
  readonly update?: HostUpdate | undefined;
  readonly updateFailure?: string | undefined;
}

export interface DeviceBeaten {
  readonly takesVmAgents: boolean;
}

export function beatDevice(
  db: DeviceDatabase,
  updating?: DeviceUpdating,
): DeviceEffect<Option.Option<DeviceBeaten>> {
  const update = updating?.update ?? null;

  const said =
    updating === undefined
      ? undefined
      : {
          phase: update,
          failure: update === HOST_UPDATE.FAILED ? (updating.updateFailure ?? null) : null,
        };

  return Effect.gen(function* () {
    const now = yield* DateTime.nowAsDate;
    const beating = yield* findBeating({ db });

    if (Option.isNone(beating)) return Option.none();
    yield* recordDeviceBeat({ userId: db.userId, id: db.deviceId }, now);
    const { away, phase, failure } = beating.value;

    if (!away && (said === undefined || (said.phase === phase && said.failure === failure))) {
      return Option.some({ takesVmAgents: beating.value.takesVmAgents });
    }

    const [touched] = yield* touchDevice({ db, now, updating: said });

    if (touched === undefined) return Option.none();

    if (touched.wasAway) yield* armHostAway(db.deviceId, now);

    return Option.some({ takesVmAgents: touched.takesVmAgents });
  });
}

const standingHost = (id: string) =>
  Effect.flatMap(findAwayDue({ id }), (row) =>
    Effect.map(withLatestBeat(Option.toArray(row)), Arr.head),
  );

export function hostAwayDue(id: string): DeviceEffect<Option.Option<Date>> {
  return Effect.map(standingHost(id), (host) => Option.map(host, (row) => row.lastSeenAt));
}

export function markHostAway(id: string, now: number, freshMs: number): DeviceEffect<boolean> {
  return Effect.gen(function* () {
    const staleBy = new Date(now - freshMs);
    const host = yield* standingHost(id);

    if (Option.isNone(host) || host.value.lastSeenAt > staleBy) return false;
    const { lastSeenAt } = host.value;
    const rows = yield* markOneAway({ id, now: new Date(now), lastSeenAt, staleBy });

    return rows.length > 0;
  });
}

export function hostsOverdueAway(
  staleBefore: number,
  limit: number,
): DeviceEffect<readonly { readonly id: string; readonly seenAt: Date }[]> {
  return Effect.gen(function* () {
    const before = new Date(staleBefore);
    const hosts = yield* withLatestBeat(yield* findOverdueAway({ staleBefore: before }));

    return hosts
      .filter((host) => host.lastSeenAt < before)
      .toSorted((one, other) => one.lastSeenAt.getTime() - other.lastSeenAt.getTime())
      .slice(0, limit)
      .map((host) => ({ id: host.id, seenAt: host.lastSeenAt }));
  });
}

const sharer = alias(member, "sharer");

const findTeammatesSeen = SqlSchema.findAll({
  Request: Schema.Struct({ db: MemberDatabaseSchema }),
  Result: Schema.Struct({ ...DeviceSchema.fields, workspaceId: Schema.String }),
  execute: ({ db }) =>
    db
      .selectDevices(
        { ...DEVICE_COLUMNS, workspaceId: member.organizationId },
        and(ne(device.userId, db.userId), laidOutHost, isNull(device.awayAt)),
      )
      .innerJoin(member, eq(member.userId, device.userId))
      .innerJoin(
        sharer,
        and(eq(sharer.organizationId, member.organizationId), eq(sharer.userId, db.userId)),
      )
      .orderBy(asc(device.name), asc(device.id), asc(member.organizationId)),
});

export function teammateDevicesSeenSince(
  db: MemberDatabase,
  since: Date,
): DeviceEffect<readonly (Device & { readonly workspaceId: string })[]> {
  return Effect.flatMap(findTeammatesSeen({ db }), (devices) => seenSince(devices, since));
}

export function devicesSeenSince(db: MemberDatabase, since: Date): DeviceEffect<readonly Device[]> {
  return Effect.map(
    Effect.flatMap(findSeen({ db }), (devices) => seenSince(devices, since)),
    (devices) =>
      devices.toSorted((one, other) => other.lastSeenAt.getTime() - one.lastSeenAt.getTime()),
  );
}

export function devicesNamed(ids: readonly string[]): DeviceEffect<ReadonlyMap<string, Device>> {
  if (ids.length === 0) return Effect.succeed(new Map());

  return Effect.map(
    Effect.flatMap(findNamed({ ids: [...new Set(ids)] }), withLatestBeat),
    (devices) => new Map(devices.map((device) => [device.id, device])),
  );
}

const PlacedDeviceSchema = Schema.Struct({
  id: Schema.String,
  userId: Schema.String,
  name: Schema.String,
  platform: Schema.Literals(Object.values(DEVICE_PLATFORM)),
  seenAt: Schema.Date,
});

export type PlacedDevice = typeof PlacedDeviceSchema.Type;

const findPlaced = SqlSchema.findAll({
  Request: Schema.Struct({ ids: Schema.Array(Schema.String), now: Schema.Date }),
  Result: PlacedDeviceSchema,
  execute: ({ ids, now }) =>
    Database.use((db) =>
      db
        .select({
          id: device.id,
          userId: device.userId,
          name: device.name,
          platform: device.platform,
          seenAt: sql<Date>`case when ${hostStandsOnline} then ${now}::timestamptz else ${device.lastSeenAt} end`,
        })
        .from(device)
        .where(inArray(device.id, [...ids])),
    ),
});

export function placedDevices(
  ids: readonly string[],
): DeviceEffect<ReadonlyMap<string, PlacedDevice>> {
  if (ids.length === 0) return Effect.succeed(new Map());

  return Effect.gen(function* () {
    const now = yield* DateTime.nowAsDate;
    const devices = yield* findPlaced({ ids: [...new Set(ids)], now });

    return new Map(devices.map((placed) => [placed.id, placed]));
  });
}

const { lastSeenAt: _beatless, ...REACHED_COLUMNS } = DEVICE_COLUMNS;

const ReachedDeviceSchema = DeviceSchema.mapFields(Struct.omit(["lastSeenAt"]));

export type ReachedDevice = typeof ReachedDeviceSchema.Type;

const findReachable = SqlSchema.findOneOption({
  Request: Schema.Struct({ readerId: Schema.String, id: Schema.String }),
  Result: ReachedDeviceSchema,
  execute: ({ readerId, id }) =>
    Database.use((db) =>
      db
        .select(REACHED_COLUMNS)
        .from(device)
        .where(
          and(
            eq(device.id, id),
            or(
              eq(device.userId, readerId),
              exists(
                db
                  .select({ one: member.id })
                  .from(member)
                  .innerJoin(sharer, eq(sharer.organizationId, member.organizationId))
                  .where(and(eq(member.userId, device.userId), eq(sharer.userId, readerId))),
              ),
            ),
          ),
        ),
    ),
});

export function deviceReachedBy(
  readerId: string,
  id: string,
): DeviceEffect<Option.Option<ReachedDevice>> {
  return findReachable({ readerId, id });
}

export function joinCommandDevice(
  db: MemberDatabase,
  joining: MachineDeviceJoinRequest,
): DeviceEffect<Option.Option<MachineDeviceSettings>> {
  return Effect.flatMap(DateTime.nowAsDate, (now) =>
    Effect.map(
      joinDevice({
        userId: db.userId,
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

export function allowedAppsOf(db: MemberDatabase): DeviceEffect<readonly MachineAllowedApps[]> {
  return Effect.map(findAllowedApps({ db }), (rows) =>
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
  db: MemberDatabase,
  id: string,
  looks: readonly AllowedAppLook[],
): DeviceEffect<boolean> {
  return Effect.map(writeAppLooks({ db, id, looks }), (rows) => rows.length > 0);
}

export function saveCommandDeviceSettings(
  db: MemberDatabase,
  id: string,
  settings: MachineDeviceSettings,
): DeviceEffect<boolean> {
  return Effect.map(
    writeSettings({
      db,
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
}

function changeAgentsPaused(
  db: MemberDatabase,
  id: string,
  runsAgents: boolean,
): DeviceEffect<string | undefined> {
  return Effect.flatMap(DateTime.nowAsDate, (now) =>
    Effect.map(
      writeAgentsPaused({ db, id, pausedAt: runsAgents ? null : now }),
      ([paused]) => paused?.txid,
    ),
  );
}

export function changeMachine(
  db: MemberDatabase,
  id: string,
  change: MachineChange,
): DeviceEffect<string | undefined> {
  const { runsAgents, ...settings } = change;

  if (runsAgents !== undefined && Object.values(settings).every((each) => each === undefined)) {
    return changeAgentsPaused(db, id, runsAgents);
  }

  const write = Effect.gen(function* () {
    const [changed] = yield* changeSettings({
      db,
      id,
      commandMode: change.commandMode,
      computerUse: change.computerUse,
      removeApp: change.removeApp,
      addApp: change.addApp,
    });

    if (changed === undefined) return undefined;

    if (change.makeDefault === true) {
      yield* clearDefault({ db, id });
      yield* markDefault({ db, id });
    }

    if (runsAgents !== undefined) yield* changeAgentsPaused(db, id, runsAgents);

    return changed.txid;
  });

  return Effect.flatMap(SqlClient.SqlClient, (client) => client.withTransaction(write));
}

export function removeMachine(db: MemberDatabase, id: string): DeviceEffect<string | undefined> {
  const write = Effect.gen(function* () {
    const now = yield* DateTime.nowAsDate;
    const [removed] = yield* stampMachineRemoved({ db, id, now });

    if (removed === undefined) return undefined;
    yield* markHostSandboxesOnDeviceDeleted(db.userId, id);

    return removed.txid;
  });

  return Effect.flatMap(SqlClient.SqlClient, (client) => client.withTransaction(write));
}

export function markCommandsAwayDevice(id: string, now: number): DeviceEffect<boolean> {
  return Effect.map(markOneCommandsAway({ id, now: new Date(now) }), (rows) => rows.length > 0);
}

export function commandDevicesGoneQuiet(limit: number): DeviceEffect<readonly string[]> {
  return Effect.gen(function* () {
    const ids = (yield* findCommandsOnline(undefined)).map((row) => row.id);
    const heard = yield* devicesHeard(ids);

    return ids.filter((id) => !heard.has(id)).slice(0, limit);
  });
}

export interface WorkspaceMachine {
  readonly id: string;
  readonly name: string;
  readonly platform: DevicePlatform;
  readonly userId: string;
  readonly online: boolean;
  readonly commandMode?: MachineCommandMode;
  readonly computerUse?: boolean;
  readonly usage?: MachineUsage;
}

export function workspaceMachinesOf(
  readerId: string,
  workspaceId: string,
  memberId?: string,
): DeviceEffect<readonly WorkspaceMachine[]> {
  return Effect.gen(function* () {
    const rows = yield* findWorkspaceMachines({
      readerId,
      workspaceId,
      memberId: memberId ?? null,
    });

    const heard = yield* devicesHeard(rows.map((row) => row.id));

    return rows.map(({ commandMode, computerUse, hostOnline, ...machine }) => {
      const listener = heard.get(machine.id);

      return {
        ...machine,
        online: hostOnline || listener !== undefined,
        ...(commandMode === null ? undefined : { commandMode }),
        ...(computerUse === null ? undefined : { computerUse }),
        ...(listener?.usage === undefined ? undefined : { usage: listener.usage }),
      };
    });
  });
}
