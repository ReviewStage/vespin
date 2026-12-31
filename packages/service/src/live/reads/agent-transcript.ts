import { LIVE_COUNT } from "@repo/database/core/live-statement";
import { queryBuilder } from "@repo/database/core/query";
import { memberDb } from "@repo/database/core/scoped-db";
import { readAgent, readAgentRouting } from "@repo/database/models/agent-store";
import { childConversationId } from "@repo/database/models/ids";
import { heldParts } from "@repo/database/models/message-parts";
import { type MessageCursor, messageStandingNow } from "@repo/database/models/message-reads";
import { ownedBy } from "@repo/database/models/owned-by";
import type { ConversationTarget } from "@repo/database/models/writer";
import { agentDelegationTable, agentTable } from "@repo/database/schemas/agent";
import { agentBootTable } from "@repo/database/schemas/agent-boot";
import { agentQueue } from "@repo/database/schemas/agent-queue";
import { oauthClient, user } from "@repo/database/schemas/auth";
import { deviceAgentLine } from "@repo/database/schemas/device-agent";
import { message, thread } from "@repo/database/schemas/message";
import { messagePart } from "@repo/database/schemas/message-part";
import { AGENT_LINE_ID, betweenAgents, reaction } from "@repo/database/schemas/reaction";
import { conversations, messages, standingLine, turns } from "@repo/database/schemas/storage";
import { voiceCallTable } from "@repo/database/schemas/voice-call";
import { type SyncTopic, TOPIC } from "@repo/database/sync/notification";
import {
  agentBootSync,
  agentDelegationSync,
  agentMessageReactionSync,
  agentQueueSync,
  conversationsSync,
  deviceAgentLineSync,
  messagesSync,
  turnsSync,
  userSync,
  voiceCallSync,
} from "@repo/database/sync/tables";
import { STARTING_GRACE_MILLIS } from "@repo/features/agent-status";
import { AGENT_TRANSCRIPT_READ, TRANSCRIPT_HEAD } from "@repo/features/agent-transcript-live";
import {
  AGENT_BOUNDS,
  agentCallIdSchema,
  agentCursorSchema,
  PART_CUT_FIELD,
} from "@repo/features/agent-wire";
import { DEVICE_AGENT_LINE_KIND } from "@repo/features/device-agent-wire";
import { LIVE_POLL } from "@repo/features/live-wire";
import {
  HELD_REPLY,
  type HeldReply,
  heldReplyOf,
  TRANSCRIPT_WINDOW,
} from "@repo/features/transcript-window";
import { readEither } from "@repo/wire/effect";
import { and, desc, eq, gt, inArray, isNotNull, ne, or, type SQL, sql } from "drizzle-orm";
import { type AnyPgColumn, alias } from "drizzle-orm/pg-core";
import { Clock, Effect, Option, Result } from "effect";
import { shownAgentById } from "../../agents/agent-reach.js";
import { CUT_END_CHARS, CUT_TOOLS, REASONING_PART_TYPE } from "../../agents/coder-host/part-cut.js";
import { CODER_TOOL_SET } from "../../agents/coder-host/tool-set.js";
import { cursorOfWire, cursorToWire } from "../../agents/coder-host/transcript.js";
import {
  agentTranscriptHead,
  workerStatusNow,
  workerTranscriptHead,
} from "../../agents/transcript-head.js";
import { unparsedWire } from "../../core.js";
import { HOSTED_REFUSAL } from "../../http/http-effect.js";
import {
  bindLiveRead,
  liveRowsStatement,
  outerJoined,
  ownOrder,
  WATCHED_LOOK,
} from "../live-read-binding.js";
import { LIVE_SCOPE } from "../live-scope.js";
import { countAnswerBytes, countAnswerWait } from "../transcript-metrics.js";

const asNumber = (value: SQL): SQL<number> => sql<number>`(${value})::float8`;

const TURN_CHANGED = sql`greatest(
  ${turns.queuedAt},
  coalesce(${turns.startedAt}, ${turns.queuedAt}),
  coalesce(${turns.settledAt}, ${turns.queuedAt}),
  coalesce(${turns.cancelRequestedAt}, ${turns.queuedAt})
)`;

const REACTIONS_FINGERPRINT = sql<string>`md5(string_agg(
  ${AGENT_LINE_ID} || '|' || ${reaction.reactorAgentId} || '|' || ${reaction.kind},
  ',' order by ${AGENT_LINE_ID} collate "C", ${reaction.reactorAgentId}, ${reaction.kind} collate "C"
))`;

const STOPPED = sql<number>`count(${turns.cancelRequestedAt})::int`;

const takingJournal = alias(messages, "taking_journal");

const sendingAgent = alias(agentTable, "sending_agent");

type WindowRow = (typeof AGENT_TRANSCRIPT_READ.parts.window.row)["Encoded"];

type PartRow = (typeof AGENT_TRANSCRIPT_READ.parts.windowParts.row)["Encoded"];

const windowMessage = alias(messages, "window_message");

const pastCursor = (
  row: { readonly seq: AnyPgColumn; readonly revision: AnyPgColumn },
  past: MessageCursor | undefined,
): SQL | undefined =>
  past === undefined ? undefined : or(gt(row.seq, past.seq), gt(row.revision, past.revision));

const CUT_TOOL_TYPES = sql.join(
  [...CUT_TOOLS].map((tool) => sql`${`tool-${tool}`}`),
  sql`, `,
);

const HELD_TOOLS = Object.keys(CODER_TOOL_SET).join(" ");

const retired = (element: SQL) => sql`(${element}->>'type' like 'tool-%'
  and substr(${element}->>'type', 6) <> all(string_to_array(${HELD_TOOLS}, ' ')))`;

const XID_AGES_COMPARED = 2 ** 30;

function mayLackPart(held: HeldReply, writtenBy: SQL, moved: SQL) {
  const lowestOpen = sql`${held.lowestOpen}::text::bigint`;
  const lowestOpenNow = sql`pg_snapshot_xmin(pg_current_snapshot())::text::bigint`;

  return or(
    ne(messages.id, held.messageId),
    isNotNull(messages.finishedAt),
    moved,
    sql`${lowestOpenNow} - ${lowestOpen} not between 0 and ${XID_AGES_COMPARED}::bigint`,
    sql`age(${writtenBy}) <= age(${lowestOpen}::text::xid8::xid)`,
  );
}

function windowPartsOf(
  target: ConversationTarget,
  reached: SQL,
  past: MessageCursor | undefined,
  held: HeldReply | undefined,
) {
  const element = queryBuilder
    .select({
      value: sql`held.part`.as("value"),
      writtenBy: sql`held.xmin`.as("written_by"),
      place: sql<number>`held.place`.as("place"),
      index: sql<number>`(row_number() over (order by held.place) - 1)::int`.as("index"),
      field: sql<string | null>`case
        when held.part->>'type' = ${REASONING_PART_TYPE}
          and jsonb_typeof(held.part->'text') = 'string' then ${PART_CUT_FIELD.TEXT}
        when held.part->>'type' in (${CUT_TOOL_TYPES})
          and held.part->'output' is not null then ${PART_CUT_FIELD.OUTPUT}
      end`.as("field"),
      words: sql<string | null>`case
        when held.part->>'type' = ${REASONING_PART_TYPE}
          and jsonb_typeof(held.part->'text') = 'string' then held.part->>'text'
        when held.part->>'type' in (${CUT_TOOL_TYPES})
          and jsonb_typeof(held.part->'output') = 'string' then held.part->>'output'
        when held.part->>'type' in (${CUT_TOOL_TYPES})
          and held.part->'output' is not null then (held.part->'output')::text
      end`.as("words"),
    })
    .from(sql`${messagePart} as held`)
    .where(and(sql`held.message_id = ${messages.id}`, sql`not ${retired(sql`held.part`)}`))
    .as("part");

  const cut = sql`coalesce(length(${element.words}) > ${AGENT_BOUNDS.MAX_PART_CHARS}, false)`;

  const newest = queryBuilder
    .select({ id: windowMessage.id })
    .from(windowMessage)
    .where(
      and(
        eq(windowMessage.conversationId, target.conversationId),
        ownedBy(windowMessage.userId, target.userId),
        standingLine(windowMessage),
        pastCursor(windowMessage, past),
      ),
    )
    .orderBy(desc(windowMessage.seq))
    .limit(TRANSCRIPT_WINDOW);

  return liveRowsStatement(
    AGENT_TRANSCRIPT_READ.parts.windowParts,
    {
      ordered: false,
      columns: {
        messageId: sql<string>`${messages.id}`,
        index: sql<number>`${element.index}`,
        part: sql<
          PartRow["part"]
        >`case when ${cut} then (${element.value} - ${element.field}) #- '{canonical,output}' else ${element.value} end`,
        cutField: sql<PartRow["cutField"]>`case when ${cut} then ${element.field} end`,
        bytes: sql<number | null>`case when ${cut} then octet_length(${element.words}) end`,
        head: sql<
          string | null
        >`case when ${cut} then left(${element.words}, ${CUT_END_CHARS}) end`,
        tail: sql<
          string | null
        >`case when ${cut} then right(${element.words}, ${CUT_END_CHARS}) end`,
      },
    },
    (selection) =>
      queryBuilder
        .select(selection)
        .from(messages)
        .innerJoin(conversations, eq(conversations.id, messages.conversationId))
        .crossJoinLateral(element)
        .where(
          and(
            eq(messages.conversationId, target.conversationId),
            ownedBy(messages.userId, target.userId),
            inArray(messages.id, newest),
            past === undefined || held === undefined
              ? undefined
              : mayLackPart(
                  held,
                  sql`${element.writtenBy}`,
                  sql`${element.index} <> ${element.place}`,
                ),
            reached,
          ),
        ),
  );
}

function windowOf(
  target: ConversationTarget,
  reached: SQL,
  past: MessageCursor | undefined,
  placesAsked: boolean,
) {
  return liveRowsStatement(
    AGENT_TRANSCRIPT_READ.parts.window,
    {
      ordered: false,
      columns: {
        id: messages.id,
        clientId: messages.clientId,
        turnId: sql<string | null>`${messages.turnId}`,
        role: messages.role,
        metadata: sql<WindowRow["metadata"]>`${messages.metadata}`,
        sender: messages.sender,
        senderName: messages.senderName,
        senderModel: messages.senderModel,
        memberId: outerJoined(user.id),
        memberName: outerJoined(user.name),
        viaClientId: messages.viaClientId,
        viaName: outerJoined(oauthClient.name),
        agentId: outerJoined(sendingAgent.id),
        agentTaskId: outerJoined(sendingAgent.taskId),
        automationId: messages.senderAutomationId,
        journalId: outerJoined(takingJournal.id),
        afterStep: messages.takenAfterStep,
        askTurnId: sql<string | null>`null::text`,
        askAfterStep: sql<number | null>`null::integer`,
        turnStatus: outerJoined(turns.status),
        turnModel: outerJoined(turns.model),
        turnEffort: turns.reasoningEffort,
        turnUsage: turns.usage,
        turnFailure: turns.failure,
        turnFastRefused: outerJoined(turns.fastRefused),
        turnSnapshotCommit: sql<string | null>`null::text`,
        turnFiles: turns.files,
        seq: asNumber(sql`${messages.seq}`),
        partCount: sql<number>`(
        select count(*)::int from ${heldParts(messages)}
          and not ${retired(sql`held.part`)}
      )`,
        ...(placesAsked && {
          places: sql<number>`(select count(*)::int from ${heldParts(messages)})`,
        }),
      },
      instants: {
        placedAt: messages.placedAt,
        finishedAt: messages.finishedAt,
        turnStartedAt: sql`coalesce(${turns.startedAt}, ${turns.queuedAt})`,
      },
    },
    ({ seq, partCount, places, ...selected }) =>
      ownOrder(
        queryBuilder
          .select({ ...selected, seq, partCount, ...(places && { places }) })
          .from(messages)
          .innerJoin(conversations, eq(conversations.id, messages.conversationId))
          .leftJoin(user, eq(user.id, messages.senderUserId))
          .leftJoin(oauthClient, eq(oauthClient.clientId, messages.viaClientId))
          .leftJoin(sendingAgent, eq(sendingAgent.id, messages.senderAgentId))
          .leftJoin(
            takingJournal,
            and(
              isNotNull(messages.takenAfterStep),
              eq(takingJournal.conversationId, messages.conversationId),
              eq(takingJournal.clientId, sql`${messages.turnId}::text`),
            ),
          )
          .leftJoin(
            turns,
            and(eq(turns.id, messages.turnId), eq(turns.conversationId, messages.conversationId)),
          )
          .where(
            and(
              eq(messages.conversationId, target.conversationId),
              ownedBy(messages.userId, target.userId),
              standingLine(messages),
              pastCursor(messages, past),
              reached,
            ),
          )
          .orderBy(desc(messages.seq))
          .limit(TRANSCRIPT_WINDOW),
      ),
  );
}

interface TranscriptParams {
  readonly ownerId: string;
  readonly conversationId: string;
  readonly parentConversationId: string;
  readonly [HELD_REPLY.QUERY]: string;
}

function transcriptStatements(params: TranscriptParams, reached: SQL, past?: MessageCursor) {
  const { ownerId: userId, conversationId, parentConversationId } = params;
  const target = { userId, conversationId };
  const held = params[HELD_REPLY.QUERY];

  const written = liveRowsStatement(
    AGENT_TRANSCRIPT_READ.parts.messages,
    {
      ordered: false,
      columns: {
        rows: LIVE_COUNT,
        seq: asNumber(sql`coalesce(max(${messages.seq}), 0)`),
      },
    },
    (selection) =>
      queryBuilder
        .select(selection)
        .from(messages)
        .where(
          and(
            eq(messages.conversationId, conversationId),
            ownedBy(messages.userId, userId),
            standingLine(messages),
            reached,
          ),
        ),
  );

  const run = liveRowsStatement(
    AGENT_TRANSCRIPT_READ.parts.turns,
    {
      ordered: false,
      columns: {
        status: turns.status,
        rows: LIVE_COUNT,
        stopped: STOPPED,
      },
      instants: { changedAt: sql<Date>`max(${TURN_CHANGED})` },
    },
    ({ status, rows, changedAt }) =>
      queryBuilder
        .select({ status, rows, stopped: STOPPED.as("stopped"), changedAt })
        .from(turns)
        .where(
          and(eq(turns.conversationId, conversationId), ownedBy(turns.userId, userId), reached),
        )
        .groupBy(turns.status),
  );

  const conversation = liveRowsStatement(
    AGENT_TRANSCRIPT_READ.parts.conversation,
    {
      ordered: false,
      columns: {
        id: conversations.id,
        title: conversations.title,
        revision: asNumber(sql`${conversations.journalRevision}`),
      },
    },
    (selection) =>
      queryBuilder
        .select(selection)
        .from(conversations)
        .where(
          and(eq(conversations.id, conversationId), ownedBy(conversations.userId, userId), reached),
        ),
  );

  const agent = liveRowsStatement(
    AGENT_TRANSCRIPT_READ.parts.agent,
    { ordered: false, columns: { id: agentTable.id, title: agentTable.title } },
    (selection) =>
      queryBuilder
        .select(selection)
        .from(agentTable)
        .where(
          and(
            eq(agentTable.conversationId, parentConversationId),
            ownedBy(agentTable.userId, userId),
            reached,
          ),
        ),
  );

  const workers = liveRowsStatement(
    AGENT_TRANSCRIPT_READ.parts.workers,
    {
      ordered: false,
      columns: {
        id: conversations.id,
        title: conversations.title,
        callId: outerJoined(agentDelegationTable.callId),
      },
    },
    (selection) =>
      queryBuilder
        .select(selection)
        .from(conversations)
        .leftJoin(
          agentDelegationTable,
          eq(agentDelegationTable.childConversationId, conversations.id),
        )
        .where(
          and(
            eq(conversations.parentConversationId, parentConversationId),
            ownedBy(conversations.userId, userId),
            reached,
          ),
        ),
  );

  const queueRevision = liveRowsStatement(
    AGENT_TRANSCRIPT_READ.parts.queueRevision,
    { ordered: false, columns: { revision: agentQueue.revision } },
    () =>
      queryBuilder
        .select({ revision: agentQueue.revision })
        .from(agentQueue)
        .innerJoin(agentTable, eq(agentTable.id, agentQueue.agentId))
        .where(
          and(
            eq(agentTable.conversationId, parentConversationId),
            ownedBy(agentTable.userId, userId),
            reached,
          ),
        ),
  );

  const launch = liveRowsStatement(
    AGENT_TRANSCRIPT_READ.parts.launch,
    {
      ordered: false,
      columns: {
        id: deviceAgentLine.id,
        step: deviceAgentLine.launchStep,
        claimed: sql<boolean>`${deviceAgentLine.claimedAt} is not null`,
        settled: sql<boolean>`${deviceAgentLine.settledAt} is not null`,
      },
    },
    (selection) =>
      ownOrder(
        queryBuilder
          .select(selection)
          .from(deviceAgentLine)
          .innerJoin(agentTable, eq(agentTable.id, deviceAgentLine.agentId))
          .where(
            and(
              eq(agentTable.conversationId, conversationId),
              ownedBy(agentTable.userId, userId),
              eq(deviceAgentLine.userId, userId),
              eq(deviceAgentLine.kind, DEVICE_AGENT_LINE_KIND.LAUNCH),
              reached,
            ),
          )
          .orderBy(desc(deviceAgentLine.seq))
          .limit(1),
      ),
  );

  const boot = liveRowsStatement(
    AGENT_TRANSCRIPT_READ.parts.boot,
    {
      ordered: false,
      columns: {
        attempt: agentBootTable.attempt,
        phase: agentBootTable.phase,
        failure: agentBootTable.failure,
        step: agentBootTable.step,
      },
    },
    (selection) =>
      ownOrder(
        queryBuilder
          .select(selection)
          .from(agentBootTable)
          .innerJoin(agentTable, eq(agentTable.id, agentBootTable.agentId))
          .where(
            and(
              eq(agentTable.conversationId, conversationId),
              ownedBy(agentTable.userId, userId),
              reached,
            ),
          ),
      ),
  );

  const calls = liveRowsStatement(
    AGENT_TRANSCRIPT_READ.parts.calls,
    { ordered: false, columns: { id: voiceCallTable.id } },
    (selection) =>
      queryBuilder
        .select(selection)
        .from(voiceCallTable)
        .innerJoin(agentTable, eq(agentTable.id, voiceCallTable.agentId))
        .where(
          and(
            eq(agentTable.conversationId, conversationId),
            ownedBy(agentTable.userId, userId),
            reached,
          ),
        ),
  );

  const reachedAgent = queryBuilder
    .select({ id: agentTable.id })
    .from(agentTable)
    .where(
      and(
        eq(agentTable.conversationId, conversationId),
        ownedBy(agentTable.userId, userId),
        reached,
      ),
    );

  const reactions = liveRowsStatement(
    AGENT_TRANSCRIPT_READ.parts.reactions,
    {
      ordered: false,
      columns: {
        lineId: REACTIONS_FINGERPRINT,
        reactorAgentId: sql<string>`''`,
        kind: sql<string>`''`,
      },
    },
    (selection) =>
      queryBuilder
        .select(selection)
        .from(reaction)
        .innerJoin(message, eq(message.id, reaction.messageId))
        .innerJoin(thread, eq(thread.id, message.threadId))
        .where(betweenAgents(sql`(${reachedAgent})`))
        .having(sql`count(*) > 0`),
  );

  return {
    messages: written,
    turns: run,
    conversation,
    agent,
    workers,
    queueRevision,
    launch,
    boot,
    calls,
    reactions,
    window: windowOf(target, reached, past, held !== ""),
    windowParts: windowPartsOf(target, reached, past, heldReplyOf(held)),
  };
}

const callIdOf = /* @__PURE__ */ Effect.fnUntraced(function* (call: string) {
  const read = readEither(agentCallIdSchema)(unparsedWire(call));

  if (Result.isFailure(read)) return yield* Effect.fail(HOSTED_REFUSAL.NOT_FOUND);

  return read.success;
});

function workerMoving(
  ownerId: string,
  agentId: string,
  parentConversationId: string,
  call: string,
) {
  const callId = readEither(agentCallIdSchema)(unparsedWire(call));

  if (Result.isFailure(callId)) return Effect.succeed("");

  return Effect.flatMap(readAgent(ownerId, agentId), (agent) =>
    Option.match(agent, {
      onNone: () => Effect.succeed(""),
      onSome: (found) =>
        Effect.map(
          workerStatusNow(
            found,
            { userId: ownerId, conversationId: parentConversationId },
            callId.success,
          ),
          (status) => status ?? "",
        ),
    }),
  );
}

export const agentTranscriptRead = bindLiveRead(AGENT_TRANSCRIPT_READ, {
  scope: { of: LIVE_SCOPE.AGENT, id: "agentId" },
  reads: [
    messagesSync,
    conversationsSync,
    turnsSync,
    agentDelegationSync,
    userSync,
    agentQueueSync,
    deviceAgentLineSync,
    agentBootSync,
    voiceCallSync,
    agentMessageReactionSync,
  ],
  topics: ({ conversationId, parentConversationId, agentId, userId }) => {
    const parent: readonly SyncTopic[] =
      parentConversationId === conversationId ? [] : [[TOPIC.CONVERSATION, parentConversationId]];

    return [
      [TOPIC.CONVERSATION, conversationId],
      ...parent,
      [TOPIC.AGENT, agentId],
      [TOPIC.ACCOUNT, userId],
    ];
  },
  statements: (params, reached, past) =>
    transcriptStatements(params, reached, past === undefined ? undefined : cursorOfWire(past)),
  cursor: {
    parts: ["window", "windowParts"],
    moving: {
      on: "agent",
      read: (params) =>
        params[TRANSCRIPT_HEAD.QUERY] !== TRANSCRIPT_HEAD.ASKED
          ? Effect.succeed("")
          : params.call !== ""
            ? workerMoving(params.ownerId, params.agentId, params.parentConversationId, params.call)
            : Effect.zipWith(
                readAgentRouting(params.ownerId, params.agentId),
                Clock.currentTimeMillis,
                (routing, now) =>
                  Option.match(routing, {
                    onNone: () => "",
                    onSome: ({ payer, subscriptionId, createdAt }) =>
                      JSON.stringify([
                        payer,
                        subscriptionId,
                        now > createdAt.getTime() + STARTING_GRACE_MILLIS,
                      ]),
                  }),
              ),
    },
    standing: ({ ownerId, conversationId }) =>
      Effect.map(messageStandingNow(ownerId, conversationId), ({ cursor, rewound }) => ({
        next: cursorToWire(cursor),
        stands: (asked) =>
          Option.match(rewound, {
            onNone: () => true,
            onSome: (at) => cursorOfWire(asked).revision >= at,
          }),
      })),
  },
  serve: ({ userId, id }, query) =>
    Effect.gen(function* () {
      const call = query.call;
      const callId = call === undefined ? undefined : yield* callIdOf(call);
      const cursor = query[LIVE_POLL.CURSOR];

      if (
        cursor !== undefined &&
        Result.isFailure(readEither(agentCursorSchema)(unparsedWire(cursor)))
      ) {
        return yield* Effect.fail(HOSTED_REFUSAL.INVALID_REQUEST);
      }

      const { agent, target } = yield* shownAgentById(yield* memberDb(userId), id);

      return {
        ownerId: target.userId,
        conversationId:
          callId === undefined
            ? target.conversationId
            : childConversationId(target.conversationId, callId),
        parentConversationId: target.conversationId,
        agentId: agent.id,
      };
    }),
  beside: ({ params }) =>
    params[TRANSCRIPT_HEAD.QUERY] !== TRANSCRIPT_HEAD.ASKED
      ? Effect.succeed({})
      : Effect.gen(function* () {
          const { agent, target } = yield* shownAgentById(
            yield* memberDb(params.userId),
            params.id,
          );

          const head =
            params.call === ""
              ? agentTranscriptHead(params.userId, agent, target)
              : Effect.flatMap(callIdOf(params.call), (callId) =>
                  workerTranscriptHead(agent, target, callId),
                );

          return yield* head.pipe(
            Effect.map((answered) => ({ head: answered })),
            Effect.catch((failure) =>
              Effect.as(
                Effect.logWarning(`an agent's transcript head could not be read: ${failure.error}`),
                {},
              ),
            ),
          );
        }),
  look: WATCHED_LOOK,
  woken: countAnswerWait,
  answered: countAnswerBytes,
});
