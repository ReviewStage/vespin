import type { AgentSummary } from "@repo/features/agent-wire";
import { inboxLineKind } from "@repo/features/inbox-list-model";
import { INBOX_MESSAGE_AUTHOR } from "@repo/features/inbox-wire";
import type { LIVE_READ } from "@repo/features/live-wire";
import { MANAGER_CHAT_AUTHOR } from "@repo/features/manager-chat-live";
import {
  type KeptMessageHitsFollow,
  MESSAGE_SEARCH_FIELD,
  MESSAGE_SEARCH_KIND,
  MESSAGE_SEARCH_LIMITS,
  type MessageSearchHit,
} from "@repo/features/message-search-live";
import { messageSearchWords, searchesMessageText } from "@repo/features/message-search-query";
import { agentName } from "@repo/features/model-label";
import { matchesTokens, matchRanges, searchTokens } from "@repo/features/search-tokens";
import type { EntityPool, RowCollection } from "@repo/sync";
import { and, createLiveQueryCollection, ilike, inArray } from "@tanstack/db";
import { Data, Effect, type Scope } from "effect";
import { type AppKeptMessageHits, NO_KEYS_HELD } from "./app-state.js";
import { NOT_STORED } from "./held-kept.js";
import { INBOX_THREAD, type PlacedInboxRow } from "./inbox-collections.js";
import { INBOX_MESSAGE, type ThreadMessage } from "./inbox-messages.js";
import { type HeldSlice, heldSlice } from "./live-collection.js";
import { MESSAGE, type PooledMessage } from "./messages-pool.js";
import { preloadedRows } from "./pooled-kept.js";

type HitAgent = AgentSummary & { readonly workspaceId?: string | undefined };

export class KeptHitsKey extends Data.Class<KeptMessageHitsFollow> {}

interface KeptSearchDependencies {
  readonly pool: EntityPool;
  readonly agentListed: (agentId: string) => HitAgent | undefined;
}

type Said = Pick<ThreadMessage, "id" | "author" | "text" | "createdAt">;

type KeptHit = Omit<MessageSearchHit, "rank">;

const NO_HITS: readonly MessageSearchHit[] = [];

const QUOTE = '"';

const OR_WORD = "or";

function plainTokens(query: string): readonly string[] {
  if (!searchesMessageText(query) || query.includes(QUOTE)) return [];
  const tokens = searchTokens(query);

  return messageSearchWords(query).excludes || tokens.includes(OR_WORD) ? [] : tokens;
}

function saysAll(text: Parameters<typeof ilike>[0], tokens: readonly string[]) {
  return tokens.map((token) => ilike(text, `%${token}%`)).reduce((all, one) => and(all, one));
}

function chatsSaying(
  collection: RowCollection<PooledMessage, string>,
  tokens: readonly string[],
): Effect.Effect<readonly PooledMessage[]> {
  return preloadedRows(() =>
    createLiveQueryCollection({
      query: (q) =>
        q
          .from({ message: collection })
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
  tokens: readonly string[],
): Effect.Effect<readonly ThreadMessage[]> {
  return preloadedRows(() =>
    createLiveQueryCollection({
      query: (q) =>
        q
          .from({ message: collection })
          .where(({ message }) => saysAll(message.text, tokens))
          .orderBy(({ message }) => message.createdAt, "desc")
          .limit(MESSAGE_SEARCH_LIMITS.SOURCE_HITS),
      startSync: true,
      gcTime: 0,
    }),
  );
}

function threadsNamed(
  collection: RowCollection<PlacedInboxRow, string>,
  ids: readonly string[],
): Effect.Effect<ReadonlyMap<string, PlacedInboxRow>> {
  if (ids.length === 0) return Effect.succeed(new Map());

  return Effect.map(
    preloadedRows(() =>
      createLiveQueryCollection({
        query: (q) =>
          q.from({ thread: collection }).where(({ thread }) => inArray(thread.id, [...ids])),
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

function keptMessageSearch({ pool, agentListed }: KeptSearchDependencies) {
  const agentIn = (agentId: string, asked: string) => {
    const agent = agentListed(agentId);
    const workspaceId = agent?.workspaceId;

    return agent === undefined || workspaceId !== asked ? undefined : { agent, workspaceId };
  };

  const chatHit = (
    message: PooledMessage,
    tokens: readonly string[],
    workspace: string,
  ): readonly KeptHit[] => {
    if (message.itemId !== null || message.agentId === null) return [];
    const home = agentIn(message.agentId, workspace);

    if (home === undefined) return [];
    const person = { id: message.userId, name: message.name };

    return [
      {
        ...hitOf(message, home.agent, home.workspaceId, person, tokens),
        kind:
          message.threadRoot === null
            ? MESSAGE_SEARCH_KIND.MANAGER_CHAT
            : MESSAGE_SEARCH_KIND.MANAGER_THREAD,
        placeId: message.agentId,
        placeName: agentName(home.agent),
        chatId: message.chatId,
        threadRoot: message.threadRoot,
        itemId: null,
        taskId: null,
      },
    ];
  };

  const threadHit = (
    message: ThreadMessage,
    thread: PlacedInboxRow | undefined,
    tokens: readonly string[],
    workspace: string,
  ): readonly KeptHit[] => {
    const home = thread === undefined ? undefined : agentIn(thread.agentId, workspace);

    if (thread === undefined || home === undefined) return [];
    const person = { id: message.member?.userId ?? null, name: message.member?.name ?? null };

    return [
      {
        ...hitOf(message, home.agent, home.workspaceId, person, tokens),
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
  };

  return Effect.fnUntraced(function* ({ query, workspaceId }: KeptMessageHitsFollow) {
    const tokens = plainTokens(query);

    if (tokens.length === 0) return NO_HITS;

    const [chats, inbox] = yield* Effect.all(
      [
        Effect.flatMap(pool.collection(MESSAGE), (rows) => chatsSaying(rows, tokens)),
        Effect.flatMap(pool.collection(INBOX_MESSAGE), (rows) => threadsSaying(rows, tokens)),
      ],
      { concurrency: "unbounded" },
    );

    const says = ({ text }: Said) => matchesTokens([text], tokens);

    const threads = yield* threadsNamed(yield* pool.collection(INBOX_THREAD), [
      ...new Set(inbox.map(({ threadId }) => threadId)),
    ]);

    return placedHits([
      ...chats.filter(says).flatMap((message) => chatHit(message, tokens, workspaceId)),
      ...inbox
        .filter(says)
        .flatMap((message) =>
          threadHit(message, threads.get(message.threadId), tokens, workspaceId),
        ),
    ]);
  });
}

export function heldKeptHits(
  dependencies: KeptSearchDependencies & {
    readonly gate: () => boolean;
    readonly tell: (held: AppKeptMessageHits) => void;
  },
): Effect.Effect<HeldSlice<KeptHitsKey>, never, Scope.Scope> {
  const search = keptMessageSearch(dependencies);

  return heldSlice<typeof LIVE_READ.KEPT_MESSAGE_HITS, KeptHitsKey>({
    empty: NO_KEYS_HELD,
    path: ({ workspaceId, query }) => [workspaceId, query],
    gate: dependencies.gate,
    follow: (key, answers) => Effect.map(search(key), (hits) => answers.answered(hits)),
    tell: dependencies.tell,
    kept: NOT_STORED,
    pause: true,
  });
}
