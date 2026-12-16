import { randomUUID } from "node:crypto";
import {
  type AgentPendingApproval,
  APPROVAL_SETTLED_BY,
  APPROVAL_STATUS,
  type ApprovalSettledBy,
  type ApprovalStatus,
  agentPendingApprovalSchema,
} from "@repo/features/agent-approval-wire";
import type { CommandPrefix } from "@repo/wire";
import { and, asc, eq, isNull, or, sql } from "drizzle-orm";
import { Effect, Option, Schema } from "effect";
import { SqlClient, SqlSchema } from "effect/sql";
import { Database, type DatabaseServices, type StoreFailure } from "../core/query.js";
import { agentTable } from "../schemas/agent.js";
import { agentApproval } from "../schemas/agent-approval.js";
import { InstantColumnSchema } from "./columns.js";
import { agentVisibleTo } from "./workspace-store.js";

type ApprovalEffect<A> = Effect.Effect<A, StoreFailure, DatabaseServices>;

const STATUSES = Object.values(APPROVAL_STATUS);

const SETTLED_BY = Object.values(APPROVAL_SETTLED_BY);

const ApprovalRowSchema = Schema.Struct({
  id: Schema.String,
  agentId: Schema.String,
  conversationId: Schema.String,
  turnId: Schema.String,
  requestId: Schema.String,
  toolUseId: Schema.String,
  ask: agentPendingApprovalSchema,
  status: Schema.Literals(STATUSES),
  settledBy: Schema.NullOr(Schema.Literals(SETTLED_BY)),
  decidedByUserId: Schema.NullOr(Schema.String),
  createdAt: InstantColumnSchema,
  settledAt: Schema.NullOr(InstantColumnSchema),
  confirmedAt: Schema.NullOr(InstantColumnSchema),
});

export type AgentApprovalRow = typeof ApprovalRowSchema.Type;

export interface ApprovalAsked {
  readonly conversationId: string;
  readonly turnId: string;
  readonly requestId: string;
  readonly toolUseId: string;
  readonly subagentId: string | null;
  readonly toolName: string;
  readonly title: string;
  readonly description: string | null;
  readonly input: AgentPendingApproval["input"];
  readonly commandPrefix: CommandPrefix | null;
  readonly connection?: string;
  readonly choices?: readonly string[];
  readonly at: Date;
}

export interface AskedApprovalAnswer {
  readonly status: ApprovalStatus;
  readonly settledBy: ApprovalSettledBy | null;
}

export interface RunnerSettledAsk {
  readonly agentId: string;
  readonly decidedByUserId: string | null;
  readonly commandPrefix: readonly string[] | undefined;
  readonly first: boolean;
}

const approvalColumns = {
  id: agentApproval.id,
  agentId: agentApproval.agentId,
  conversationId: agentApproval.conversationId,
  turnId: agentApproval.turnId,
  requestId: agentApproval.requestId,
  toolUseId: agentApproval.toolUseId,
  ask: agentApproval.ask,
  status: agentApproval.status,
  settledBy: agentApproval.settledBy,
  decidedByUserId: agentApproval.decidedByUserId,
  createdAt: agentApproval.createdAt,
  settledAt: agentApproval.settledAt,
  confirmedAt: agentApproval.confirmedAt,
};

const IdSchema = Schema.Struct({ id: Schema.String });

const pending = isNull(agentApproval.settledAt);

const held = and(pending, isNull(agentApproval.confirmedAt));

const findAgentOfConversation = SqlSchema.findAll({
  Request: Schema.Struct({ conversationId: Schema.String }),
  Result: IdSchema,
  execute: ({ conversationId }) =>
    Database.use((db) =>
      db
        .select({ id: agentTable.id })
        .from(agentTable)
        .where(eq(agentTable.conversationId, conversationId)),
    ),
});

const insertAsked = SqlSchema.findAll({
  Request: Schema.Struct({
    id: Schema.String,
    agentId: Schema.String,
    conversationId: Schema.String,
    turnId: Schema.String,
    requestId: Schema.String,
    toolUseId: Schema.String,
    ask: agentPendingApprovalSchema,
    at: Schema.Date,
  }),
  Result: IdSchema,
  execute: ({ at, ...asked }) =>
    Database.use((db) =>
      db
        .insert(agentApproval)
        .values({ ...asked, status: APPROVAL_STATUS.PENDING, createdAt: at })
        .onConflictDoNothing({ target: [agentApproval.conversationId, agentApproval.requestId] })
        .returning({ id: agentApproval.id }),
    ),
});

const settleByRunner = SqlSchema.findAll({
  Request: Schema.Struct({
    conversationId: Schema.String,
    requestId: Schema.String,
    status: Schema.Literals(STATUSES),
    settledBy: Schema.Literals(SETTLED_BY),
    at: Schema.Date,
  }),
  Result: Schema.Struct({
    agentId: Schema.String,
    ask: agentPendingApprovalSchema,
    decidedByUserId: Schema.NullOr(Schema.String),
    confirmedAt: InstantColumnSchema,
  }),
  execute: ({ conversationId, requestId, status, settledBy, at }) =>
    Database.use((db) =>
      db
        .update(agentApproval)
        .set({
          status,
          settledBy,
          confirmedAt: sql`coalesce(${agentApproval.confirmedAt}, ${at}::timestamptz)`,
          settledAt: sql`coalesce(${agentApproval.settledAt}, ${at}::timestamptz)`,
        })
        .where(
          and(
            eq(agentApproval.conversationId, conversationId),
            eq(agentApproval.requestId, requestId),
            or(pending, eq(agentApproval.settledBy, APPROVAL_SETTLED_BY.MEMBER)),
          ),
        )
        .returning({
          agentId: agentApproval.agentId,
          ask: agentApproval.ask,
          decidedByUserId: agentApproval.decidedByUserId,
          confirmedAt: agentApproval.confirmedAt,
        }),
    ),
});

const expireOfTurn = SqlSchema.findAll({
  Request: Schema.Struct({ conversationId: Schema.String, turnId: Schema.String, at: Schema.Date }),
  Result: IdSchema,
  execute: ({ conversationId, turnId, at }) =>
    Database.use((db) =>
      db
        .update(agentApproval)
        .set({
          status: APPROVAL_STATUS.EXPIRED,
          settledBy: APPROVAL_SETTLED_BY.ENDED,
          settledAt: at,
        })
        .where(
          and(
            eq(agentApproval.turnId, turnId),
            eq(agentApproval.conversationId, conversationId),
            held,
          ),
        )
        .returning({ id: agentApproval.id }),
    ),
});

const RequestKeySchema = Schema.Struct({
  conversationId: Schema.String,
  requestId: Schema.String,
});

const AskedAnswerSchema = Schema.Struct({
  status: Schema.Literals(STATUSES),
  settledBy: Schema.NullOr(Schema.Literals(SETTLED_BY)),
});

const findAsked = SqlSchema.findAll({
  Request: RequestKeySchema,
  Result: AskedAnswerSchema,
  execute: ({ conversationId, requestId }) =>
    Database.use((db) =>
      db
        .select({ status: agentApproval.status, settledBy: agentApproval.settledBy })
        .from(agentApproval)
        .where(
          and(
            eq(agentApproval.conversationId, conversationId),
            eq(agentApproval.requestId, requestId),
          ),
        ),
    ),
});

const expireAsked = SqlSchema.findAll({
  Request: Schema.Struct({ ...RequestKeySchema.fields, at: Schema.Date }),
  Result: IdSchema,
  execute: ({ conversationId, requestId, at }) =>
    Database.use((db) =>
      db
        .update(agentApproval)
        .set({
          status: APPROVAL_STATUS.EXPIRED,
          settledBy: APPROVAL_SETTLED_BY.ENDED,
          confirmedAt: at,
          settledAt: at,
        })
        .where(
          and(
            eq(agentApproval.conversationId, conversationId),
            eq(agentApproval.requestId, requestId),
            pending,
          ),
        )
        .returning({ id: agentApproval.id }),
    ),
});

const lapseAsked = SqlSchema.findAll({
  Request: Schema.Struct({ ...RequestKeySchema.fields, at: Schema.Date }),
  Result: IdSchema,
  execute: ({ conversationId, requestId, at }) =>
    Database.use((db) =>
      db
        .update(agentApproval)
        .set({ confirmedAt: at })
        .where(
          and(
            eq(agentApproval.conversationId, conversationId),
            eq(agentApproval.requestId, requestId),
            held,
          ),
        )
        .returning({ id: agentApproval.id }),
    ),
});

const LateAllowedSchema = Schema.Struct({
  status: Schema.Literals(STATUSES),
  decidedByUserId: Schema.NullOr(Schema.String),
});

const findLateAllowed = SqlSchema.findAll({
  Request: Schema.Struct({
    conversationId: Schema.String,
    connection: Schema.String,
    toolName: Schema.String,
    input: Schema.String,
    since: Schema.Date,
  }),
  Result: LateAllowedSchema,
  execute: ({ conversationId, connection, toolName, input, since }) =>
    Database.use((db) =>
      db
        .select({ status: agentApproval.status, decidedByUserId: agentApproval.decidedByUserId })
        .from(agentApproval)
        .where(
          and(
            eq(agentApproval.conversationId, conversationId),
            sql`${agentApproval.ask} ->> 'connection' = ${connection}`,
            sql`${agentApproval.ask} ->> 'toolName' = ${toolName}`,
            sql`${agentApproval.ask} -> 'input' = ${input}::jsonb`,
            eq(agentApproval.settledBy, APPROVAL_SETTLED_BY.MEMBER),
            or(
              eq(agentApproval.status, APPROVAL_STATUS.ALLOWED),
              eq(agentApproval.status, APPROVAL_STATUS.ALLOWED_FOR_AGENT),
            ),
            sql`${agentApproval.confirmedAt} < ${agentApproval.settledAt}`,
            sql`${agentApproval.settledAt} >= ${since}::timestamptz`,
            sql`not exists (select 1 from ${agentApproval} as later where later.conversation_id = ${agentApproval.conversationId} and later.created_at > ${agentApproval.settledAt} and later.ask ->> 'connection' = ${connection} and later.ask ->> 'toolName' = ${toolName} and later.ask -> 'input' = ${input}::jsonb)`,
          ),
        )
        .orderBy(sql`${agentApproval.settledAt} desc`)
        .limit(1),
    ),
});

const findReached = SqlSchema.findAll({
  Request: Schema.Struct({
    userId: Schema.String,
    agentId: Schema.String,
    approvalId: Schema.optionalKey(Schema.String),
    pendingOnly: Schema.Boolean,
  }),
  Result: ApprovalRowSchema,
  execute: ({ userId, agentId, approvalId, pendingOnly }) =>
    Database.use((db) =>
      db
        .select(approvalColumns)
        .from(agentApproval)
        .innerJoin(agentTable, eq(agentTable.id, agentApproval.agentId))
        .where(
          and(
            eq(agentApproval.agentId, agentId),
            approvalId === undefined ? undefined : eq(agentApproval.id, approvalId),
            pendingOnly ? pending : undefined,
            agentVisibleTo(userId),
          ),
        )
        .orderBy(asc(agentApproval.createdAt), asc(agentApproval.id)),
    ),
});

const settleByMember = SqlSchema.findAll({
  Request: Schema.Struct({
    agentId: Schema.String,
    approvalId: Schema.String,
    userId: Schema.String,
    status: Schema.Literals(STATUSES),
    at: Schema.Date,
  }),
  Result: ApprovalRowSchema,
  execute: ({ agentId, approvalId, userId, status, at }) =>
    Database.use((db) =>
      db
        .update(agentApproval)
        .set({
          status: sql`case when ${pending} then ${status} else ${agentApproval.status} end`,
          settledBy: APPROVAL_SETTLED_BY.MEMBER,
          decidedByUserId: userId,
          settledAt: sql`coalesce(${agentApproval.settledAt}, ${at}::timestamptz)`,
        })
        .where(
          and(
            eq(agentApproval.id, approvalId),
            eq(agentApproval.agentId, agentId),
            or(
              pending,
              and(
                eq(agentApproval.settledBy, APPROVAL_SETTLED_BY.MEMBER),
                isNull(agentApproval.decidedByUserId),
              ),
            ),
            sql`exists (select 1 from ${agentTable} where ${agentTable.id} = ${agentApproval.agentId} and ${agentVisibleTo(userId)})`,
          ),
        )
        .returning(approvalColumns),
    ),
});

function claimedBy(userId: string) {
  return and(
    eq(agentApproval.settledBy, APPROVAL_SETTLED_BY.MEMBER),
    eq(agentApproval.decidedByUserId, userId),
    isNull(agentApproval.confirmedAt),
  );
}

const reopenClaim = SqlSchema.findAll({
  Request: Schema.Struct({
    agentId: Schema.String,
    approvalId: Schema.String,
    userId: Schema.String,
  }),
  Result: ApprovalRowSchema,
  execute: ({ agentId, approvalId, userId }) =>
    Database.use((db) =>
      db
        .update(agentApproval)
        .set({
          status: APPROVAL_STATUS.PENDING,
          settledBy: null,
          decidedByUserId: null,
          settledAt: null,
        })
        .where(
          and(
            eq(agentApproval.id, approvalId),
            eq(agentApproval.agentId, agentId),
            claimedBy(userId),
          ),
        )
        .returning(approvalColumns),
    ),
});

const expireClaim = SqlSchema.findAll({
  Request: Schema.Struct({
    agentId: Schema.String,
    approvalId: Schema.String,
    userId: Schema.String,
    at: Schema.Date,
  }),
  Result: ApprovalRowSchema,
  execute: ({ agentId, approvalId, userId, at }) =>
    Database.use((db) =>
      db
        .update(agentApproval)
        .set({
          status: APPROVAL_STATUS.EXPIRED,
          settledBy: APPROVAL_SETTLED_BY.ENDED,
          decidedByUserId: null,
          settledAt: at,
        })
        .where(
          and(
            eq(agentApproval.id, approvalId),
            eq(agentApproval.agentId, agentId),
            claimedBy(userId),
          ),
        )
        .returning(approvalColumns),
    ),
});

export function recordApprovalAsked(asked: ApprovalAsked): ApprovalEffect<Option.Option<string>> {
  return Effect.gen(function* () {
    const agents = yield* findAgentOfConversation({ conversationId: asked.conversationId });
    const agent = agents[0];

    if (agent === undefined) return Option.none();
    const id = randomUUID();

    const landed = yield* insertAsked({
      id,
      agentId: agent.id,
      conversationId: asked.conversationId,
      turnId: asked.turnId,
      requestId: asked.requestId,
      toolUseId: asked.toolUseId,
      ask: {
        id,
        toolUseId: asked.toolUseId,
        ...(asked.subagentId === null ? undefined : { subagentId: asked.subagentId }),
        toolName: asked.toolName,
        title: asked.title,
        ...(asked.description === null ? undefined : { description: asked.description }),
        input: asked.input,
        askedAt: asked.at.getTime(),
        ...(asked.commandPrefix === null ? undefined : { commandPrefix: asked.commandPrefix }),
        ...(asked.connection === undefined ? undefined : { connection: asked.connection }),
        ...(asked.choices === undefined ? undefined : { choices: asked.choices }),
      },
      at: asked.at,
    });

    return Option.map(Option.fromNullishOr(landed[0]), (row) => row.id);
  });
}

export function settleApprovalByRunner(settled: {
  readonly conversationId: string;
  readonly requestId: string;
  readonly status: ApprovalStatus;
  readonly settledBy: ApprovalSettledBy;
  readonly at: Date;
}): ApprovalEffect<Option.Option<RunnerSettledAsk>> {
  return Effect.map(settleByRunner(settled), (written) =>
    Option.map(Option.fromNullishOr(written[0]), (row) => ({
      agentId: row.agentId,
      decidedByUserId: row.decidedByUserId,
      commandPrefix: row.ask.commandPrefix,
      first: row.confirmedAt.getTime() === settled.at.getTime(),
    })),
  );
}

export function readAskedApproval(
  conversationId: string,
  requestId: string,
): ApprovalEffect<Option.Option<AskedApprovalAnswer>> {
  return Effect.map(findAsked({ conversationId, requestId }), (rows) =>
    Option.fromNullishOr(rows[0]),
  );
}

export function expireAskedApproval(
  conversationId: string,
  requestId: string,
  at: Date,
): ApprovalEffect<boolean> {
  return Effect.map(expireAsked({ conversationId, requestId, at }), (rows) => rows.length > 0);
}

export function lapseAskedApproval(
  conversationId: string,
  requestId: string,
  at: Date,
): ApprovalEffect<Option.Option<string>> {
  return Effect.map(lapseAsked({ conversationId, requestId, at }), (rows) =>
    Option.map(Option.fromNullishOr(rows[0]), (row) => row.id),
  );
}

interface LateAllowed {
  readonly status: ApprovalStatus;
  readonly decidedByUserId: string | null;
}

export interface ConnectionAsked {
  readonly id: Option.Option<string>;
  readonly lateAllowed: Option.Option<LateAllowed>;
}

export function recordConnectionAsked(
  asked: ApprovalAsked & { readonly connection: string },
  lateSince: Date,
): ApprovalEffect<ConnectionAsked> {
  return Effect.flatMap(SqlClient.SqlClient, (client) =>
    client.withTransaction(
      Effect.gen(function* () {
        yield* client`select pg_advisory_xact_lock(hashtextextended(${asked.conversationId}, 0))`;

        const late = yield* findLateAllowed({
          conversationId: asked.conversationId,
          connection: asked.connection,
          toolName: asked.toolName,
          input: JSON.stringify(asked.input),
          since: lateSince,
        });

        const id = yield* recordApprovalAsked(asked);

        return { id, lateAllowed: Option.fromNullishOr(late[0]) };
      }),
    ),
  );
}

export function expireTurnApprovals(
  conversationId: string,
  turnId: string,
  at: Date,
): ApprovalEffect<number> {
  return Effect.map(expireOfTurn({ conversationId, turnId, at }), (expired) => expired.length);
}

export function listPendingApprovals(
  userId: string,
  agentId: string,
): ApprovalEffect<readonly AgentApprovalRow[]> {
  return findReached({ userId, agentId, pendingOnly: true });
}

export function readApproval(
  userId: string,
  agentId: string,
  approvalId: string,
): ApprovalEffect<Option.Option<AgentApprovalRow>> {
  return Effect.map(findReached({ userId, agentId, approvalId, pendingOnly: false }), (rows) =>
    Option.fromNullishOr(rows[0]),
  );
}

export function answerApproval(answer: {
  readonly userId: string;
  readonly agentId: string;
  readonly approvalId: string;
  readonly status: ApprovalStatus;
  readonly at: Date;
}): ApprovalEffect<Option.Option<AgentApprovalRow>> {
  return Effect.map(settleByMember(answer), (rows) => Option.fromNullishOr(rows[0]));
}

export function releaseApprovalClaim(release: {
  readonly agentId: string;
  readonly approvalId: string;
  readonly userId: string;
  readonly to: typeof APPROVAL_STATUS.PENDING | typeof APPROVAL_STATUS.EXPIRED;
  readonly at: Date;
}): ApprovalEffect<Option.Option<AgentApprovalRow>> {
  const { to, at, ...claim } = release;

  const released =
    to === APPROVAL_STATUS.PENDING ? reopenClaim(claim) : expireClaim({ ...claim, at });

  return Effect.map(released, (rows) => Option.fromNullishOr(rows[0]));
}
