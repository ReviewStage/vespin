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
import { Database, type DatabaseServices, type StoreFailure } from "../core/query.js";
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

const SealedRowSchema = Schema.Struct({
  ...WaitingSchema.fields,
  deviceId: Schema.String,
  sealed: Schema.NullOr(Schema.String),
});

const DeviceRowKeySchema = Schema.Struct({
  userId: Schema.String,
  deviceId: Schema.String,
  id: Schema.String,
});

function requestWaiting(userId: string, deviceId: string) {
  return and(
    eq(sandboxRequest.userId, userId),
    eq(sandboxRequest.deviceId, deviceId),
    isNull(sandboxRequest.claimedAt),
  );
}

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

const findWaiting = SqlSchema.findAll({
  Request: Schema.Struct({ userId: Schema.String, deviceId: Schema.String }),
  Result: WaitingSchema,
  execute: ({ userId, deviceId }) =>
    Database.use((db) =>
      db
        .select({
          id: sandboxRequest.id,
          sandboxName: sandboxRequest.sandboxName,
          kind: sandboxRequest.kind,
        })
        .from(sandboxRequest)
        .where(
          and(
            requestWaiting(userId, deviceId),
            inArray(sandboxRequest.kind, SANDBOX_REQUEST_KINDS),
          ),
        )
        .orderBy(asc(sandboxRequest.createdAt)),
    ),
});

const claimRequest = SqlSchema.findOneOption({
  Request: Schema.Struct({ ...DeviceRowKeySchema.fields, now: Schema.Date }),
  Result: SealedRowSchema,
  execute: ({ userId, deviceId, id, now }) =>
    Database.use((db) =>
      db
        .update(sandboxRequest)
        .set({ claimedAt: now })
        .where(and(eq(sandboxRequest.id, id), requestWaiting(userId, deviceId)))
        .returning({
          id: sandboxRequest.id,
          sandboxName: sandboxRequest.sandboxName,
          kind: sandboxRequest.kind,
          deviceId: sandboxRequest.deviceId,
          sealed: sandboxRequest.sealedArgs,
        }),
    ),
});

const writeOutcome = SqlSchema.findAll({
  Request: Schema.Struct({
    ...DeviceRowKeySchema.fields,
    answering: Schema.NullOr(KindSchema),
    sealedOutcome: Schema.String,
    now: Schema.Date,
  }),
  Result: WaitingSchema,
  execute: ({ userId, deviceId, id, answering, sealedOutcome, now }) =>
    Database.use((db) =>
      db
        .update(sandboxRequest)
        .set({ answeredAt: now, sealedOutcome })
        .where(
          and(
            eq(sandboxRequest.id, id),
            eq(sandboxRequest.userId, userId),
            eq(sandboxRequest.deviceId, deviceId),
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
    ),
});

const takeOutcome = SqlSchema.findOneOption({
  Request: Schema.Struct({ userId: Schema.String, id: Schema.String }),
  Result: SealedRowSchema,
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
            requestWaiting(userId, deviceId),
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

function ownerOf(userId: string, row: typeof SealedRowSchema.Type): SandboxRequestOwner {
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
  userId: string,
  deviceId: string,
): SandboxRequestEffect<readonly SandboxRequestWaiting[]> {
  return findWaiting({ userId, deviceId });
}

export function claimSandboxRequest(
  ring: KeyRing,
  userId: string,
  deviceId: string,
  id: string,
): SandboxRequestEffect<Option.Option<SandboxRequestClaimed>> {
  return Effect.gen(function* () {
    const now = yield* DateTime.nowAsDate;
    const claimed = yield* claimRequest({ userId, deviceId, id, now });

    if (Option.isNone(claimed)) return Option.none();

    const { sealed, deviceId: _, ...row } = claimed.value;

    const read =
      sealed === null
        ? Option.none()
        : Result.getSuccess(
            Result.flatMap(
              openSandboxRequestArgs(ring, ownerOf(userId, claimed.value), sealed),
              (plain) => decodeArgs(Redacted.value(plain)),
            ),
          );

    if (Option.isSome(read)) return Option.some({ ...row, args: read.value.args });

    yield* answerSandboxRequest(ring, userId, deviceId, id, UNREADABLE_ARGUMENTS);

    return yield* unopened<SandboxRequestClaimed>("arguments");
  });
}

export function answerSandboxRequest(
  ring: KeyRing,
  userId: string,
  deviceId: string,
  id: string,
  outcome: SandboxOutcome,
): SandboxRequestEffect<Option.Option<SandboxRequestWaiting>> {
  return Effect.gen(function* () {
    const now = yield* DateTime.nowAsDate;
    const encoded = yield* encodeOutcome(outcome);
    const owner = { userId, deviceId, requestId: id };
    const sealedOutcome = sealSandboxRequestOutcome(ring, owner, Redacted.make(encoded));
    const answering = outcome.outcome === SANDBOX_OUTCOME.DONE ? outcome.answer.kind : null;

    const rows = yield* writeOutcome({
      userId,
      deviceId,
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
