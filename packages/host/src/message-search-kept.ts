import type { AgentSummary } from "@repo/features/agent-wire";
import { inboxLineKind } from "@repo/features/inbox-list-model";
import { INBOX_MESSAGE_AUTHOR } from "@repo/features/inbox-wire";
import { MANAGER_CHAT_AUTHOR } from "@repo/features/manager-chat-live";
import {
  MESSAGE_SEARCH_FIELD,
  MESSAGE_SEARCH_KIND,
  MESSAGE_SEARCH_LIMITS,
  type MessageSearchHit,
  type MessageSearchParams,
} from "@repo/features/message-search-live";
import { messageSearchWords, searchesMessageText } from "@repo/features/message-search-query";
import { agentName } from "@repo/features/model-label";
import { matchesTokens, matchRanges, searchTokens } from "@repo/features/search-tokens";
import type { EntityPool, RowCollection } from "@repo/sync";
import { and, createLiveQueryCollection, ilike, inArray } from "@tanstack/db";
import { Effect } from "effect";
import { INBOX_THREAD, type PlacedInboxRow } from "./inbox-collections.js";
import { INBOX_MESSAGE, type ThreadMessage } from "./inbox-messages.js";
import { MESSAGE, type PooledMessage } from "./messages-pool.js";
import { pooledOrElse, preloadedRows } from "./pooled-kept.js";

type HitAgent = AgentSummary & { readonly workspaceId?: string | undefined };

interface KeptSearchDependencies {
  readonly pool: EntityPool;
  readonly agentsListed: () => readonly HitAgent[];
}

type Said = Pick<ThreadMessage, "id" | "author" | "text" | "createdAt">;

type KeptHit = Omit<MessageSearchHit, "rank">;

const NO_HITS: readonly MessageSearchHit[] = [];

const orElse = pooledOrElse("host.messageSearch.pooledUnread");

const QUOTE = '"';

const OR_WORD = "or";

function plainTokens({ query, filters }: MessageSearchParams): readonly string[] {
  if (filters !== undefined || !searchesMessageText(query) || query.includes(QUOTE)) return [];
  const tokens = searchTokens(query);

  return messageSearchWords(query).excludes || tokens.includes(OR_WORD) ? [] : tokens;
}

function saysAll(text: Parameters<typeof ilike>[0], tokens: readonly string[]) {
  return tokens.map((token) => ilike(text, `%${token}%`)).reduce((all, one) => and(all, one));
}

function chatsSaying(
  collection: RowCollection<PooledMessage, string>,
  agentIds: readonly string[],
  tokens: readonly string[],
): Effect.Effect<readonly PooledMessage[]> {
  return preloadedRows(() =>
    createLiveQueryCollection({
      query: (q) =>
        q
          .from({ message: collection })
          .where(({ message }) => inArray(message.agentId, [...agentIds]))
          .where(({ message }) => saysAll(message.text, tokens))
          .orderBy(({ message }) => message.createdAt, "desc")
          .limit(MESSAGE_SEARCH_LIMITS.SOURCE_HITS),
      startSync: true,
      gcTime: 0,
    }),
  );
}

function threadsSaying(
  collection: RowCollection<ThreadMessage, string>,
  threadIds: readonly string[],
  tokens: readonly string[],
): Effect.Effect<readonly ThreadMessage[]> {
  return preloadedRows(() =>
    createLiveQueryCollection({
      query: (q) =>
        q
          .from({ message: collection })
          .where(({ message }) => inArray(message.threadId, [...threadIds]))
          .where(({ message }) => saysAll(message.text, tokens))
          .orderBy(({ message }) => message.createdAt, "desc")
          .limit(MESSAGE_SEARCH_LIMITS.SOURCE_HITS),
      startSync: true,
      gcTime: 0,
    }),
  );
}

function threadsOf(
  collection: RowCollection<PlacedInboxRow, string>,
  agentIds: readonly string[],
): Effect.Effect<ReadonlyMap<string, PlacedInboxRow>> {
  return Effect.map(
    preloadedRows(() =>
      createLiveQueryCollection({
        query: (q) =>
          q
            .from({ thread: collection })
            .where(({ thread }) => inArray(thread.agentId, [...agentIds])),
        startSync: true,
        gcTime: 0,
      }),
    ),
    (rows) => new Map(rows.map((row) => [row.id, row])),
  );
}

function snippetOf(text: string, tokens: readonly string[]) {
  const line = text.replace(/\s+/gu, " ").trim();
  const first = matchRanges(line, tokens)[0]?.start ?? 0;
  const from = Math.max(0, first - MESSAGE_SEARCH_LIMITS.CONTEXT_CHARS / 2);
  const snippet = line.slice(from, from + MESSAGE_SEARCH_LIMITS.CONTEXT_CHARS * 2);

  return {
    snippet,
    marks: matchRanges(snippet, tokens).map(({ start, end }): readonly [number, number] => [
      start,
      end,
    ]),
  };
}

function hitOf(
  said: Said,
  agent: HitAgent,
  workspaceId: string,
  person: { readonly id: string | null; readonly name: string | null },
  tokens: readonly string[],
) {
  const byAgent = said.author === INBOX_MESSAGE_AUTHOR.AGENT;

  return {
    field: MESSAGE_SEARCH_FIELD.MESSAGE,
    id: said.id,
    workspaceId,
    agentId: agent.id,
    taskNumber: null,
    authorKind: byAgent ? MANAGER_CHAT_AUTHOR.AGENT : MANAGER_CHAT_AUTHOR.PERSON,
    authorUserId: byAgent ? null : person.id,
    authorName: byAgent ? agentName(agent) : person.name,
    agentModel: agent.model,
    agentFace: agent.face ?? null,
    at: said.createdAt,
    ...snippetOf(said.text, tokens),
  };
}

function placedHits(hits: readonly KeptHit[]): readonly MessageSearchHit[] {
  const places = new Map<string, KeptHit[]>();

  for (const hit of hits.toSorted((one, other) => other.at - one.at)) {
    const place = places.get(hit.placeId) ?? [];

    if (place.length < MESSAGE_SEARCH_LIMITS.HITS_A_PLACE) place.push(hit);
    places.set(hit.placeId, place);
  }

  return [...places.values()]
    .flat()
    .slice(0, MESSAGE_SEARCH_LIMITS.HITS)
    .map((hit, rank) => ({ ...hit, rank }));
}

function chatHit(
  message: PooledMessage,
  agent: HitAgent | undefined,
  workspaceId: string,
  tokens: readonly string[],
): readonly KeptHit[] {
  if (message.itemId !== null || agent === undefined) return [];
  const person = { id: message.userId, name: message.name };

  return [
    {
      ...hitOf(message, agent, workspaceId, person, tokens),
      kind:
        message.threadRoot === null
          ? MESSAGE_SEARCH_KIND.MANAGER_CHAT
          : MESSAGE_SEARCH_KIND.MANAGER_THREAD,
      placeId: agent.id,
      placeName: agentName(agent),
      chatId: message.chatId,
      threadRoot: message.threadRoot,
      itemId: null,
      taskId: null,
    },
  ];
}

function threadHit(
  message: ThreadMessage,
  thread: PlacedInboxRow | undefined,
  agent: HitAgent | undefined,
  workspaceId: string,
  tokens: readonly string[],
): readonly KeptHit[] {
  if (thread === undefined || agent === undefined) return [];
  const person = { id: message.member?.userId ?? null, name: message.member?.name ?? null };

  return [
    {
      ...hitOf(message, agent, workspaceId, person, tokens),
      kind: MESSAGE_SEARCH_KIND.INBOX_THREAD,
      placeId: thread.id,
      placeName: thread.title,
      chatId: null,
      threadRoot: null,
      itemId: thread.id,
      taskId: thread.taskId ?? null,
      itemKind: inboxLineKind(thread),
    },
  ];
}

export function keptMessageSearch({ pool, agentsListed }: KeptSearchDependencies) {
  const found = Effect.fnUntraced(function* (params: MessageSearchParams) {
    const tokens = plainTokens(params);
    const { workspaceId } = params;

    if (tokens.length === 0 || workspaceId === undefined) return NO_HITS;

    const agents = new Map(
      agentsListed().flatMap((agent) =>
        agent.workspaceId === workspaceId ? [[agent.id, agent] as const] : [],
      ),
    );

    const agentIds = [...agents.keys()];
    const threads = yield* threadsOf(yield* pool.collection(INBOX_THREAD), agentIds);

    const [chats, inbox] = yield* Effect.all(
      [
        Effect.flatMap(pool.collection(MESSAGE), (rows) => chatsSaying(rows, agentIds, tokens)),
        Effect.flatMap(pool.collection(INBOX_MESSAGE), (rows) =>
          threadsSaying(rows, [...threads.keys()], tokens),
        ),
      ],
      { concurrency: "unbounded" },
    );

    const says = ({ text }: Said) => matchesTokens([text], tokens);

    return placedHits([
      ...chats
        .filter(says)
        .flatMap((message) =>
          chatHit(message, agents.get(message.agentId ?? ""), workspaceId, tokens),
        ),
      ...inbox.filter(says).flatMap((message) => {
        const thread = threads.get(message.threadId);

        return threadHit(message, thread, agents.get(thread?.agentId ?? ""), workspaceId, tokens);
      }),
    ]);
  });

  return (params: MessageSearchParams) => orElse(found(params), Effect.succeed(NO_HITS));
}
