import { AGENT_KIND, FROM_MESSAGE_HOW, type FromMessage } from "@repo/features/agent-wire";
import { INBOX_MESSAGE_AUTHOR } from "@repo/features/inbox-wire";
import { UI_PART_TYPE } from "@repo/features/turn-run";
import { MESSAGE_CHANNEL } from "@repo/wire";
import {
  type AnyColumn,
  and,
  asc,
  eq,
  exists,
  isNotNull,
  isNull,
  lt,
  or,
  type SQL,
  sql,
} from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import { Effect, Option, Schema } from "effect";
import { SqlSchema } from "effect/sql";
import { Database, type DatabaseServices, queryBuilder, type StoreFailure } from "../core/query.js";
import { findRowOption, findRows, type RowOf } from "../core/rows.js";
import {
  ORIGIN_KIND,
  ORIGIN_LINK_HOW,
  ORIGIN_SUBJECT,
  type OriginLinkHow,
} from "../origin-vocabulary.js";
import { agentTable } from "../schemas/agent.js";
import { user } from "../schemas/auth.js";
import { inboxMessage } from "../schemas/inbox-message.js";
import { messagePart } from "../schemas/message-part.js";
import { origin, originLink } from "../schemas/origin.js";
import { messages } from "../schemas/storage.js";
import { agentReachableBy } from "./workspace-store.js";

export interface FromMessageCaller {
  readonly userId: string;
  readonly agentId: string;
  readonly conversationId: string;
}

export interface FromMessageAsk {
  readonly turnId: string | null;
  readonly named: string | undefined;
}

export const FROM_MESSAGE_NONE = "none";

export const TURN_CAUSE = {
  LINE: "line",
  CARRIED: "carried",
  SEVERAL: "several",
  NONE: "none",
} as const;

export interface TurnLine {
  readonly chatId: string;
  readonly requesterUserId: string | null;
}

export interface CarriedOrigin {
  readonly originId: string;
  readonly requesterUserId: string | null;
  readonly said: { readonly managerId: string; readonly chatId: string } | null;
  readonly automationRunId: string | null;
}

export type TurnCause =
  | ({ readonly kind: typeof TURN_CAUSE.LINE; readonly how: OriginLinkHow } & TurnLine)
  | {
      readonly kind: typeof TURN_CAUSE.CARRIED;
      readonly how: OriginLinkHow;
      readonly origins: readonly CarriedOrigin[];
    }
  | {
      readonly kind: typeof TURN_CAUSE.SEVERAL;
      readonly requesterNames: readonly string[];
      readonly lines: readonly TurnLine[];
      readonly origins: readonly CarriedOrigin[];
    }
  | { readonly kind: typeof TURN_CAUSE.NONE };

const CallerSchema = Schema.Struct({
  userId: Schema.String,
  agentId: Schema.String,
  conversationId: Schema.String,
});

const TurnRequestSchema = Schema.Struct({ ...CallerSchema.fields, turnId: Schema.String });

const NamedRequestSchema = Schema.Struct({ ...CallerSchema.fields, chatId: Schema.String });

const carriedOrigin = sql`carried.origin_id`;

const fromManager = alias(agentTable, "from_manager");

const threadOpening = alias(inboxMessage, "thread_opening");

const threadManager = alias(agentTable, "thread_manager");

const carriedColumns = {
  lineId: messages.id,
  originId: origin.id,
  managerId: sql<
    string | null
  >`case when ${origin.kind} = ${ORIGIN_KIND.MEMBER_MESSAGE} then ${origin.agentId} end`,
  chatId: origin.chatId,
  automationRunId: origin.automationRunId,
  requesterUserId: origin.requesterUserId,
  requesterName: user.name,
};

const memberLineOfCaller = (caller: typeof CallerSchema.Type) =>
  and(
    eq(inboxMessage.agentId, caller.agentId),
    eq(inboxMessage.author, INBOX_MESSAGE_AUTHOR.MEMBER),
    eq(messages.userId, caller.userId),
    eq(messages.conversationId, caller.conversationId),
  );

const relayedLineOfCaller = (caller: typeof CallerSchema.Type) =>
  and(
    eq(messages.userId, caller.userId),
    eq(messages.conversationId, caller.conversationId),
    sql`${messages.metadata} ->> 'channel' in (${MESSAGE_CHANNEL.AGENT_MESSAGE}, ${MESSAGE_CHANNEL.AUTOMATION})`,
  );

const carriedOrigins = sql`jsonb_array_elements_text(coalesce(${messages.metadata} -> 'origins', '[]'::jsonb)) as carried(origin_id)`;

const takenBeforeCall = (request: typeof TurnRequestSchema.Type): SQL | undefined => {
  const stepsBegun = sql`(
    select count(*)::int from ${messages} as journal inner join ${messagePart} as held on held.message_id = journal.id
    where journal.conversation_id = ${request.conversationId}
      and journal.client_id = ${request.turnId}
      and held.part ->> 'type' = ${UI_PART_TYPE.STEP_START}
  )`;

  return and(
    eq(messages.turnId, request.turnId),
    or(
      isNull(messages.takenAfterStep),
      lt(messages.takenAfterStep, sql`coalesce(${stepsBegun}, 0)`),
    ),
  );
};

const takenOrder = sql`${messages.takenAfterStep} asc nulls first, ${messages.seq} asc`;

const lineRequesterUserId = sql<
  string | null
>`case when ${inboxMessage.slackAuthor} is null then ${inboxMessage.userId} end`;

const lineRequesterName = sql<string>`coalesce(${inboxMessage.slackAuthor} ->> 'name', ${inboxMessage.authorName}, '')`;

const findNamedLine = findRowOption({
  Request: NamedRequestSchema,
  execute: (request) =>
    Database.use((db) =>
      db
        .select({
          chatId: sql<string>`${inboxMessage.chatId}`,
          requesterUserId: lineRequesterUserId,
          requesterName: lineRequesterName,
        })
        .from(inboxMessage)
        .innerJoin(messages, eq(messages.id, inboxMessage.lineId))
        .where(
          and(
            memberLineOfCaller(request),
            eq(inboxMessage.chatId, request.chatId),
            isNotNull(messages.turnId),
          ),
        )
        .limit(1),
    ),
});

const findNamedCarried = findRowOption({
  Request: NamedRequestSchema,
  execute: (request) =>
    Database.use((db) =>
      db
        .select(carriedColumns)
        .from(messages)
        .innerJoin(carriedOrigins, sql`true`)
        .innerJoin(origin, sql`${origin.id}::text = ${carriedOrigin}`)
        .leftJoin(user, eq(user.id, origin.requesterUserId))
        .where(
          and(
            relayedLineOfCaller(request),
            isNotNull(messages.turnId),
            or(
              and(eq(origin.kind, ORIGIN_KIND.MEMBER_MESSAGE), eq(origin.chatId, request.chatId)),
              and(
                eq(origin.kind, ORIGIN_KIND.AUTOMATION_RUN),
                sql`${origin.automationRunId}::text = ${request.chatId}`,
              ),
            ),
          ),
        )
        .orderBy(sql`${messages.seq} desc`)
        .limit(1),
    ),
});

const findTurnLines = findRows({
  Request: TurnRequestSchema,
  execute: (request) =>
    Database.use((db) =>
      db
        .select({
          chatId: sql<string>`${inboxMessage.chatId}`,
          requesterUserId: lineRequesterUserId,
          requesterName: lineRequesterName,
        })
        .from(inboxMessage)
        .innerJoin(messages, eq(messages.id, inboxMessage.lineId))
        .where(and(memberLineOfCaller(request), takenBeforeCall(request)))
        .orderBy(takenOrder),
    ),
});

const findTurnCarried = findRows({
  Request: TurnRequestSchema,
  execute: (request) =>
    Database.use((db) =>
      db
        .select(carriedColumns)
        .from(messages)
        .innerJoin(carriedOrigins, sql`true`)
        .innerJoin(origin, sql`${origin.id}::text = ${carriedOrigin}`)
        .leftJoin(user, eq(user.id, origin.requesterUserId))
        .where(and(relayedLineOfCaller(request), takenBeforeCall(request)))
        .orderBy(takenOrder),
    ),
});

const findLineCarried = findRows({
  Request: Schema.Struct({ ...CallerSchema.fields, lineId: Schema.String }),
  execute: (request) =>
    Database.use((db) =>
      db
        .select(carriedColumns)
        .from(messages)
        .innerJoin(carriedOrigins, sql`true`)
        .innerJoin(origin, sql`${origin.id}::text = ${carriedOrigin}`)
        .leftJoin(user, eq(user.id, origin.requesterUserId))
        .where(and(relayedLineOfCaller(request), eq(messages.id, request.lineId))),
    ),
});

function requestersOf(
  lines: readonly RowOf<typeof findNamedLine>[],
  carried: readonly RowOf<typeof findNamedCarried>[],
): readonly string[] {
  const members = new Map<string, string>();
  const guests = new Set<string>();

  for (const line of lines) {
    if (line.requesterUserId !== null) members.set(line.requesterUserId, line.requesterName);
    else if (line.requesterName !== "") guests.add(line.requesterName);
  }

  for (const each of carried) {
    if (each.managerId !== null && each.requesterUserId !== null) {
      members.set(each.requesterUserId, each.requesterName ?? "");
    }
  }

  return [...members.values(), ...guests];
}

function carriedOf(carried: readonly RowOf<typeof findNamedCarried>[]): readonly CarriedOrigin[] {
  const byId = new Map(
    carried.map((each) => [
      each.originId,
      {
        originId: each.originId,
        requesterUserId: each.requesterUserId,
        said:
          each.managerId === null || each.chatId === null
            ? null
            : { managerId: each.managerId, chatId: each.chatId },
        automationRunId: each.automationRunId,
      },
    ]),
  );

  return [...byId.values()];
}

function fromMessageIdsOf(origins: readonly CarriedOrigin[]): readonly string[] {
  return origins.flatMap(({ said, automationRunId }) => {
    const id = said?.chatId ?? automationRunId;

    return id === null ? [] : [id];
  });
}

export const lineFromMessageIds = (
  caller: FromMessageCaller,
  lineId: string,
): Effect.Effect<readonly string[], StoreFailure, DatabaseServices> =>
  Effect.map(findLineCarried({ ...caller, lineId }), (rows) => fromMessageIdsOf(carriedOf(rows)));

function hasMultipleCauses(
  lines: readonly RowOf<typeof findNamedLine>[],
  carried: readonly RowOf<typeof findNamedCarried>[],
  uniqueCarried: readonly CarriedOrigin[],
): boolean {
  if (lines.length > 1) return true;

  if (lines.length === 1 && uniqueCarried.length > 0) return true;

  if (lines.length === 0) {
    const memberCount = uniqueCarried.filter((each) => each.said !== null).length;
    const runCount = uniqueCarried.filter((each) => each.automationRunId !== null).length;

    if (memberCount > 1 || runCount > 1) return true;

    const carriedLines = new Set(carried.map((each) => each.lineId)).size;

    if (carriedLines > 1 && uniqueCarried.length > 1 && memberCount + runCount > 0) return true;
  }

  return false;
}

function turnLine(line: RowOf<typeof findNamedLine>): TurnLine {
  return { chatId: line.chatId, requesterUserId: line.requesterUserId };
}

const namedCause = (caller: FromMessageCaller, chatId: string) =>
  Effect.gen(function* () {
    const line = yield* findNamedLine({ ...caller, chatId });

    if (Option.isSome(line)) {
      return Option.some<TurnCause>({
        kind: TURN_CAUSE.LINE,
        how: ORIGIN_LINK_HOW.NAMED,
        ...turnLine(line.value),
      });
    }

    const carried = yield* findNamedCarried({ ...caller, chatId });

    return Option.map(
      carried,
      (found): TurnCause => ({
        kind: TURN_CAUSE.CARRIED,
        how: ORIGIN_LINK_HOW.NAMED,
        origins: carriedOf([found]),
      }),
    );
  });

const turnCause = (caller: FromMessageCaller, turnId: string) =>
  Effect.gen(function* () {
    const request = { ...caller, turnId };
    const [lines, carried] = yield* Effect.all([findTurnLines(request), findTurnCarried(request)]);
    const uniqueCarried = carriedOf(carried);

    if (hasMultipleCauses(lines, carried, uniqueCarried)) {
      const requesters = requestersOf(lines, carried);

      return {
        kind: TURN_CAUSE.SEVERAL,
        requesterNames: requesters,
        lines: lines.map(turnLine),
        origins: uniqueCarried,
      } satisfies TurnCause;
    }

    const [only] = lines;

    if (only !== undefined) {
      return {
        kind: TURN_CAUSE.LINE,
        how: ORIGIN_LINK_HOW.ONLY,
        ...turnLine(only),
      } satisfies TurnCause;
    }

    if (uniqueCarried.length > 0) {
      return {
        kind: TURN_CAUSE.CARRIED,
        how: ORIGIN_LINK_HOW.INHERITED,
        origins: uniqueCarried,
      } satisfies TurnCause;
    }

    return { kind: TURN_CAUSE.NONE } satisfies TurnCause;
  });

export function findTurnCause(
  caller: FromMessageCaller,
  ask: FromMessageAsk,
): Effect.Effect<TurnCause, StoreFailure, DatabaseServices> {
  return Effect.gen(function* () {
    if (ask.named !== undefined) {
      if (ask.named === FROM_MESSAGE_NONE) return { kind: TURN_CAUSE.NONE };
      const named = yield* namedCause(caller, ask.named);

      if (Option.isSome(named)) return named.value;
    }

    if (ask.turnId === null) return { kind: TURN_CAUSE.NONE };

    return yield* turnCause(caller, ask.turnId);
  });
}

const findTurnMemberLine = SqlSchema.findOneOption({
  Request: TurnRequestSchema,
  Result: Schema.Struct({ lineId: Schema.String }),
  execute: (request) =>
    Database.use((db) =>
      db
        .select({ lineId: messages.id })
        .from(inboxMessage)
        .innerJoin(messages, eq(messages.id, inboxMessage.lineId))
        .where(and(memberLineOfCaller(request), eq(messages.turnId, request.turnId)))
        .limit(1),
    ),
});

export function turnTookMemberLine(
  caller: FromMessageCaller,
  turnId: string,
): Effect.Effect<boolean, StoreFailure, DatabaseServices> {
  return Effect.map(findTurnMemberLine({ ...caller, turnId }), Option.isSome);
}

export function findTurnCarriedOrigins(
  caller: FromMessageCaller,
  turnId: string,
): Effect.Effect<readonly CarriedOrigin[], StoreFailure, DatabaseServices> {
  return Effect.map(findTurnCarried({ ...caller, turnId }), carriedOf);
}

export function fromMessageReachedBy(
  userId: string,
  fromMessage: AnyColumn | SQL,
): SQL<FromMessage | null> {
  const managerId = sql`(${fromMessage} ->> 'agentId')::uuid`;

  const reached = exists(
    queryBuilder
      .select({ one: sql`1` })
      .from(fromManager)
      .where(
        and(
          eq(fromManager.id, managerId),
          eq(fromManager.kind, AGENT_KIND.MANAGER),
          agentReachableBy(userId, fromManager),
        ),
      ),
  );

  const slackAuthor = sql`coalesce(
    ${inboxMessage.slackAuthor},
    case when ${inboxMessage.userId} is null then (
      select jsonb_strip_nulls(jsonb_build_object(
        'name', ${messages.metadata} ->> 'by',
        'picture', ${messages.metadata} ->> 'by_avatar'
      ))
      from ${messages}
      where ${messages.id} = ${inboxMessage.lineId}
        and ${messages.metadata} ->> 'channel' = ${MESSAGE_CHANNEL.SLACK}
        and ${messages.metadata} ->> 'by' is not null
    ) end
  )`;

  const details = queryBuilder
    .select({
      details: sql`jsonb_strip_nulls(jsonb_build_object(
        'threadRoot', ${inboxMessage.threadRoot},
        'requesterUserId', ${lineRequesterUserId},
        'slackAuthor', ${slackAuthor}
      )) || case when (${slackAuthor}) is not null then '{"requesterUserId": null}'::jsonb else '{}'::jsonb end`,
    })
    .from(inboxMessage)
    .where(
      and(
        eq(inboxMessage.agentId, managerId),
        sql`${inboxMessage.chatId} = ${fromMessage} ->> 'chatId'`,
      ),
    );

  return sql<FromMessage | null>`case when ${reached} then jsonb_strip_nulls(${fromMessage} || coalesce((${details}), '{}'::jsonb)) else null end`;
}

export function threadFromMessage(
  userId: string,
  itemId: AnyColumn | SQL,
): SQL<FromMessage | null> {
  const how = sql`case when ${originLink.how} = ${ORIGIN_LINK_HOW.INHERITED}::text then ${FROM_MESSAGE_HOW.INFERRED}::text else ${originLink.how} end`;

  const said = queryBuilder
    .select({
      said: sql`jsonb_strip_nulls(jsonb_build_object('agentId', ${origin.agentId}, 'chatId', ${origin.chatId}, 'how', ${how}, 'requesterUserId', ${origin.requesterUserId}))`,
    })
    .from(originLink)
    .innerJoin(origin, eq(origin.id, originLink.originId))
    .innerJoin(threadOpening, eq(threadOpening.id, originLink.inboxMessageId))
    .where(
      and(
        sql`${threadOpening.itemId} = ${itemId}`,
        eq(originLink.subjectKind, ORIGIN_SUBJECT.MESSAGE),
        eq(origin.kind, ORIGIN_KIND.MEMBER_MESSAGE),
        exists(
          queryBuilder
            .select({ one: sql`1` })
            .from(threadManager)
            .where(
              and(
                eq(threadManager.id, origin.agentId),
                eq(threadManager.kind, AGENT_KIND.MANAGER),
                agentReachableBy(userId, threadManager),
              ),
            ),
        ),
      ),
    )
    .orderBy(asc(threadOpening.createdAt), asc(originLink.position))
    .limit(1);

  return sql<FromMessage | null>`(${said})`;
}
