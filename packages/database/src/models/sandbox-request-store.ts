import { type DeviceAgentObject, deviceAgentObjectSchema } from "@repo/features/device-agent-wire";
import {
  SANDBOX_OUTCOME,
  SANDBOX_REQUEST_KINDS,
  type SandboxOutcome,
  type SandboxRequest,
  type SandboxRequestKind,
  sandboxNameSchema,
  sandboxOutcomeSchema,
  sandboxRequestSchema,
} from "@repo/features/sandbox-request-wire";
import { and, asc, eq, inArray, isNotNull, isNull, lt, sql } from "drizzle-orm";
import { DateTime, Effect, Option, Redacted, Result, Schema } from "effect";
import { SqlSchema } from "effect/sql";
import { DeviceDatabaseSchema } from "../core/member-database.js";
import { Database, type DatabaseServices, type StoreFailure } from "../core/query.js";
import { findRowOption, type RowOf } from "../core/rows.js";
import type { DeviceDatabase } from "../core/scoped-db.js";
import { device } from "../schemas/device.js";
import { sandboxRequest } from "../schemas/device-agent.js";
import {
  type KeyRing,
  openSandboxRequestArgs,
  openSandboxRequestOutcome,
  type SandboxRequestOwner,
  sealSandboxRequestArgs,
  sealSandboxRequestOutcome,
} from "./provider-key-seal.js";

type SandboxRequestEffect<A> = Effect.Effect<A, StoreFailure, DatabaseServices>;

const KindSchema = Schema.Literals(SANDBOX_REQUEST_KINDS);

const checkName = Schema.decodeEffect(sandboxNameSchema);

const encodeRequest = Schema.encodeEffect(Schema.fromJsonString(sandboxRequestSchema));

const encodeOutcome = Schema.encodeEffect(Schema.fromJsonString(sandboxOutcomeSchema));

const decodeOutcome = Schema.decodeUnknownResult(Schema.fromJsonString(sandboxOutcomeSchema));

const decodeArgs = Schema.decodeUnknownResult(
  Schema.fromJsonString(Schema.Struct({ args: deviceAgentObjectSchema })),
);

const UNREADABLE_ARGUMENTS = {
  outcome: SANDBOX_OUTCOME.FAILED,
  reason: "The request's arguments could not be read.",
} as const;

const WaitingSchema = Schema.Struct({
  id: Schema.String,
  sandboxName: Schema.String,
  kind: KindSchema,
});

export type SandboxRequestWaiting = typeof WaitingSchema.Type;

export interface SandboxRequestClaimed extends SandboxRequestWaiting {
  readonly args: DeviceAgentObject;
}

const DeviceRowKeySchema = Schema.Struct({
  userId: Schema.String,
  deviceId: Schema.String,
  id: Schema.String,
});

const insertRequest = SqlSchema.findAll({
  Request: Schema.Struct({
    ...DeviceRowKeySchema.fields,
    sandboxName: Schema.String,
    kind: KindSchema,
    sealedArgs: Schema.String,
    now: Schema.Date,
  }),
  Result: Schema.Struct({ id: Schema.String }),
  execute: ({ userId, deviceId, id, sandboxName, kind, sealedArgs, now }) =>
    Database.use((db) =>
      db
        .insert(sandboxRequest)
        .select((qb) =>
          qb
            .select({
              id: sql<string>`${id}::uuid`.as("id"),
              userId: sql<string>`${device.userId}`.as("user_id"),
              deviceId: sql<string>`${device.id}`.as("device_id"),
              sandboxName: sql<string>`${sandboxName}`.as("sandbox_name"),
              kind: sql<SandboxRequestKind>`${kind}`.as("kind"),
              sealedArgs: sql<string>`${sealedArgs}`.as("sealed_args"),
              sealedOutcome: sql<string | null>`null::text`.as("sealed_outcome"),
              createdAt: sql<Date>`${now}::timestamptz`.as("created_at"),
            })
            .from(device)
            .where(
              and(eq(device.id, deviceId), eq(device.userId, userId), isNull(device.removedAt)),
            ),
        )
        .returning({ id: sandboxRequest.id }),
    ),
});

const DeviceWorkKeySchema = Schema.Struct({ db: DeviceDatabaseSchema, id: Schema.String });

const findWaiting = SqlSchema.findAll({
  Request: Schema.Struct({ db: DeviceDatabaseSchema }),
  Result: WaitingSchema,
  execute: ({ db }) =>
    db
      .selectSandboxRequests(
        {
          id: sandboxRequest.id,
          sandboxName: sandboxRequest.sandboxName,
          kind: sandboxRequest.kind,
        },
        and(isNull(sandboxRequest.claimedAt), inArray(sandboxRequest.kind, SANDBOX_REQUEST_KINDS)),
      )
      .orderBy(asc(sandboxRequest.createdAt)),
});

const claimRequest = findRowOption({
  Request: Schema.Struct({ ...DeviceWorkKeySchema.fields, now: Schema.Date }),
  execute: ({ db, id, now }) =>
    db
      .updateSandboxRequests(
        { claimedAt: now },
        and(eq(sandboxRequest.id, id), isNull(sandboxRequest.claimedAt)),
      )
      .returning({
        id: sandboxRequest.id,
        sandboxName: sandboxRequest.sandboxName,
        kind: sandboxRequest.kind,
        deviceId: sandboxRequest.deviceId,
        sealed: sandboxRequest.sealedArgs,
      }),
});

const writeOutcome = SqlSchema.findAll({
  Request: Schema.Struct({
    ...DeviceWorkKeySchema.fields,
    answering: Schema.NullOr(KindSchema),
    sealedOutcome: Schema.String,
    now: Schema.Date,
  }),
  Result: WaitingSchema,
  execute: ({ db, id, answering, sealedOutcome, now }) =>
    db
      .updateSandboxRequests(
        { answeredAt: now, sealedOutcome },
        and(
          eq(sandboxRequest.id, id),
          isNotNull(sandboxRequest.claimedAt),
          isNull(sandboxRequest.answeredAt),
          answering === null ? undefined : eq(sandboxRequest.kind, answering),
        ),
      )
      .returning({
        id: sandboxRequest.id,
        sandboxName: sandboxRequest.sandboxName,
        kind: sandboxRequest.kind,
      }),
});

const takeOutcome = findRowOption({
  Request: Schema.Struct({ userId: Schema.String, id: Schema.String }),
  execute: ({ userId, id }) =>
    Database.use((db) =>
      db
        .delete(sandboxRequest)
        .where(
          and(
            eq(sandboxRequest.id, id),
            eq(sandboxRequest.userId, userId),
            isNotNull(sandboxRequest.answeredAt),
          ),
        )
        .returning({
          id: sandboxRequest.id,
          sandboxName: sandboxRequest.sandboxName,
          kind: sandboxRequest.kind,
          deviceId: sandboxRequest.deviceId,
          sealed: sandboxRequest.sealedOutcome,
        }),
    ),
});

const deleteRequest = SqlSchema.void({
  Request: Schema.Struct({ userId: Schema.String, id: Schema.String }),
  execute: ({ userId, id }) =>
    Database.use((db) =>
      db
        .delete(sandboxRequest)
        .where(and(eq(sandboxRequest.id, id), eq(sandboxRequest.userId, userId))),
    ),
});

const deleteWaitingOf = SqlSchema.findAll({
  Request: Schema.Struct({
    userId: Schema.String,
    deviceId: Schema.String,
    sandboxName: Schema.String,
    kinds: Schema.Array(KindSchema),
  }),
  Result: Schema.Struct({ kind: KindSchema }),
  execute: ({ userId, deviceId, sandboxName, kinds }) =>
    Database.use((db) =>
      db
        .delete(sandboxRequest)
        .where(
          and(
            eq(sandboxRequest.userId, userId),
            eq(sandboxRequest.deviceId, deviceId),
            isNull(sandboxRequest.claimedAt),
            eq(sandboxRequest.sandboxName, sandboxName),
            inArray(sandboxRequest.kind, kinds),
          ),
        )
        .returning({ kind: sandboxRequest.kind }),
    ),
});

const deleteExpired = SqlSchema.void({
  Request: Schema.Struct({ userId: Schema.String, before: Schema.Date }),
  execute: ({ userId, before }) =>
    Database.use((db) =>
      db
        .delete(sandboxRequest)
        .where(and(eq(sandboxRequest.userId, userId), lt(sandboxRequest.createdAt, before))),
    ),
});

function ownerOf(
  userId: string,
  row: Pick<RowOf<typeof claimRequest>, "id" | "deviceId">,
): SandboxRequestOwner {
  return { userId, deviceId: row.deviceId, requestId: row.id };
}

function unopened<A>(what: string) {
  return Effect.as(Effect.logWarning(`a sandbox request's ${what} did not open`), Option.none<A>());
}

export function queueSandboxRequest(
  ring: KeyRing,
  userId: string,
  queued: {
    readonly id: string;
    readonly deviceId: string;
    readonly sandboxName: string;
    readonly request: SandboxRequest;
  },
): SandboxRequestEffect<boolean> {
  return Effect.gen(function* () {
    const now = yield* DateTime.nowAsDate;
    const { id, deviceId, request } = queued;
    const sandboxName = yield* checkName(queued.sandboxName);
    const owner = { userId, deviceId, requestId: id };
    const encoded = yield* encodeRequest(request);
    const sealedArgs = sealSandboxRequestArgs(ring, owner, Redacted.make(encoded));

    const rows = yield* insertRequest({
      userId,
      deviceId,
      id,
      sandboxName,
      kind: request.kind,
      sealedArgs,
      now,
    });

    return rows.length > 0;
  });
}

export function sandboxRequestsWaiting(
  db: DeviceDatabase,
): SandboxRequestEffect<readonly SandboxRequestWaiting[]> {
  return findWaiting({ db });
}

export function claimSandboxRequest(
  ring: KeyRing,
  db: DeviceDatabase,
  id: string,
): SandboxRequestEffect<Option.Option<SandboxRequestClaimed>> {
  return Effect.gen(function* () {
    const now = yield* DateTime.nowAsDate;
    const claimed = yield* claimRequest({ db, id, now });

    if (Option.isNone(claimed)) return Option.none();

    const { sealed, deviceId: _, ...row } = claimed.value;

    const read = Result.getSuccess(
      Result.flatMap(
        openSandboxRequestArgs(ring, ownerOf(db.userId, claimed.value), sealed),
        (plain) => decodeArgs(Redacted.value(plain)),
      ),
    );

    if (Option.isSome(read)) return Option.some({ ...row, args: read.value.args });

    yield* answerSandboxRequest(ring, db, id, UNREADABLE_ARGUMENTS);

    return yield* unopened<SandboxRequestClaimed>("arguments");
  });
}

export function answerSandboxRequest(
  ring: KeyRing,
  db: DeviceDatabase,
  id: string,
  outcome: SandboxOutcome,
): SandboxRequestEffect<Option.Option<SandboxRequestWaiting>> {
  return Effect.gen(function* () {
    const now = yield* DateTime.nowAsDate;
    const encoded = yield* encodeOutcome(outcome);
    const owner = { userId: db.userId, deviceId: db.deviceId, requestId: id };
    const sealedOutcome = sealSandboxRequestOutcome(ring, owner, Redacted.make(encoded));
    const answering = outcome.outcome === SANDBOX_OUTCOME.DONE ? outcome.answer.kind : null;

    const rows = yield* writeOutcome({
      db,
      id,
      answering,
      sealedOutcome,
      now,
    });

    return Option.fromNullishOr(rows[0]);
  });
}

export function takeSandboxRequestOutcome(
  ring: KeyRing,
  userId: string,
  id: string,
): SandboxRequestEffect<Option.Option<SandboxOutcome>> {
  return Effect.gen(function* () {
    const taken = yield* takeOutcome({ userId, id });

    if (Option.isNone(taken) || taken.value.sealed === null) return Option.none();
    const owner = ownerOf(userId, taken.value);
    const opened = openSandboxRequestOutcome(ring, owner, taken.value.sealed);
    const read = Result.flatMap(opened, (plain) => decodeOutcome(Redacted.value(plain)));

    if (Result.isFailure(read)) return yield* unopened<SandboxOutcome>("outcome");

    return Option.some(read.success);
  });
}

export function withdrawSandboxRequest(userId: string, id: string): SandboxRequestEffect<void> {
  return deleteRequest({ userId, id });
}

export function withdrawWaitingSandboxRequests(
  userId: string,
  deviceId: string,
  sandboxName: string,
  kinds: readonly SandboxRequestKind[],
): SandboxRequestEffect<readonly SandboxRequestKind[]> {
  return Effect.map(deleteWaitingOf({ userId, deviceId, sandboxName, kinds }), (rows) =>
    rows.map((row) => row.kind),
  );
}

export function withdrawExpiredSandboxRequests(
  userId: string,
  before: Date,
): SandboxRequestEffect<void> {
  return deleteExpired({ userId, before });
}
