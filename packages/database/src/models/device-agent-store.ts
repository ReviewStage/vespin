import { AGENT_MACHINE } from "@repo/features/agent-wire";
import {
  DEVICE_AGENT_BOUNDS,
  DEVICE_AGENT_LINE_CAPABILITY,
  DEVICE_AGENT_LINE_KIND,
  DEVICE_AGENT_REQUEST_KIND,
  DEVICE_CAPABILITY,
  DEVICE_LAUNCH_STEPS,
  type DeviceAgentAnswer,
  type DeviceAgentLineKind,
  type DeviceAgentObject,
  type DeviceAgentRequestKind,
  type DeviceLaunchStep,
  deviceAgentAnswerSchema,
  deviceAgentObjectSchema,
  HOST_UPDATE,
} from "@repo/features/device-agent-wire";
import {
  and,
  arrayContains,
  asc,
  desc,
  eq,
  gt,
  inArray,
  isNotNull,
  isNull,
  lt,
  lte,
  or,
  sql,
} from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import { DateTime, Effect, Option, Schema } from "effect";
import { SqlSchema } from "effect/sql";
import { Database, type DatabaseServices, type StoreFailure } from "../core/query.js";
import { agentTable } from "../schemas/agent.js";
import { device } from "../schemas/device.js";
import { deviceAgentLine, deviceAgentRequest } from "../schemas/device-agent.js";
import { conversations } from "../schemas/storage.js";
import { nudgingPurgeOfDeleted } from "./attachment-blob-tombstones.js";

type DeviceAgentEffect<A> = Effect.Effect<A, StoreFailure, DatabaseServices>;

const LineKindSchema = Schema.Literals(Object.values(DEVICE_AGENT_LINE_KIND));

const RequestKindSchema = Schema.Literals(Object.values(DEVICE_AGENT_REQUEST_KIND));

const DeviceRowKeySchema = Schema.Struct({
  userId: Schema.String,
  deviceId: Schema.String,
  id: Schema.String,
});

const WaitingLineSchema = Schema.Struct({
  id: Schema.String,
  agentId: Schema.String,
  seq: Schema.Number,
  kind: LineKindSchema,
  payload: deviceAgentObjectSchema,
});

export type DeviceAgentWaitingLine = typeof WaitingLineSchema.Type;

const ClaimedLineSchema = Schema.Struct({
  ...WaitingLineSchema.fields,
  sealedSecrets: Schema.NullOr(Schema.String),
});

export type DeviceAgentClaimedLine = typeof ClaimedLineSchema.Type & {
  readonly secretsGone: boolean;
};

const WaitingRequestSchema = Schema.Struct({
  id: Schema.String,
  agentId: Schema.String,
  kind: RequestKindSchema,
  args: deviceAgentObjectSchema,
});

export type DeviceAgentWaitingRequest = typeof WaitingRequestSchema.Type;

const AnswerRowSchema = Schema.Struct({
  kind: RequestKindSchema,
  blobKey: Schema.NullOr(Schema.String),
  bytes: Schema.NullOr(Schema.Uint8Array),
});

export type StoredDeviceAgentAnswer = typeof AnswerRowSchema.Type;

const decodeAnswer = Schema.decodeUnknownEffect(deviceAgentAnswerSchema);

const ANSWER_LINE_END = 0x0a;

const UPLOADED_MARK = "1";

export function deviceAgentAnswerBytes(answer: DeviceAgentAnswer): Uint8Array | null {
  const encoder = new TextEncoder();

  if (answer.kind === DEVICE_AGENT_REQUEST_KIND.READ_FILE) return answer.bytes;

  if (answer.kind === DEVICE_AGENT_REQUEST_KIND.UPLOAD_FILE) {
    return encoder.encode(answer.uploaded ? UPLOADED_MARK : "");
  }

  if (answer.kind === DEVICE_AGENT_REQUEST_KIND.FETCH_FILE) {
    return encoder.encode(answer.fetched ? UPLOADED_MARK : "");
  }

  if (answer.kind === DEVICE_AGENT_REQUEST_KIND.PROBE_FILE) {
    const size = encoder.encode(`${answer.size ?? ""}\n`);
    const kept = new Uint8Array(size.byteLength + answer.head.byteLength);
    kept.set(size);
    kept.set(answer.head, size.byteLength);

    return kept;
  }

  return encoder.encode(`${answer.exit}\n${answer.diff}`);
}

interface DiffAnswerRead {
  readonly kind: typeof DEVICE_AGENT_REQUEST_KIND.DIFF_CHECKOUT;
  readonly exit: number;
  readonly diff: string;
}

interface ProbeAnswerRead {
  readonly kind: typeof DEVICE_AGENT_REQUEST_KIND.PROBE_FILE;
  readonly size: number | null;
  readonly head: Uint8Array;
}

interface UploadAnswerRead {
  readonly kind: typeof DEVICE_AGENT_REQUEST_KIND.UPLOAD_FILE;
  readonly uploaded: boolean;
}

interface FetchAnswerRead {
  readonly kind: typeof DEVICE_AGENT_REQUEST_KIND.FETCH_FILE;
  readonly fetched: boolean;
}

function probeOf(kept: Uint8Array): ProbeAnswerRead {
  const line = kept.indexOf(ANSWER_LINE_END);
  const head = new TextDecoder().decode(line === -1 ? kept : kept.subarray(0, line));
  const size = head === "" ? Number.NaN : Number(head);

  return {
    kind: DEVICE_AGENT_REQUEST_KIND.PROBE_FILE,
    size: Number.isSafeInteger(size) && size >= 0 ? size : null,
    head: line === -1 ? new Uint8Array() : kept.slice(line + 1),
  };
}

interface KindBytes {
  readonly kind: DeviceAgentRequestKind;
  readonly bytes: Uint8Array | null;
}

function answerOf(
  row: KindBytes,
): KindBytes | DiffAnswerRead | ProbeAnswerRead | UploadAnswerRead | FetchAnswerRead {
  const bytes = row.bytes ?? new Uint8Array();

  if (row.kind === DEVICE_AGENT_REQUEST_KIND.PROBE_FILE) return probeOf(bytes);

  if (row.kind === DEVICE_AGENT_REQUEST_KIND.UPLOAD_FILE) {
    return { kind: row.kind, uploaded: new TextDecoder().decode(bytes) === UPLOADED_MARK };
  }

  if (row.kind === DEVICE_AGENT_REQUEST_KIND.FETCH_FILE) {
    return { kind: row.kind, fetched: new TextDecoder().decode(bytes) === UPLOADED_MARK };
  }

  if (row.kind !== DEVICE_AGENT_REQUEST_KIND.DIFF_CHECKOUT) return row;
  const kept = new TextDecoder().decode(bytes);
  const line = kept.indexOf("\n");
  const head = line === -1 ? kept : kept.slice(0, line);
  const exit = head === "" ? Number.NaN : Number(head);

  return {
    kind: row.kind,
    exit: Number.isInteger(exit) ? exit : 1,
    diff: line === -1 ? "" : kept.slice(line + 1),
  };
}

const lineBefore = alias(deviceAgentLine, "line_before");

function pinnedAgent(userId: string, agentId: string) {
  return and(
    eq(agentTable.id, agentId),
    eq(agentTable.userId, userId),
    eq(agentTable.machine, AGENT_MACHINE.DEVICE),
    isNull(agentTable.sandboxProvider),
    eq(device.userId, userId),
  );
}

const lineAgentStands = sql`exists (select 1 from ${agentTable} where ${agentTable.id} = ${deviceAgentLine.agentId})`;

const lineTakeable = or(eq(deviceAgentLine.kind, DEVICE_AGENT_LINE_KIND.DISCARD), lineAgentStands);

const DeviceAgentPinSchema = Schema.Struct({
  userId: Schema.String,
  agentId: Schema.String,
  deviceId: Schema.NullOr(Schema.String),
});

export type DeviceAgentPin = typeof DeviceAgentPinSchema.Type;

const DeviceAgentLaunchSchema = Schema.Struct({
  id: Schema.String,
  payload: deviceAgentObjectSchema,
  createdAt: Schema.Date,
  claimed: Schema.Boolean,
  step: Schema.NullOr(Schema.String),
  settled: Schema.Boolean,
  exitCode: Schema.NullOr(Schema.Number),
  stopped: Schema.Boolean,
});

export type DeviceAgentLaunch = typeof DeviceAgentLaunchSchema.Type;

const DeviceAgentSettledLineSchema = Schema.Struct({
  agentId: Schema.String,
  kind: LineKindSchema,
});

export type DeviceAgentSettledLine = typeof DeviceAgentSettledLineSchema.Type;

const DeviceAgentLineStandingSchema = Schema.Struct({
  ...DeviceAgentSettledLineSchema.fields,
  settled: Schema.Boolean,
  exitCode: Schema.NullOr(Schema.Number),
  deviceId: Schema.String,
});

export type DeviceAgentLineStanding = typeof DeviceAgentLineStandingSchema.Type;

const PIN_COLUMNS = {
  userId: agentTable.userId,
  agentId: agentTable.id,
  deviceId: agentTable.deviceId,
};

const findPinOfSession = SqlSchema.findOneOption({
  Request: Schema.Struct({ runtimeSessionId: Schema.String }),
  Result: DeviceAgentPinSchema,
  execute: ({ runtimeSessionId }) =>
    Database.use((db) =>
      db
        .select(PIN_COLUMNS)
        .from(conversations)
        .innerJoin(agentTable, eq(agentTable.conversationId, conversations.id))
        .where(
          and(
            eq(conversations.runtimeSessionId, runtimeSessionId),
            eq(agentTable.machine, AGENT_MACHINE.DEVICE),
            isNull(agentTable.sandboxProvider),
          ),
        )
        .limit(1),
    ),
});

const findPin = SqlSchema.findOneOption({
  Request: Schema.Struct({ agentId: Schema.String }),
  Result: DeviceAgentPinSchema,
  execute: ({ agentId }) =>
    Database.use((db) =>
      db
        .select(PIN_COLUMNS)
        .from(agentTable)
        .where(
          and(
            eq(agentTable.id, agentId),
            eq(agentTable.machine, AGENT_MACHINE.DEVICE),
            isNull(agentTable.sandboxProvider),
          ),
        ),
    ),
});

const findAwaitsUpdate = SqlSchema.findAll({
  Request: Schema.Struct({ userId: Schema.String, agentId: Schema.String }),
  Result: Schema.Struct({ id: Schema.String }),
  execute: ({ userId, agentId }) =>
    Database.use((db) =>
      db
        .select({ id: device.id })
        .from(agentTable)
        .innerJoin(device, eq(device.id, agentTable.deviceId))
        .where(and(pinnedAgent(userId, agentId), eq(device.updatePhase, HOST_UPDATE.WAITING))),
    ),
});

const stopLine = alias(deviceAgentLine, "stop_line");

const laterLine = alias(deviceAgentLine, "later_line");

const findQueuedAfter = SqlSchema.findAll({
  Request: Schema.Struct({
    userId: Schema.String,
    launchId: Schema.String,
    kind: LineKindSchema,
    payload: deviceAgentObjectSchema,
  }),
  Result: Schema.Struct({ id: Schema.String }),
  execute: ({ userId, launchId, kind, payload }) =>
    Database.use((db) =>
      db
        .select({ id: laterLine.id })
        .from(deviceAgentLine)
        .innerJoin(
          laterLine,
          and(
            eq(laterLine.agentId, deviceAgentLine.agentId),
            gt(laterLine.seq, deviceAgentLine.seq),
          ),
        )
        .where(
          and(
            eq(deviceAgentLine.id, launchId),
            eq(deviceAgentLine.userId, userId),
            eq(deviceAgentLine.kind, DEVICE_AGENT_LINE_KIND.LAUNCH),
            eq(laterLine.userId, userId),
            eq(laterLine.kind, kind),
            sql`${laterLine.payload} = ${JSON.stringify(payload)}::jsonb`,
          ),
        )
        .limit(1),
    ),
});

const findLatestLaunch = SqlSchema.findOneOption({
  Request: Schema.Struct({ userId: Schema.String, agentId: Schema.String }),
  Result: DeviceAgentLaunchSchema,
  execute: ({ userId, agentId }) =>
    Database.use((db) =>
      db
        .select({
          id: deviceAgentLine.id,
          payload: deviceAgentLine.payload,
          createdAt: deviceAgentLine.createdAt,
          claimed: sql<boolean>`${deviceAgentLine.claimedAt} is not null`,
          step: deviceAgentLine.launchStep,
          settled: sql<boolean>`${deviceAgentLine.settledAt} is not null`,
          exitCode: deviceAgentLine.exitCode,
          stopped: sql<boolean>`exists (${db
            .select({ one: sql`1` })
            .from(stopLine)
            .where(
              and(
                eq(stopLine.agentId, deviceAgentLine.agentId),
                eq(stopLine.kind, DEVICE_AGENT_LINE_KIND.STOP),
                gt(stopLine.seq, deviceAgentLine.seq),
              ),
            )})`,
        })
        .from(deviceAgentLine)
        .where(
          and(
            eq(deviceAgentLine.userId, userId),
            eq(deviceAgentLine.agentId, agentId),
            eq(deviceAgentLine.kind, DEVICE_AGENT_LINE_KIND.LAUNCH),
          ),
        )
        .orderBy(desc(deviceAgentLine.seq))
        .limit(1),
    ),
});

const findLineStanding = SqlSchema.findOneOption({
  Request: Schema.Struct({ userId: Schema.String, id: Schema.String }),
  Result: DeviceAgentLineStandingSchema,
  execute: ({ userId, id }) =>
    Database.use((db) =>
      db
        .select({
          settled: sql<boolean>`${deviceAgentLine.settledAt} is not null`,
          exitCode: deviceAgentLine.exitCode,
          agentId: deviceAgentLine.agentId,
          deviceId: deviceAgentLine.deviceId,
          kind: deviceAgentLine.kind,
        })
        .from(deviceAgentLine)
        .where(and(eq(deviceAgentLine.id, id), eq(deviceAgentLine.userId, userId))),
    ),
});

const insertLine = SqlSchema.findAll({
  Request: Schema.Struct({
    id: Schema.UndefinedOr(Schema.String),
    userId: Schema.String,
    agentId: Schema.String,
    kind: LineKindSchema,
    payload: deviceAgentObjectSchema,
    sealedSecrets: Schema.NullOr(Schema.String),
    capability: Schema.UndefinedOr(Schema.Literals(Object.values(DEVICE_CAPABILITY))),
    now: Schema.Date,
  }),
  Result: Schema.Struct({ id: Schema.String, seq: Schema.Number }),
  execute: ({ id, userId, agentId, kind, payload, sealedSecrets, capability, now }) =>
    Database.use((db) =>
      db
        .insert(deviceAgentLine)
        .select((qb) =>
          qb
            .select({
              id: sql<string>`coalesce(${id ?? null}::uuid, gen_random_uuid())`.as("id"),
              agentId: sql<string>`${agentTable.id}`.as("agent_id"),
              userId: sql<string>`${agentTable.userId}`.as("user_id"),
              deviceId: sql<string>`${device.id}`.as("device_id"),
              kind: sql<DeviceAgentLineKind>`${kind}`.as("kind"),
              payload: sql<DeviceAgentObject>`${JSON.stringify(payload)}::jsonb`.as("payload"),
              sealedSecrets: sql<string | null>`${sealedSecrets}::text`.as("sealed_secrets"),
              createdAt: sql<Date>`${now}::timestamptz`.as("created_at"),
            })
            .from(agentTable)
            .innerJoin(device, eq(device.id, agentTable.deviceId))
            .where(
              capability === undefined
                ? pinnedAgent(userId, agentId)
                : and(
                    pinnedAgent(userId, agentId),
                    arrayContains(device.capabilities, [capability]),
                  ),
            ),
        )
        .returning({ id: deviceAgentLine.id, seq: deviceAgentLine.seq }),
    ),
});

const insertGoneDiscard = SqlSchema.findAll({
  Request: Schema.Struct({
    userId: Schema.String,
    agentId: Schema.String,
    deviceId: Schema.String,
    now: Schema.Date,
  }),
  Result: Schema.Struct({ id: Schema.String }),
  execute: ({ userId, agentId, deviceId, now }) =>
    Database.use((db) =>
      db
        .insert(deviceAgentLine)
        .select((qb) =>
          qb
            .select({
              id: sql<string>`gen_random_uuid()`.as("id"),
              agentId: sql<string>`${agentId}::uuid`.as("agent_id"),
              userId: sql<string>`${device.userId}`.as("user_id"),
              deviceId: sql<string>`${device.id}`.as("device_id"),
              kind: sql<DeviceAgentLineKind>`${DEVICE_AGENT_LINE_KIND.DISCARD}`.as("kind"),
              payload: sql<DeviceAgentObject>`'{}'::jsonb`.as("payload"),
              sealedSecrets: sql<string | null>`null::text`.as("sealed_secrets"),
              createdAt: sql<Date>`${now}::timestamptz`.as("created_at"),
            })
            .from(device)
            .where(
              and(
                eq(device.id, deviceId),
                eq(device.userId, userId),
                arrayContains(device.capabilities, [DEVICE_CAPABILITY.DISCARD]),
              ),
            ),
        )
        .returning({ id: deviceAgentLine.id }),
    ),
});

const findWaitingLines = SqlSchema.findAll({
  Request: Schema.Struct({ userId: Schema.String, deviceId: Schema.String }),
  Result: WaitingLineSchema,
  execute: ({ userId, deviceId }) =>
    Database.use((db) => {
      const inOrder = sql`over (order by ${deviceAgentLine.seq})`;

      const waiting = db
        .select({
          id: deviceAgentLine.id,
          agentId: deviceAgentLine.agentId,
          seq: deviceAgentLine.seq,
          kind: deviceAgentLine.kind,
          payload: deviceAgentLine.payload,
          place: sql<number>`row_number() ${inOrder}`.as("place"),
          through: sql<number>`sum(octet_length(${deviceAgentLine.payload}::text)) ${inOrder}`.as(
            "through",
          ),
        })
        .from(deviceAgentLine)
        .where(
          and(
            eq(deviceAgentLine.userId, userId),
            eq(deviceAgentLine.deviceId, deviceId),
            isNull(deviceAgentLine.claimedAt),
            lineTakeable,
          ),
        )
        .as("waiting");

      return db
        .select({
          id: waiting.id,
          agentId: waiting.agentId,
          seq: waiting.seq,
          kind: waiting.kind,
          payload: waiting.payload,
        })
        .from(waiting)
        .where(
          or(eq(waiting.place, 1), lte(waiting.through, DEVICE_AGENT_BOUNDS.MAX_LINES_READ_BYTES)),
        )
        .orderBy(asc(waiting.seq));
    }),
});

const claimLine = SqlSchema.findOneOption({
  Request: Schema.Struct({
    ...DeviceRowKeySchema.fields,
    claimToken: Schema.NullOr(Schema.String),
    now: Schema.Date,
  }),
  Result: ClaimedLineSchema,
  execute: ({ userId, deviceId, id, claimToken, now }) =>
    Database.use((db) =>
      db
        .update(deviceAgentLine)
        .set({ claimedAt: now, claimToken, sealedSecrets: null })
        .from(lineBefore)
        .where(
          and(
            eq(lineBefore.id, deviceAgentLine.id),
            eq(deviceAgentLine.id, id),
            eq(deviceAgentLine.userId, userId),
            eq(deviceAgentLine.deviceId, deviceId),
            isNull(deviceAgentLine.claimedAt),
            lineTakeable,
          ),
        )
        .returning({
          id: deviceAgentLine.id,
          agentId: deviceAgentLine.agentId,
          seq: deviceAgentLine.seq,
          kind: deviceAgentLine.kind,
          payload: deviceAgentLine.payload,
          sealedSecrets: lineBefore.sealedSecrets,
        }),
    ),
});

const findClaimedUnder = SqlSchema.findOneOption({
  Request: Schema.Struct({ ...DeviceRowKeySchema.fields, claimToken: Schema.String }),
  Result: WaitingLineSchema,
  execute: ({ userId, deviceId, id, claimToken }) =>
    Database.use((db) =>
      db
        .select({
          id: deviceAgentLine.id,
          agentId: deviceAgentLine.agentId,
          seq: deviceAgentLine.seq,
          kind: deviceAgentLine.kind,
          payload: deviceAgentLine.payload,
        })
        .from(deviceAgentLine)
        .where(
          and(
            eq(deviceAgentLine.id, id),
            eq(deviceAgentLine.userId, userId),
            eq(deviceAgentLine.deviceId, deviceId),
            eq(deviceAgentLine.claimToken, claimToken),
            isNotNull(deviceAgentLine.claimedAt),
            isNull(deviceAgentLine.settledAt),
          ),
        ),
    ),
});

const LAUNCH_STEP_ORDER = sql`array[${sql.join(
  DEVICE_LAUNCH_STEPS.map((step) => sql`${step}`),
  sql`, `,
)}]::text[]`;

const launchHeld = ({ userId, deviceId, id }: typeof DeviceRowKeySchema.Type) =>
  and(
    eq(deviceAgentLine.id, id),
    eq(deviceAgentLine.userId, userId),
    eq(deviceAgentLine.deviceId, deviceId),
    eq(deviceAgentLine.kind, DEVICE_AGENT_LINE_KIND.LAUNCH),
    isNotNull(deviceAgentLine.claimedAt),
    isNull(deviceAgentLine.settledAt),
  );

const advanceLaunchStep = SqlSchema.findAll({
  Request: Schema.Struct({
    ...DeviceRowKeySchema.fields,
    step: Schema.Literals(DEVICE_LAUNCH_STEPS),
  }),
  Result: Schema.Struct({ agentId: Schema.String }),
  execute: ({ step, ...key }) =>
    Database.use((db) =>
      db
        .update(deviceAgentLine)
        .set({ launchStep: step })
        .where(
          and(
            launchHeld(key),
            or(
              isNull(deviceAgentLine.launchStep),
              sql`array_position(${LAUNCH_STEP_ORDER}, ${deviceAgentLine.launchStep}) < array_position(${LAUNCH_STEP_ORDER}, ${step}::text)`,
            ),
          ),
        )
        .returning({ agentId: deviceAgentLine.agentId }),
    ),
});

const findLaunchHeld = SqlSchema.findAll({
  Request: DeviceRowKeySchema,
  Result: Schema.Struct({ agentId: Schema.String }),
  execute: (key) =>
    Database.use((db) =>
      db.select({ agentId: deviceAgentLine.agentId }).from(deviceAgentLine).where(launchHeld(key)),
    ),
});

const writeLineSettled = SqlSchema.findAll({
  Request: Schema.Struct({
    ...DeviceRowKeySchema.fields,
    exitCode: Schema.NullOr(Schema.Number),
    now: Schema.Date,
  }),
  Result: DeviceAgentSettledLineSchema,
  execute: ({ userId, deviceId, id, exitCode, now }) =>
    Database.use((db) =>
      db
        .update(deviceAgentLine)
        .set({ settledAt: now, exitCode })
        .where(
          and(
            eq(deviceAgentLine.id, id),
            eq(deviceAgentLine.userId, userId),
            eq(deviceAgentLine.deviceId, deviceId),
            isNotNull(deviceAgentLine.claimedAt),
            isNull(deviceAgentLine.settledAt),
          ),
        )
        .returning({ agentId: deviceAgentLine.agentId, kind: deviceAgentLine.kind }),
    ),
});

const insertRequest = SqlSchema.findAll({
  Request: Schema.Struct({
    userId: Schema.String,
    id: Schema.String,
    agentId: Schema.String,
    kind: RequestKindSchema,
    args: deviceAgentObjectSchema,
    now: Schema.Date,
  }),
  Result: Schema.Struct({ id: Schema.String }),
  execute: ({ userId, id, agentId, kind, args, now }) =>
    Database.use((db) =>
      db
        .insert(deviceAgentRequest)
        .select((qb) =>
          qb
            .select({
              id: sql<string>`${id}::uuid`.as("id"),
              agentId: sql<string>`${agentTable.id}`.as("agent_id"),
              userId: sql<string>`${agentTable.userId}`.as("user_id"),
              deviceId: sql<string>`${device.id}`.as("device_id"),
              kind: sql<DeviceAgentRequestKind>`${kind}`.as("kind"),
              args: sql<DeviceAgentObject>`${JSON.stringify(args)}::jsonb`.as("args"),
              createdAt: sql<Date>`${now}::timestamptz`.as("created_at"),
            })
            .from(agentTable)
            .innerJoin(device, eq(device.id, agentTable.deviceId))
            .where(pinnedAgent(userId, agentId)),
        )
        .returning({ id: deviceAgentRequest.id }),
    ),
});

function requestWaiting(userId: string, deviceId: string) {
  return and(
    eq(deviceAgentRequest.userId, userId),
    eq(deviceAgentRequest.deviceId, deviceId),
    isNull(deviceAgentRequest.claimedAt),
    inArray(deviceAgentRequest.kind, Object.values(DEVICE_AGENT_REQUEST_KIND)),
  );
}

const findWaitingRequests = SqlSchema.findAll({
  Request: Schema.Struct({ userId: Schema.String, deviceId: Schema.String }),
  Result: WaitingRequestSchema,
  execute: ({ userId, deviceId }) =>
    Database.use((db) =>
      db
        .select({
          id: deviceAgentRequest.id,
          agentId: deviceAgentRequest.agentId,
          kind: deviceAgentRequest.kind,
          args: deviceAgentRequest.args,
        })
        .from(deviceAgentRequest)
        .where(requestWaiting(userId, deviceId))
        .orderBy(asc(deviceAgentRequest.createdAt)),
    ),
});

const claimRequest = SqlSchema.findOneOption({
  Request: Schema.Struct({ ...DeviceRowKeySchema.fields, now: Schema.Date }),
  Result: WaitingRequestSchema,
  execute: ({ userId, deviceId, id, now }) =>
    Database.use((db) =>
      db
        .update(deviceAgentRequest)
        .set({ claimedAt: now })
        .where(and(eq(deviceAgentRequest.id, id), requestWaiting(userId, deviceId)))
        .returning({
          id: deviceAgentRequest.id,
          agentId: deviceAgentRequest.agentId,
          kind: deviceAgentRequest.kind,
          args: deviceAgentRequest.args,
        }),
    ),
});

const writeAnswer = SqlSchema.findAll({
  Request: Schema.Struct({
    ...DeviceRowKeySchema.fields,
    blobKey: Schema.NullOr(Schema.String),
    byteCount: Schema.NullOr(Schema.Number),
    now: Schema.Date,
  }),
  Result: Schema.Struct({ id: Schema.String }),
  execute: ({ userId, deviceId, id, blobKey, byteCount, now }) =>
    Database.use((db) =>
      db
        .update(deviceAgentRequest)
        .set({ settledAt: now, bytesBlobKey: blobKey, byteCount })
        .where(
          and(
            eq(deviceAgentRequest.id, id),
            eq(deviceAgentRequest.userId, userId),
            eq(deviceAgentRequest.deviceId, deviceId),
            isNotNull(deviceAgentRequest.claimedAt),
            isNull(deviceAgentRequest.settledAt),
          ),
        )
        .returning({ id: deviceAgentRequest.id }),
    ),
});

const findAnswer = SqlSchema.findOneOption({
  Request: Schema.Struct({ userId: Schema.String, id: Schema.String }),
  Result: AnswerRowSchema,
  execute: ({ userId, id }) =>
    Database.use((db) =>
      db
        .select({
          kind: deviceAgentRequest.kind,
          blobKey: deviceAgentRequest.bytesBlobKey,
          bytes: deviceAgentRequest.bytes,
        })
        .from(deviceAgentRequest)
        .where(
          and(
            eq(deviceAgentRequest.id, id),
            eq(deviceAgentRequest.userId, userId),
            isNotNull(deviceAgentRequest.settledAt),
          ),
        ),
    ),
});

const DeletedRequestSchema = Schema.Struct({ blobKey: Schema.NullOr(Schema.String) });

const deleteRequest = SqlSchema.findAll({
  Request: Schema.Struct({ userId: Schema.String, id: Schema.String }),
  Result: DeletedRequestSchema,
  execute: ({ userId, id }) =>
    Database.use((db) =>
      db
        .delete(deviceAgentRequest)
        .where(and(eq(deviceAgentRequest.id, id), eq(deviceAgentRequest.userId, userId)))
        .returning({ blobKey: deviceAgentRequest.bytesBlobKey }),
    ),
});

const deleteUnclaimedLine = SqlSchema.void({
  Request: Schema.Struct({ userId: Schema.String, id: Schema.String }),
  execute: ({ userId, id }) =>
    Database.use((db) =>
      db
        .delete(deviceAgentLine)
        .where(
          and(
            eq(deviceAgentLine.id, id),
            eq(deviceAgentLine.userId, userId),
            isNull(deviceAgentLine.claimedAt),
          ),
        ),
    ),
});

const deleteUnclaimedInput = SqlSchema.void({
  Request: Schema.Struct({ userId: Schema.String, agentId: Schema.String }),
  execute: ({ userId, agentId }) =>
    Database.use((db) =>
      db
        .delete(deviceAgentLine)
        .where(
          and(
            eq(deviceAgentLine.userId, userId),
            eq(deviceAgentLine.agentId, agentId),
            inArray(deviceAgentLine.kind, [
              DEVICE_AGENT_LINE_KIND.LAUNCH,
              DEVICE_AGENT_LINE_KIND.MESSAGE,
            ]),
            isNull(deviceAgentLine.claimedAt),
          ),
        ),
    ),
});

const deleteExpiredLines = SqlSchema.void({
  Request: Schema.Struct({ userId: Schema.String, before: Schema.Date }),
  execute: ({ userId, before }) =>
    Database.use((db) =>
      db
        .delete(deviceAgentLine)
        .where(
          and(
            eq(deviceAgentLine.userId, userId),
            lt(deviceAgentLine.createdAt, before),
            or(isNull(deviceAgentLine.claimedAt), isNotNull(deviceAgentLine.settledAt)),
          ),
        ),
    ),
});

const findOpenLaunches = SqlSchema.findAll({
  Request: Schema.Struct({ userId: Schema.String, deviceId: Schema.String }),
  Result: Schema.Struct({ id: Schema.String }),
  execute: ({ userId, deviceId }) =>
    Database.use((db) =>
      db
        .select({ id: deviceAgentLine.id })
        .from(deviceAgentLine)
        .where(
          and(
            eq(deviceAgentLine.userId, userId),
            eq(deviceAgentLine.deviceId, deviceId),
            eq(deviceAgentLine.kind, DEVICE_AGENT_LINE_KIND.LAUNCH),
            isNull(deviceAgentLine.settledAt),
            lineAgentStands,
            sql`not exists (${db
              .select({ one: sql`1` })
              .from(stopLine)
              .where(
                and(
                  eq(stopLine.agentId, deviceAgentLine.agentId),
                  eq(stopLine.kind, DEVICE_AGENT_LINE_KIND.STOP),
                  gt(stopLine.seq, deviceAgentLine.seq),
                ),
              )})`,
          ),
        )
        .orderBy(asc(deviceAgentLine.seq)),
    ),
});

const findLiveAgents = SqlSchema.findAll({
  Request: Schema.Struct({ userId: Schema.String, deviceId: Schema.String }),
  Result: Schema.Struct({ id: Schema.String }),
  execute: ({ userId, deviceId }) =>
    Database.use((db) =>
      db
        .select({ id: agentTable.id })
        .from(agentTable)
        .where(
          and(
            eq(agentTable.userId, userId),
            eq(agentTable.deviceId, deviceId),
            isNull(agentTable.archivedAt),
          ),
        )
        .orderBy(asc(agentTable.createdAt), asc(agentTable.id)),
    ),
});

function lapsedLaunch(seenBefore: Date) {
  return and(
    eq(deviceAgentLine.kind, DEVICE_AGENT_LINE_KIND.LAUNCH),
    isNull(deviceAgentLine.settledAt),
    eq(device.id, deviceAgentLine.deviceId),
    lt(device.lastSeenAt, seenBefore),
  );
}

const writeLapsedSettled = SqlSchema.findAll({
  Request: Schema.Struct({
    userId: Schema.String,
    id: Schema.String,
    seenBefore: Schema.Date,
    now: Schema.Date,
  }),
  Result: Schema.Struct({ agentId: Schema.String }),
  execute: ({ userId, id, seenBefore, now }) =>
    Database.use((db) =>
      db
        .update(deviceAgentLine)
        .set({
          settledAt: now,
          exitCode: null,
          claimedAt: sql`coalesce(${deviceAgentLine.claimedAt}, ${now}::timestamptz)`,
          sealedSecrets: null,
        })
        .from(device)
        .where(
          and(
            eq(deviceAgentLine.id, id),
            eq(deviceAgentLine.userId, userId),
            lapsedLaunch(seenBefore),
          ),
        )
        .returning({ agentId: deviceAgentLine.agentId }),
    ),
});

const writeGoneSettled = SqlSchema.void({
  Request: Schema.Struct({
    userId: Schema.String,
    deviceIds: Schema.Array(Schema.String),
    now: Schema.Date,
  }),
  execute: ({ userId, deviceIds, now }) =>
    Database.use((db) =>
      db
        .update(deviceAgentLine)
        .set({
          settledAt: now,
          exitCode: null,
          claimedAt: sql`coalesce(${deviceAgentLine.claimedAt}, ${now}::timestamptz)`,
          sealedSecrets: null,
        })
        .where(
          and(
            eq(deviceAgentLine.userId, userId),
            inArray(deviceAgentLine.deviceId, [...deviceIds]),
            eq(deviceAgentLine.kind, DEVICE_AGENT_LINE_KIND.LAUNCH),
            isNull(deviceAgentLine.settledAt),
          ),
        ),
    ),
});

const deleteExpiredRequests = SqlSchema.findAll({
  Request: Schema.Struct({ userId: Schema.String, before: Schema.Date }),
  Result: DeletedRequestSchema,
  execute: ({ userId, before }) =>
    Database.use((db) =>
      db
        .delete(deviceAgentRequest)
        .where(and(eq(deviceAgentRequest.userId, userId), lt(deviceAgentRequest.createdAt, before)))
        .returning({ blobKey: deviceAgentRequest.bytesBlobKey }),
    ),
});

export function queueDeviceAgentLine(
  userId: string,
  line: {
    readonly id?: string;
    readonly agentId: string;
    readonly kind: DeviceAgentLineKind;
    readonly payload: DeviceAgentObject;
    readonly sealedSecrets?: string;
  },
): DeviceAgentEffect<Option.Option<{ readonly id: string; readonly seq: number }>> {
  return Effect.flatMap(DateTime.nowAsDate, (now) =>
    Effect.map(
      insertLine({
        id: line.id,
        userId,
        agentId: line.agentId,
        kind: line.kind,
        payload: line.payload,
        sealedSecrets: line.sealedSecrets ?? null,
        capability: DEVICE_AGENT_LINE_CAPABILITY[line.kind],
        now,
      }),
      (rows) => Option.fromNullishOr(rows[0]),
    ),
  );
}

export function queueGoneDeviceAgentDiscard(
  userId: string,
  agent: { readonly agentId: string; readonly deviceId: string },
): DeviceAgentEffect<boolean> {
  return Effect.flatMap(DateTime.nowAsDate, (now) =>
    Effect.map(
      insertGoneDiscard({ userId, agentId: agent.agentId, deviceId: agent.deviceId, now }),
      (rows) => rows.length > 0,
    ),
  );
}

export function deviceAgentOfSession(
  runtimeSessionId: string,
): DeviceAgentEffect<Option.Option<DeviceAgentPin>> {
  return findPinOfSession({ runtimeSessionId });
}

export function deviceAgentPin(agentId: string): DeviceAgentEffect<Option.Option<DeviceAgentPin>> {
  return findPin({ agentId });
}

export function deviceAgentAwaitsUpdate(
  userId: string,
  agentId: string,
): DeviceAgentEffect<boolean> {
  return Effect.map(findAwaitsUpdate({ userId, agentId }), (rows) => rows.length > 0);
}

export function deviceAgentLineQueuedAfter(
  userId: string,
  launchId: string,
  line: { readonly kind: DeviceAgentLineKind; readonly payload: DeviceAgentObject },
): DeviceAgentEffect<boolean> {
  return Effect.map(
    findQueuedAfter({ userId, launchId, kind: line.kind, payload: line.payload }),
    (rows) => rows.length > 0,
  );
}

export function latestDeviceAgentLaunch(
  userId: string,
  agentId: string,
): DeviceAgentEffect<Option.Option<DeviceAgentLaunch>> {
  return findLatestLaunch({ userId, agentId });
}

export function deviceAgentLineStanding(
  userId: string,
  id: string,
): DeviceAgentEffect<Option.Option<DeviceAgentLineStanding>> {
  return findLineStanding({ userId, id });
}

export function deviceAgentLinesWaiting(
  userId: string,
  deviceId: string,
): DeviceAgentEffect<readonly DeviceAgentWaitingLine[]> {
  return findWaitingLines({ userId, deviceId });
}

export function claimDeviceAgentLine(
  userId: string,
  deviceId: string,
  id: string,
  claimToken?: string,
): DeviceAgentEffect<Option.Option<DeviceAgentClaimedLine>> {
  return Effect.gen(function* () {
    const now = yield* DateTime.nowAsDate;
    const claimed = yield* claimLine({ userId, deviceId, id, claimToken: claimToken ?? null, now });

    if (Option.isSome(claimed) || claimToken === undefined) {
      return Option.map(claimed, (line) => ({ ...line, secretsGone: false }));
    }

    const again = yield* findClaimedUnder({ userId, deviceId, id, claimToken });

    return Option.map(again, (line) => ({
      ...line,
      sealedSecrets: null,
      secretsGone: line.kind === DEVICE_AGENT_LINE_KIND.LAUNCH,
    }));
  });
}

export interface SteppedLaunch {
  readonly agentId: string;
  readonly advanced: boolean;
}

export function stepDeviceAgentLaunch(
  userId: string,
  deviceId: string,
  id: string,
  step: DeviceLaunchStep,
): DeviceAgentEffect<Option.Option<SteppedLaunch>> {
  return Effect.gen(function* () {
    const [advanced] = yield* advanceLaunchStep({ userId, deviceId, id, step });

    if (advanced !== undefined) return Option.some({ agentId: advanced.agentId, advanced: true });
    const [held] = yield* findLaunchHeld({ userId, deviceId, id });

    return Option.map(Option.fromNullishOr(held), (line) => ({
      agentId: line.agentId,
      advanced: false,
    }));
  });
}

export function settleDeviceAgentLine(
  userId: string,
  deviceId: string,
  id: string,
  exitCode?: number,
): DeviceAgentEffect<Option.Option<DeviceAgentSettledLine>> {
  return Effect.flatMap(DateTime.nowAsDate, (now) =>
    Effect.map(
      writeLineSettled({ userId, deviceId, id, exitCode: exitCode ?? null, now }),
      (rows) => Option.fromNullishOr(rows[0]),
    ),
  );
}

export function openDeviceAgentLaunches(
  userId: string,
  deviceId: string,
): DeviceAgentEffect<readonly string[]> {
  return Effect.map(findOpenLaunches({ userId, deviceId }), (rows) => rows.map((row) => row.id));
}

export function liveDeviceAgents(
  userId: string,
  deviceId: string,
): DeviceAgentEffect<readonly string[]> {
  return Effect.map(findLiveAgents({ userId, deviceId }), (rows) => rows.map((row) => row.id));
}

export function settleLapsedDeviceAgentLine(
  userId: string,
  id: string,
  seenBefore: Date,
): DeviceAgentEffect<Option.Option<{ readonly agentId: string }>> {
  return Effect.flatMap(DateTime.nowAsDate, (now) =>
    Effect.map(writeLapsedSettled({ userId, id, seenBefore, now }), (rows) =>
      Option.fromNullishOr(rows[0]),
    ),
  );
}

export function settleGoneDeviceAgentLaunches(
  userId: string,
  deviceIds: readonly string[],
): DeviceAgentEffect<void> {
  return Effect.flatMap(DateTime.nowAsDate, (now) => writeGoneSettled({ userId, deviceIds, now }));
}

export function queueDeviceAgentRequest(
  userId: string,
  request: {
    readonly id: string;
    readonly agentId: string;
    readonly kind: DeviceAgentRequestKind;
    readonly args: DeviceAgentObject;
  },
): DeviceAgentEffect<boolean> {
  return Effect.flatMap(DateTime.nowAsDate, (now) =>
    Effect.map(insertRequest({ userId, ...request, now }), (rows) => rows.length > 0),
  );
}

export function deviceAgentRequestsWaiting(
  userId: string,
  deviceId: string,
): DeviceAgentEffect<readonly DeviceAgentWaitingRequest[]> {
  return findWaitingRequests({ userId, deviceId });
}

export function claimDeviceAgentRequest(
  userId: string,
  deviceId: string,
  id: string,
): DeviceAgentEffect<Option.Option<DeviceAgentWaitingRequest>> {
  return Effect.flatMap(DateTime.nowAsDate, (now) => claimRequest({ userId, deviceId, id, now }));
}

export function answerDeviceAgentRequest(
  userId: string,
  deviceId: string,
  id: string,
  stored: { readonly blobKey: string; readonly byteCount: number } | null,
): DeviceAgentEffect<boolean> {
  return Effect.flatMap(DateTime.nowAsDate, (now) =>
    Effect.map(
      writeAnswer({
        userId,
        deviceId,
        id,
        blobKey: stored?.blobKey ?? null,
        byteCount: stored?.byteCount ?? null,
        now,
      }),
      (rows) => rows.length > 0,
    ),
  );
}

export function deviceAgentRequestAnswer(
  userId: string,
  id: string,
): DeviceAgentEffect<Option.Option<StoredDeviceAgentAnswer>> {
  return findAnswer({ userId, id });
}

export function deviceAgentAnswerOf(
  kind: DeviceAgentRequestKind,
  bytes: Uint8Array | null,
): Effect.Effect<DeviceAgentAnswer, Schema.SchemaError> {
  return decodeAnswer(answerOf({ kind, bytes }));
}

export function withdrawDeviceAgentRequest(userId: string, id: string): DeviceAgentEffect<void> {
  return nudgingPurgeOfDeleted(deleteRequest({ userId, id }));
}

export function withdrawUnclaimedDeviceAgentLine(
  userId: string,
  id: string,
): DeviceAgentEffect<void> {
  return deleteUnclaimedLine({ userId, id });
}

export function withdrawUnclaimedDeviceAgentInput(
  userId: string,
  agentId: string,
): DeviceAgentEffect<void> {
  return deleteUnclaimedInput({ userId, agentId });
}

export function withdrawExpiredDeviceAgentRows(
  userId: string,
  before: Date,
): DeviceAgentEffect<void> {
  return Effect.andThen(
    deleteExpiredLines({ userId, before }),
    nudgingPurgeOfDeleted(deleteExpiredRequests({ userId, before })),
  );
}
