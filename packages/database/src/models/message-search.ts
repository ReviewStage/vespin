import { AGENT_KIND } from "@repo/features/agent-wire";
import { INBOX_ASK_LINE, INBOX_LINE, type InboxLineKind } from "@repo/features/inbox-list-model";
import { INBOX_ASK_STATUS, INBOX_MESSAGE_AUTHOR, INBOX_STATUS } from "@repo/features/inbox-wire";
import { MANAGER_CHAT_AUTHOR, type ManagerChatAuthor } from "@repo/features/manager-chat-live";
import type { ManagerFace } from "@repo/features/manager-face";
import {
  MESSAGE_SEARCH_FIELD,
  MESSAGE_SEARCH_KIND,
  MESSAGE_SEARCH_LIMITS,
  type MessageSearchContext,
  type MessageSearchField,
  type MessageSearchHit,
  type MessageSearchKind,
} from "@repo/features/message-search-live";
import {
  MESSAGE_SEARCH_FROM,
  MESSAGE_SEARCH_IN,
  MESSAGE_SEARCH_SORT,
  type MessageSearchFrom,
  type MessageSearchIn,
  type MessageSearchSort,
  type MessageSearchWireFilters,
  type MessageSearchWords,
} from "@repo/features/message-search-query";
import type { TaskStatus } from "@repo/features/task-wire";
import { taskKeyPrefix, typedTaskKeyOf } from "@repo/features/workspace-key";
import {
  and,
  asc,
  desc,
  eq,
  inArray,
  isNotNull,
  or,
  type SQL,
  type SQLWrapper,
  sql,
} from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import { Effect } from "effect";
import { SqlClient } from "effect/sql";
import { Database, inReadSnapshot } from "../core/query.js";
import { agentTable } from "../schemas/agent.js";
import { member, organization, user } from "../schemas/auth.js";
import { inboxItem } from "../schemas/inbox.js";
import { inboxMessage, SHOWN_AUTHOR_USER_ID, SLACK_AUTHOR_NAME } from "../schemas/inbox-message.js";
import { task } from "../schemas/task.js";
import { searchDocument, searchTrigram, taskSearchDocument } from "../search-expressions.js";
import { AGENT_SHOWN_NAME } from "./agent-store.js";
import { MESSAGE_AGENT, messageReachableBy } from "./manager-chat-reactions.js";
import { agentVisibleTo, itemVisibleTo, taskReachableBy } from "./workspace-store.js";

export interface MessageSearch {
  readonly userId: string;
  readonly workspaceId: string | undefined;
  readonly words: MessageSearchWords | undefined;
  readonly filters: MessageSearchWireFilters;
  readonly sort: MessageSearchSort;
}

const STATEMENT_TIMEOUT = "set local statement_timeout = '2s'";

const FEW_HITS = 5;

const LEAST_TRIGRAM_CHARS = 3;

const HEADLINE_CHARS = 100_000;

const LEADING_CHARS = 4_000;

const MOST_SNIPPET_CHARS = 400;

const RECENCY_SECONDS = 30 * 86_400;

const TS_RANK_NORMALIZATION = { LOG_LENGTH: 1, BOUNDED: 32 } as const;

const RANK_NORMALIZATION = TS_RANK_NORMALIZATION.LOG_LENGTH | TS_RANK_NORMALIZATION.BOUNDED;

const MARK = { START: "", STOP: "" } as const;

const MARKDOWN_LINK = String.raw`!?\[@?((?:\\.|[^\]\\\n])*)\]\((?:[^()\s]|\([^()\s]*\))*(?:\s"[^"]*")?\)`;

const MARKDOWN_STRONG = "**";

const HEADLINE_OPTIONS = `MaxFragments=2, MaxWords=${MESSAGE_SEARCH_LIMITS.SNIPPET_WORDS}, MinWords=8, ShortWord=0, StartSel=${MARK.START}, StopSel=${MARK.STOP}, FragmentDelimiter=" … "`;

const SOURCE = { MESSAGE: "message", ITEM: "item", TASK: "task" } as const;

type Source = (typeof SOURCE)[keyof typeof SOURCE];

const MATCHED = { WORDS: "words", LIKE: "like", SCOPE: "scope" } as const;

type Matched = (typeof MATCHED)[keyof typeof MATCHED];

type Found = Omit<MessageSearchHit, "rank" | "snippet" | "marks"> & {
  readonly score: number;
};

interface Placed {
  readonly found: Found;
  readonly source: Source;
  readonly matched: Matched;
}

interface Match {
  readonly matched: Matched;
  where(document: SQL, trigrams: readonly SQL[]): SQL;
  score(document: SQL, trigrams: readonly SQL[], at: SQLWrapper): SQL<number>;
}

const epochMillis = (at: SQLWrapper) =>
  sql<number>`floor(extract(epoch from (${at} at time zone 'UTC')) * 1000)::float8`.mapWith(Number);

function recency(at: SQLWrapper): SQL {
  return sql`(1 + greatest(extract(epoch from (now() - ${at})), 0) / ${RECENCY_SECONDS})`;
}

function tsQueryOf(words: MessageSearchWords): SQL {
  if (words.prefix === undefined) return sql`websearch_to_tsquery('english', ${words.whole})`;
  const prefixed = sql`to_tsquery('english', ${`${words.prefix}:*`})`;

  return words.rest === ""
    ? prefixed
    : sql`(websearch_to_tsquery('english', ${words.rest}) && ${prefixed})`;
}

function wordsMatch(query: SQL): Match {
  return {
    matched: MATCHED.WORDS,
    where: (document) => sql`${document} @@ ${query}`,
    score: (document, _trigrams, at) =>
      sql<number>`(ts_rank_cd(${document}, ${query}, ${RANK_NORMALIZATION}::int) / ${recency(at)})::float8`.mapWith(
        Number,
      ),
  };
}

const weightedAsTitle = (document: SQL): SQL => sql`setweight(${document}, 'A')`;

function likeMatch(whole: string): Match {
  return {
    matched: MATCHED.LIKE,
    where: (_document, trigrams) =>
      or(...trigrams.map((trigram) => sql`${whole} <% ${trigram}`)) ?? sql`false`,
    score: (_document, trigrams, at) =>
      sql<number>`(greatest(${sql.join(
        trigrams.map((trigram) => sql`word_similarity(${whole}, ${trigram})`),
        sql`, `,
      )}) / ${recency(at)})::float8`.mapWith(Number),
  };
}

const SCOPE_MATCH: Match = {
  matched: MATCHED.SCOPE,
  where: () => sql`true`,
  score: () => sql<number>`0::float8`.mapWith(Number),
};

function sameName(shown: SQLWrapper, name: string): SQL {
  return sql`lower(${shown}) = lower(${name})`;
}

function membersNamed(name: string): SQL {
  return sql`(select ${user.id} from ${user} where ${sameName(user.name, name)} or ${sameName(sql`split_part(${user.name}, ' ', 1)`, name)})`;
}

const MANAGER_NAMED = (name: string) =>
  and(eq(agentTable.kind, AGENT_KIND.MANAGER), sameName(AGENT_SHOWN_NAME, name)) ?? sql`false`;

function managersNamed(name: string): SQL {
  return sql`(select ${agentTable.id} from ${agentTable} where ${MANAGER_NAMED(name)})`;
}

interface TaskKeyed {
  readonly workspaceId: string;
  readonly number: number;
}

function tasksKeyed(keyed: readonly TaskKeyed[]): SQL {
  if (keyed.length === 0) return sql`false`;

  return sql`(${task.organizationId}, ${task.number}) in (${sql.join(
    keyed.map(({ workspaceId, number }) => sql`(${workspaceId}, ${number}::int)`),
    sql`, `,
  )})`;
}

function taskIdsKeyed(keyed: readonly TaskKeyed[]): SQL {
  return sql`(select ${task.id} from ${task} where ${tasksKeyed(keyed)})`;
}

interface SourceScope {
  readonly from: (from: MessageSearchFrom) => SQL;
  readonly in: (place: MessageSearchIn, keyed: readonly TaskKeyed[]) => SQL;
  readonly at: SQLWrapper;
}

function scoped(
  scope: SourceScope,
  filters: MessageSearchWireFilters,
  keyed: readonly TaskKeyed[],
): SQL | undefined {
  const from = filters.from ?? [];
  const places = filters.in ?? [];

  const tasked = places.find((place) => place.kind === MESSAGE_SEARCH_IN.TASK);
  const untasked = places.filter((place) => place.kind !== MESSAGE_SEARCH_IN.TASK);
  const placed = [...untasked, ...(tasked === undefined ? [] : [tasked])];

  return and(
    from.length === 0 ? undefined : or(...from.map(scope.from)),
    placed.length === 0 ? undefined : or(...placed.map((place) => scope.in(place, keyed))),
    filters.after === undefined
      ? undefined
      : sql`${scope.at} >= ${new Date(filters.after).toISOString()}::timestamptz`,
    filters.before === undefined
      ? undefined
      : sql`${scope.at} < ${new Date(filters.before).toISOString()}::timestamptz`,
  );
}

const MESSAGE_KIND = (userId: string) => sql<MessageSearchKind>`(case
  when ${inboxMessage.itemId} is not null and ${itemVisibleTo(userId)} then ${MESSAGE_SEARCH_KIND.INBOX_THREAD}
  when ${inboxMessage.threadRoot} is not null then ${MESSAGE_SEARCH_KIND.MANAGER_THREAD}
  else ${MESSAGE_SEARCH_KIND.MANAGER_CHAT} end)`;

const MESSAGE_SCOPE: SourceScope = {
  at: inboxMessage.createdAt,
  from: (from) => {
    switch (from.kind) {
      case MESSAGE_SEARCH_FROM.MEMBER:
        return sql`(${inboxMessage.author} = ${INBOX_MESSAGE_AUTHOR.MEMBER} and ${SHOWN_AUTHOR_USER_ID} in ${membersNamed(from.name)})`;
      case MESSAGE_SEARCH_FROM.AGENTS:
        return sql`${inboxMessage.author} = ${INBOX_MESSAGE_AUTHOR.AGENT}`;
      case MESSAGE_SEARCH_FROM.AGENT:
        return sql`(${inboxMessage.author} = ${INBOX_MESSAGE_AUTHOR.AGENT} and ${sameName(AGENT_SHOWN_NAME, from.name)})`;
    }
  },
  in: (place, keyed) => {
    switch (place.kind) {
      case MESSAGE_SEARCH_IN.TASK:
        return sql`${inboxItem.taskId} in ${taskIdsKeyed(keyed)}`;
      case MESSAGE_SEARCH_IN.MANAGER:
        return MANAGER_NAMED(place.name);
      case MESSAGE_SEARCH_IN.INBOX:
        return isNotNull(inboxMessage.itemId);
    }
  },
};

const ITEM_SCOPE: SourceScope = {
  at: inboxItem.postedAt,
  from: (from) => {
    switch (from.kind) {
      case MESSAGE_SEARCH_FROM.MEMBER:
        return sql`false`;
      case MESSAGE_SEARCH_FROM.AGENTS:
        return sql`true`;
      case MESSAGE_SEARCH_FROM.AGENT:
        return sameName(AGENT_SHOWN_NAME, from.name);
    }
  },
  in: (place, keyed) => {
    switch (place.kind) {
      case MESSAGE_SEARCH_IN.TASK:
        return sql`${inboxItem.taskId} in ${taskIdsKeyed(keyed)}`;
      case MESSAGE_SEARCH_IN.MANAGER:
        return MANAGER_NAMED(place.name);
      case MESSAGE_SEARCH_IN.INBOX:
        return sql`true`;
    }
  },
};

const TASK_SCOPE: SourceScope = {
  at: task.updatedAt,
  from: (from) =>
    from.kind === MESSAGE_SEARCH_FROM.MEMBER
      ? sql`${task.userId} in ${membersNamed(from.name)}`
      : sql`false`,
  in: (place, keyed) => {
    switch (place.kind) {
      case MESSAGE_SEARCH_IN.TASK:
        return tasksKeyed(keyed);
      case MESSAGE_SEARCH_IN.MANAGER:
        return sql`${task.managerAgentId} in ${managersNamed(place.name)}`;
      case MESSAGE_SEARCH_IN.INBOX:
        return sql`false`;
    }
  },
};

function ordered(
  match: Match,
  score: SQLWrapper,
  at: SQLWrapper,
  id: SQLWrapper,
  sort: MessageSearchSort,
) {
  return match.matched === MATCHED.SCOPE || sort === MESSAGE_SEARCH_SORT.NEWEST
    ? [desc(at), asc(id)]
    : [desc(score), desc(at), asc(id)];
}

const NULL_TEXT = sql<string | null>`null::text`;

const AUTHOR_WEIGHT = { OWN: 4, ADDRESSED: 2, OTHER: 1, TASK: 0.5 } as const;

const STARTER_NAME = "starter";

const STARTER = alias(inboxMessage, STARTER_NAME);

const FROM_STARTER = sql`${inboxMessage} as ${sql.identifier(STARTER_NAME)}`;

const weightOf = (weight: number): SQL => sql`${weight}::float8`;

function boosted(score: SQL<number>, weight: SQL): SQL<number> {
  return sql<number>`(${score} * ${weight})::float8`.mapWith(Number);
}

const ITEM_ADDRESSEE = sql<
  string | null
>`(select ${member.userId} from ${member} where ${member.organizationId} = ${inboxItem.organizationId} and ${member.userId} = ${inboxItem.addresseeId})`;

const ITEM_ASSIGNEE = sql<
  string | null
>`(select ${task.assigneeId} from ${task} inner join ${member} on ${member.organizationId} = ${task.organizationId} and ${member.userId} = ${task.assigneeId} where ${task.id} = ${inboxItem.taskId})`;

const ITEM_WAITS_ON = sql<string>`coalesce(${ITEM_ADDRESSEE}, ${ITEM_ASSIGNEE}, ${inboxItem.userId})`;

const THREAD_STARTER = sql<
  string | null
>`(select ${STARTER.userId} from ${FROM_STARTER} where ${STARTER.agentId} = ${inboxMessage.agentId} and ${STARTER.chatId} = ${inboxMessage.threadRoot} and ${STARTER.author} = ${INBOX_MESSAGE_AUTHOR.MEMBER})`;

const CHAT_OWNER = sql<string>`coalesce(${agentTable.servesUserId}, ${agentTable.userId})`;

function messageWeight(userId: string, isItem: SQL): SQL {
  const addressee = sql`coalesce(${inboxMessage.addresseeId}, (case when ${isItem} then ${ITEM_WAITS_ON} when ${inboxMessage.threadRoot} is not null then ${THREAD_STARTER} end), ${CHAT_OWNER})`;

  return sql`(case when ${inboxMessage.author} = ${INBOX_MESSAGE_AUTHOR.MEMBER} and ${SHOWN_AUTHOR_USER_ID} = ${userId} then ${weightOf(AUTHOR_WEIGHT.OWN)} when ${inboxMessage.author} = ${INBOX_MESSAGE_AUTHOR.AGENT} and ${addressee} = ${userId} then ${weightOf(AUTHOR_WEIGHT.ADDRESSED)} else ${weightOf(AUTHOR_WEIGHT.OTHER)} end)`;
}

function itemWeight(userId: string): SQL {
  return sql`(case when ${ITEM_WAITS_ON} = ${userId} then ${weightOf(AUTHOR_WEIGHT.ADDRESSED)} else ${weightOf(AUTHOR_WEIGHT.OTHER)} end)`;
}

function inWorkspace(column: SQLWrapper, search: MessageSearch): SQL | undefined {
  return search.workspaceId === undefined ? undefined : sql`${column} = ${search.workspaceId}`;
}

function excluded(column: SQLWrapper, ids: readonly string[]): SQL | undefined {
  return ids.length === 0
    ? undefined
    : sql`${column}::text not in (${sql.join(
        ids.map((id) => sql`${id}`),
        sql`, `,
      )})`;
}

interface SourceAsk {
  readonly search: MessageSearch;
  readonly match: Match;
  readonly keyed: readonly TaskKeyed[];
  readonly without: readonly string[];
}

function messagesFound({ search, match, keyed, without }: SourceAsk) {
  const document = searchDocument(inboxMessage.text);
  const trigrams = [searchTrigram(inboxMessage.text)];
  const kind = MESSAGE_KIND(search.userId);
  const isItem = sql`${kind} = ${MESSAGE_SEARCH_KIND.INBOX_THREAD}`;

  const score = boosted(
    match.score(weightedAsTitle(document), trigrams, inboxMessage.createdAt),
    messageWeight(search.userId, isItem),
  );

  const placeId = sql<string>`(case when ${isItem} then ${inboxItem.id}::text else ${MESSAGE_AGENT}::text end)`;
  const inPlace = ordered(match, score, inboxMessage.createdAt, inboxMessage.id, search.sort);

  return Database.use((db) => {
    const ranked = db
      .select({
        id: sql<string>`${inboxMessage.id}::text`.as("id"),
        kind: kind.as("kind"),
        field: sql<MessageSearchField>`${MESSAGE_SEARCH_FIELD.MESSAGE}`.as("field"),
        placeId: placeId.as("placeId"),
        placeName:
          sql<string>`(case when ${isItem} then ${inboxItem.title} else ${AGENT_SHOWN_NAME} end)`.as(
            "placeName",
          ),
        workspaceId: sql<string>`${agentTable.organizationId}`.as("workspaceId"),
        agentId: sql<string | null>`${MESSAGE_AGENT}::text`.as("agentId"),
        chatId: sql<string | null>`${inboxMessage.chatId}`.as("chatId"),
        threadRoot: sql<string | null>`${inboxMessage.threadRoot}`.as("threadRoot"),
        itemId: sql<string | null>`(case when ${isItem} then ${inboxMessage.itemId}::text end)`.as(
          "itemId",
        ),
        taskId: sql<string | null>`(case when ${isItem} then ${inboxItem.taskId}::text end)`.as(
          "taskId",
        ),
        taskNumber: sql<
          number | null
        >`(case when ${isItem} then (select ${task.number} from ${task} where ${task.id} = ${inboxItem.taskId}) end)`.as(
          "taskNumber",
        ),
        authorKind:
          sql<ManagerChatAuthor | null>`(case ${inboxMessage.author} when ${INBOX_MESSAGE_AUTHOR.MEMBER} then ${MANAGER_CHAT_AUTHOR.PERSON} else ${MANAGER_CHAT_AUTHOR.AGENT} end)`.as(
            "authorKind",
          ),
        authorUserId: SHOWN_AUTHOR_USER_ID.as("authorUserId"),
        authorName: sql<
          string | null
        >`coalesce(${SLACK_AUTHOR_NAME}, ${inboxMessage.authorName}, (select ${user.name} from ${user} where ${user.id} = ${inboxMessage.userId}), case when ${inboxMessage.author} = ${INBOX_MESSAGE_AUTHOR.AGENT} then ${AGENT_SHOWN_NAME} end)`.as(
          "authorName",
        ),
        at: epochMillis(inboxMessage.createdAt).as("at"),
        score: score.as("score"),
        inPlace:
          sql<number>`row_number() over (partition by ${placeId} order by ${sql.join(inPlace, sql`, `)})`.as(
            "inPlace",
          ),
      })
      .from(inboxMessage)
      .leftJoin(inboxItem, eq(inboxItem.id, inboxMessage.itemId))
      .innerJoin(agentTable, eq(agentTable.id, MESSAGE_AGENT))
      .where(
        and(
          match.where(document, trigrams),
          messageReachableBy(search.userId),
          inWorkspace(agentTable.organizationId, search),
          scoped(MESSAGE_SCOPE, search.filters, keyed),
          excluded(inboxMessage.id, without),
        ),
      )
      .as("ranked");

    return db
      .select()
      .from(ranked)
      .where(sql`${ranked.inPlace} <= ${MESSAGE_SEARCH_LIMITS.HITS_A_PLACE}`)
      .orderBy(...ordered(match, ranked.score, ranked.at, ranked.id, search.sort))
      .limit(MESSAGE_SEARCH_LIMITS.SOURCE_HITS);
  }).pipe(Effect.map((rows) => rows.map(({ inPlace: _inPlace, ...found }) => found)));
}

function itemsFound({ search, match, keyed, without }: SourceAsk) {
  const document = searchDocument(inboxItem.title);
  const trigrams = [searchTrigram(inboxItem.title)];

  const score = boosted(
    match.score(weightedAsTitle(document), trigrams, inboxItem.postedAt),
    itemWeight(search.userId),
  );

  return Database.use((db) =>
    db
      .select({
        id: sql<string>`${inboxItem.id}::text`,
        kind: sql<MessageSearchKind>`${MESSAGE_SEARCH_KIND.INBOX_THREAD}`,
        field: sql<MessageSearchField>`${MESSAGE_SEARCH_FIELD.TITLE}`,
        placeId: sql<string>`${inboxItem.id}::text`,
        placeName: inboxItem.title,
        workspaceId: inboxItem.organizationId,
        agentId: sql<string | null>`${inboxItem.agentId}::text`,
        chatId: NULL_TEXT,
        threadRoot: NULL_TEXT,
        itemId: sql<string | null>`${inboxItem.id}::text`,
        taskId: sql<string | null>`${inboxItem.taskId}::text`,
        taskNumber: sql<
          number | null
        >`(select ${task.number} from ${task} where ${task.id} = ${inboxItem.taskId})`,
        authorKind: sql<ManagerChatAuthor | null>`${MANAGER_CHAT_AUTHOR.AGENT}`,
        authorUserId: NULL_TEXT,
        authorName: sql<string | null>`${AGENT_SHOWN_NAME}`,
        at: epochMillis(inboxItem.postedAt),
        score,
      })
      .from(inboxItem)
      .innerJoin(agentTable, eq(agentTable.id, inboxItem.agentId))
      .where(
        and(
          match.where(document, trigrams),
          itemVisibleTo(search.userId),
          inWorkspace(inboxItem.organizationId, search),
          scoped(ITEM_SCOPE, search.filters, keyed),
          excluded(inboxItem.id, without),
        ),
      )
      .orderBy(...ordered(match, score, inboxItem.postedAt, inboxItem.id, search.sort))
      .limit(MESSAGE_SEARCH_LIMITS.SOURCE_HITS),
  );
}

function taskField(match: Match, query: SQL | undefined): SQL<MessageSearchField> {
  const named =
    match.matched === MATCHED.WORDS && query !== undefined
      ? sql`${searchDocument(task.name)} @@ ${query}`
      : match.matched === MATCHED.LIKE
        ? sql`true`
        : sql`${task.description} = ''`;

  return sql<MessageSearchField>`(case when ${named} then ${MESSAGE_SEARCH_FIELD.TITLE} else ${MESSAGE_SEARCH_FIELD.DESCRIPTION} end)`;
}

function tasksFound({ search, match, keyed, without }: SourceAsk, query: SQL | undefined) {
  const document = taskSearchDocument(task);
  const trigrams = [searchTrigram(task.name)];

  const score = boosted(
    match.score(document, trigrams, task.updatedAt),
    weightOf(AUTHOR_WEIGHT.TASK),
  );

  return Database.use((db) =>
    db
      .select({
        id: sql<string>`${task.id}::text`,
        kind: sql<MessageSearchKind>`${MESSAGE_SEARCH_KIND.TASK}`,
        field: taskField(match, query),
        placeId: sql<string>`${task.id}::text`,
        placeName: task.name,
        workspaceId: task.organizationId,
        agentId: NULL_TEXT,
        chatId: NULL_TEXT,
        threadRoot: NULL_TEXT,
        itemId: NULL_TEXT,
        taskId: sql<string | null>`${task.id}::text`,
        taskNumber: sql<number | null>`${task.number}`,
        authorKind: sql<ManagerChatAuthor | null>`(case when ${task.userId} is null then null else ${MANAGER_CHAT_AUTHOR.PERSON} end)`,
        authorUserId: task.userId,
        authorName: sql<
          string | null
        >`(select ${user.name} from ${user} where ${user.id} = ${task.userId})`,
        at: epochMillis(task.updatedAt),
        score,
      })
      .from(task)
      .where(
        and(
          match.where(document, trigrams),
          taskReachableBy(search.userId),
          inWorkspace(task.organizationId, search),
          scoped(TASK_SCOPE, search.filters, keyed),
          excluded(task.id, without),
        ),
      )
      .orderBy(...ordered(match, score, task.updatedAt, task.id, search.sort))
      .limit(MESSAGE_SEARCH_LIMITS.SOURCE_HITS),
  );
}

function readerWorkspaces(userId: string) {
  return Database.use((db) =>
    db
      .select({ id: organization.id, name: organization.name })
      .from(member)
      .innerJoin(organization, eq(organization.id, member.organizationId))
      .where(eq(member.userId, userId)),
  );
}

const resolveTaskKeys = Effect.fnUntraced(function* (search: MessageSearch) {
  const keys = (search.filters.in ?? []).flatMap((place) =>
    place.kind === MESSAGE_SEARCH_IN.TASK ? [typedTaskKeyOf(place.key)] : [],
  );

  if (keys.length === 0) return [];
  const reachable = yield* readerWorkspaces(search.userId);

  const workspaces = reachable.filter(
    (workspace) => search.workspaceId === undefined || workspace.id === search.workspaceId,
  );

  return keys.flatMap((key) =>
    key === undefined
      ? []
      : workspaces.flatMap((workspace) =>
          key.prefix === undefined ||
          taskKeyPrefix(workspace.name) === key.prefix.toLocaleUpperCase()
            ? [{ workspaceId: workspace.id, number: key.number }]
            : [],
        ),
  );
});

function rankedOrder(sort: MessageSearchSort) {
  return (a: Placed, b: Placed): number => {
    if (sort === MESSAGE_SEARCH_SORT.BEST && a.found.score !== b.found.score)
      return b.found.score - a.found.score;

    if (a.found.at !== b.found.at) return b.found.at - a.found.at;

    return a.found.id < b.found.id ? -1 : a.found.id > b.found.id ? 1 : 0;
  };
}

function grouped(placed: readonly Placed[]): readonly Placed[] {
  const places = new Map<string, Placed[]>();

  for (const one of placed) {
    const place = places.get(one.found.placeId) ?? [];

    if (place.length < MESSAGE_SEARCH_LIMITS.HITS_A_PLACE) place.push(one);
    places.set(one.found.placeId, place);
  }

  return [...places.values()].flat().slice(0, MESSAGE_SEARCH_LIMITS.HITS);
}

const WHITESPACE = /\s/u;

interface Snippet {
  readonly snippet: string;
  readonly marks: readonly (readonly [number, number])[];
}

function markedSnippet(headline: string): Snippet {
  let snippet = "";
  let spaced = false;
  let open: number | undefined;
  const marks: [number, number][] = [];

  for (const character of headline) {
    if (character === MARK.STOP) {
      if (open !== undefined && snippet.length > open) marks.push([open, snippet.length]);
      open = undefined;
    } else if (WHITESPACE.test(character)) {
      spaced = snippet.length > 0;
    } else {
      if (spaced) snippet += " ";
      spaced = false;

      if (character === MARK.START) open = snippet.length;
      else snippet += character;
    }

    if (snippet.length >= MOST_SNIPPET_CHARS) break;
  }

  if (open !== undefined && snippet.length > open) marks.push([open, snippet.length]);

  return { snippet, marks };
}

function leadingSnippet(text: string): Snippet {
  const words = text.split(/\s+/u).filter((word) => word !== "");
  const kept = words.slice(0, MESSAGE_SEARCH_LIMITS.SNIPPET_WORDS).join(" ");
  const cut = kept.length > MOST_SNIPPET_CHARS ? kept.slice(0, MOST_SNIPPET_CHARS) : kept;

  return {
    snippet:
      cut.length < kept.length || words.length > MESSAGE_SEARCH_LIMITS.SNIPPET_WORDS
        ? `${cut} …`
        : cut,
    marks: [],
  };
}

const SENTINELS = `${MARK.START}${MARK.STOP}`;

function shownWords(text: SQLWrapper): SQL<string> {
  return sql<string>`replace(regexp_replace(${text}, ${MARKDOWN_LINK}, '\\1', 'g'), ${MARKDOWN_STRONG}, '')`;
}

function headlineOf(text: SQLWrapper, query: SQL): SQL<string> {
  return sql<string>`ts_headline('english', translate(${shownWords(sql`left(${text}, ${HEADLINE_CHARS})`)}, ${SENTINELS}, ''), ${query}, ${HEADLINE_OPTIONS})`;
}

function leadingOf(text: SQLWrapper): SQL<string> {
  return shownWords(sql`left(${text}, ${LEADING_CHARS})`);
}

function anyWordOf(query: SQL): SQL {
  return sql`replace(${query}::text, ' & ', ' | ')::tsquery`;
}

function snippetOf({ headline, leading }: Said): Snippet {
  const marked = headline === null ? undefined : markedSnippet(headline);

  return marked === undefined || marked.marks.length === 0 ? leadingSnippet(leading) : marked;
}

interface Said {
  readonly id: string;
  readonly headline: string | null;
  readonly leading: string;
}

function idsIn(column: SQLWrapper, ids: readonly string[]): SQL {
  return inArray(sql`${column}::text`, [...ids]);
}

interface SaidAsk {
  readonly table: typeof inboxMessage | typeof inboxItem | typeof task;
  readonly id: SQLWrapper;
  readonly text: SQLWrapper;
  readonly ids: readonly string[];
  readonly query: SQL | undefined;
}

function saidRows({ table, id, text, ids, query }: SaidAsk) {
  if (ids.length === 0) return Effect.succeed<readonly Said[]>([]);

  return Database.use((db) =>
    db
      .select({
        id: sql<string>`${id}::text`,
        headline: query === undefined ? NULL_TEXT : headlineOf(text, query),
        leading: leadingOf(text),
      })
      .from(table)
      .where(idsIn(id, ids)),
  );
}

const TASK_TEXT = sql`(case when ${task.description} = '' then ${task.name} else ${task.description} end)`;

const saidOf = Effect.fnUntraced(function* (placed: readonly Placed[], query: SQL | undefined) {
  const idsOf = (source: Source, worded: boolean, field?: MessageSearchField) =>
    placed.flatMap(({ found, ...one }) =>
      one.source === source &&
      (one.matched === MATCHED.WORDS) === worded &&
      (field === undefined ||
        (found.field === MESSAGE_SEARCH_FIELD.TITLE) === (field === MESSAGE_SEARCH_FIELD.TITLE))
        ? [found.id]
        : [],
    );

  const asks = (worded: boolean): readonly SaidAsk[] => {
    const headlined = query === undefined || worded ? query : anyWordOf(query);

    return [
      {
        table: inboxMessage,
        id: inboxMessage.id,
        text: inboxMessage.text,
        ids: idsOf(SOURCE.MESSAGE, worded),
        query: headlined,
      },
      {
        table: inboxItem,
        id: inboxItem.id,
        text: inboxItem.title,
        ids: idsOf(SOURCE.ITEM, worded),
        query: headlined,
      },
      {
        table: task,
        id: task.id,
        text: task.name,
        ids: idsOf(SOURCE.TASK, worded, MESSAGE_SEARCH_FIELD.TITLE),
        query: headlined,
      },
      {
        table: task,
        id: task.id,
        text: worded ? task.description : TASK_TEXT,
        ids: idsOf(SOURCE.TASK, worded, MESSAGE_SEARCH_FIELD.DESCRIPTION),
        query: headlined,
      },
    ];
  };

  const said = new Map<string, Snippet>();

  for (const ask of [...asks(true), ...asks(false)]) {
    for (const row of yield* saidRows(ask)) {
      said.set(row.id, snippetOf(row));
    }
  }

  return said;
});

const CONTEXT_SOURCE_CHARS = 1_000;

const ASKED = alias(inboxMessage, "asked");

interface MessageStream {
  readonly kind: MessageSearchKind;
  readonly same: SQL;
  readonly key: SQL;
  readonly own: SQL;
  readonly earlier: readonly SQL[];
  readonly later: readonly SQL[];
}

const BY_SEQ = {
  key: sql`${inboxMessage.seq}`,
  own: sql`${ASKED.seq}`,
  earlier: [desc(inboxMessage.seq)],
  later: [asc(inboxMessage.seq)],
} as const;

const MESSAGE_STREAMS: readonly MessageStream[] = [
  {
    kind: MESSAGE_SEARCH_KIND.INBOX_THREAD,
    same: sql`${inboxMessage.itemId} = ${ASKED.itemId}`,
    key: sql`(${inboxMessage.createdAt}, ${inboxMessage.id})`,
    own: sql`(${ASKED.createdAt}, ${ASKED.id})`,
    earlier: [desc(inboxMessage.createdAt), desc(inboxMessage.id)],
    later: [asc(inboxMessage.createdAt), asc(inboxMessage.id)],
  },
  {
    kind: MESSAGE_SEARCH_KIND.MANAGER_THREAD,
    same: sql`${inboxMessage.agentId} = ${ASKED.agentId} and (${inboxMessage.threadRoot} = ${ASKED.threadRoot} or ${inboxMessage.chatId} = ${ASKED.threadRoot})`,
    ...BY_SEQ,
  },
  {
    kind: MESSAGE_SEARCH_KIND.MANAGER_CHAT,
    same: sql`${inboxMessage.agentId} = ${ASKED.agentId} and ${inboxMessage.chatId} is not null and (${inboxMessage.threadRoot} is null or ${inboxMessage.broadcast})`,
    ...BY_SEQ,
  },
];

function neighborOf(userId: string, stream: MessageStream, earlier: boolean): SQL<string | null> {
  const neighbor = sql`select ${shownWords(sql`left(${inboxMessage.text}, ${CONTEXT_SOURCE_CHARS})`)} from ${inboxMessage}
    left join ${inboxItem} on ${inboxItem.id} = ${inboxMessage.itemId}
    inner join ${agentTable} on ${agentTable.id} = ${MESSAGE_AGENT}
    where ${stream.same} and ${stream.key} ${earlier ? sql`<` : sql`>`} ${stream.own}
      and btrim(${inboxMessage.text}) <> '' and ${messageReachableBy(userId)}
    order by ${sql.join([...(earlier ? stream.earlier : stream.later)], sql`, `)} limit 1`;

  return sql<string | null>`(${neighbor})`;
}

function contextLine(text: string | null): string | null {
  const line = text
    ?.split("\n")
    .map((each) => each.replace(/\s+/gu, " ").trim())
    .find((each) => each !== "");

  if (line === undefined) return null;
  const characters = Array.from(line);

  return characters.length <= MESSAGE_SEARCH_LIMITS.CONTEXT_CHARS
    ? line
    : `${characters
        .slice(0, MESSAGE_SEARCH_LIMITS.CONTEXT_CHARS - 1)
        .join("")
        .trimEnd()}…`;
}

const contextOf = Effect.fnUntraced(function* (userId: string, placed: readonly Placed[]) {
  const context = new Map<string, MessageSearchContext>();

  for (const stream of MESSAGE_STREAMS) {
    const ids = placed.flatMap(({ found, source }) =>
      source === SOURCE.MESSAGE && found.kind === stream.kind ? [found.id] : [],
    );

    if (ids.length === 0) continue;

    const rows = yield* Database.use((db) =>
      db
        .select({
          id: sql<string>`${ASKED.id}::text`,
          before: neighborOf(userId, stream, true),
          after: neighborOf(userId, stream, false),
        })
        .from(ASKED)
        .where(idsIn(ASKED.id, ids)),
    );

    for (const row of rows) {
      context.set(row.id, { before: contextLine(row.before), after: contextLine(row.after) });
    }
  }

  return context;
});

const THREAD_NAME = "thread";

const THREAD = alias(inboxMessage, THREAD_NAME);

const FROM_THREAD = sql`${inboxMessage} as ${sql.identifier(THREAD_NAME)}`;

const IN_THREAD = sql`${THREAD.itemId} = ${inboxItem.id}`;

const THREAD_ASK = sql`${THREAD.ask} ->> 'status'`;

function lastInThread(value: SQL, where: SQL = sql`true`): SQL {
  return sql`(select ${value} from ${FROM_THREAD} where ${IN_THREAD} and ${where} order by ${THREAD.createdAt} desc, ${THREAD.id} desc limit 1)`;
}

const WITHDRAWN = sql`exists (select 1 from ${FROM_THREAD} where ${IN_THREAD} and ${THREAD_ASK} = ${INBOX_ASK_STATUS.WITHDRAWN})`;

const RESOLVED = sql`(${inboxItem.status} = ${INBOX_STATUS.CLOSED} and (${inboxItem.closedBy} is not null or (not ${WITHDRAWN} and ${inboxItem.closedReason} is null)))`;

const AGENTS_TURN = sql`coalesce(${inboxItem.status} = ${INBOX_STATUS.OPEN} and ${lastInThread(sql`${THREAD.author}`)} = ${INBOX_MESSAGE_AUTHOR.MEMBER}, false)`;

const ASKING = lastInThread(
  sql`${THREAD.ask} ->> 'type'`,
  sql`${THREAD_ASK} = ${INBOX_ASK_STATUS.OPEN}`,
);

const ASK_LINES = sql.join(
  Object.entries(INBOX_ASK_LINE).map(([type, line]) => sql`when ${type} then ${line}`),
  sql` `,
);

const SETTLED = sql`coalesce(${lastInThread(sql`${THREAD.answers} is not null`)}, false)`;

const ITEM_LINE = sql<InboxLineKind>`(${sql`case when ${RESOLVED} then ${INBOX_LINE.RESOLVED}::text else coalesce(case when not ${AGENTS_TURN} then (case ${ASKING} ${ASK_LINES} end) end, case when ${SETTLED} then ${INBOX_LINE.SETTLED}::text else ${INBOX_LINE.SAID}::text end) end`})`;

interface PlaceLooks {
  readonly agents: ReadonlyMap<
    string,
    { readonly model: string; readonly face: ManagerFace | null }
  >;
  readonly tasks: ReadonlyMap<string, TaskStatus>;
  readonly items: ReadonlyMap<string, InboxLineKind>;
}

const AGENT_KINDS: readonly (MessageSearchKind | null)[] = [
  MESSAGE_SEARCH_KIND.MANAGER_CHAT,
  MESSAGE_SEARCH_KIND.MANAGER_THREAD,
  MESSAGE_SEARCH_KIND.INBOX_THREAD,
];

function placeIdsOf(
  placed: readonly Placed[],
  kinds: readonly (MessageSearchKind | null)[],
  idOf: (found: Found) => string | null,
): readonly string[] {
  return [
    ...new Set(
      placed.flatMap(({ found }) => {
        const id = idOf(found);

        return kinds.includes(found.kind) && id !== null ? [id] : [];
      }),
    ),
  ];
}

const looksOf = Effect.fnUntraced(function* (userId: string, placed: readonly Placed[]) {
  const agentIds = placeIdsOf(placed, AGENT_KINDS, (found) => found.agentId);
  const taskIds = placeIdsOf(placed, [MESSAGE_SEARCH_KIND.TASK], (found) => found.taskId);
  const itemIds = placeIdsOf(placed, [MESSAGE_SEARCH_KIND.INBOX_THREAD], (found) => found.itemId);

  const agents =
    agentIds.length === 0
      ? []
      : yield* Database.use((db) =>
          db
            .select({
              id: sql<string>`${agentTable.id}::text`,
              model: agentTable.model,
              face: agentTable.face,
            })
            .from(agentTable)
            .where(and(idsIn(agentTable.id, agentIds), agentVisibleTo(userId))),
        );

  const tasks =
    taskIds.length === 0
      ? []
      : yield* Database.use((db) =>
          db
            .select({ id: sql<string>`${task.id}::text`, status: task.status })
            .from(task)
            .where(and(idsIn(task.id, taskIds), taskReachableBy(userId))),
        );

  const items =
    itemIds.length === 0
      ? []
      : yield* Database.use((db) =>
          db
            .select({ id: sql<string>`${inboxItem.id}::text`, line: ITEM_LINE })
            .from(inboxItem)
            .where(and(idsIn(inboxItem.id, itemIds), itemVisibleTo(userId))),
        );

  return {
    agents: new Map(agents.map((one) => [one.id, { model: one.model, face: one.face }])),
    tasks: new Map(tasks.map((one) => [one.id, one.status])),
    items: new Map(items.map((one) => [one.id, one.line])),
  } satisfies PlaceLooks;
});

function placeLook(
  found: Pick<Found, "kind" | "agentId" | "taskId" | "itemId">,
  looks: PlaceLooks,
) {
  const agent = found.agentId === null ? undefined : looks.agents.get(found.agentId);

  const taskStatus =
    found.kind === MESSAGE_SEARCH_KIND.TASK && found.taskId !== null
      ? looks.tasks.get(found.taskId)
      : undefined;

  const itemKind =
    found.kind === MESSAGE_SEARCH_KIND.INBOX_THREAD && found.itemId !== null
      ? looks.items.get(found.itemId)
      : undefined;

  return {
    agentModel: agent?.model ?? null,
    agentFace: agent?.face ?? null,
    taskStatus: taskStatus ?? null,
    itemKind: itemKind ?? null,
  };
}

const placedOf = (source: Source, matched: Matched) => (rows: readonly Found[]) =>
  rows.map((found): Placed => ({ found, source, matched }));

const foundBy = Effect.fnUntraced(function* (
  search: MessageSearch,
  match: Match,
  keyed: readonly TaskKeyed[],
  query: SQL | undefined,
  without: readonly string[],
) {
  const ask: SourceAsk = { search, match, keyed, without };
  const messages = yield* messagesFound(ask);
  const items = yield* itemsFound(ask);
  const tasks = yield* tasksFound(ask, query);

  return [
    ...placedOf(SOURCE.MESSAGE, match.matched)(messages),
    ...placedOf(SOURCE.ITEM, match.matched)(items),
    ...placedOf(SOURCE.TASK, match.matched)(tasks),
  ];
});

const queryNodes = (query: SQL) =>
  Database.use((db) =>
    db
      .select({ nodes: sql<number>`numnode(${query})`.mapWith(Number) })
      .from(sql`(select 1) as one`),
  );

const searched = Effect.fnUntraced(function* (search: MessageSearch) {
  const words = search.words;
  const scopes = (search.filters.from?.length ?? 0) > 0 || (search.filters.in?.length ?? 0) > 0;

  if (words === undefined && !scopes) return [];
  const keyed = yield* resolveTaskKeys(search);

  if (words === undefined) {
    const newest = { ...search, sort: MESSAGE_SEARCH_SORT.NEWEST };
    const found = yield* foundBy(newest, SCOPE_MATCH, keyed, undefined, []);
    const placed = grouped(found.toSorted(rankedOrder(MESSAGE_SEARCH_SORT.NEWEST)));

    return withSnippets(
      placed,
      yield* saidOf(placed, undefined),
      yield* contextOf(search.userId, placed),
      yield* looksOf(search.userId, placed),
    );
  }

  const query = tsQueryOf(words);
  const [counted] = yield* queryNodes(query);

  if ((counted?.nodes ?? 0) === 0) return [];
  const worded = yield* foundBy(search, wordsMatch(query), keyed, query, []);
  const ranked = worded.toSorted(rankedOrder(search.sort));

  const liked =
    ranked.length < FEW_HITS && !words.excludes && words.whole.length >= LEAST_TRIGRAM_CHARS
      ? (yield* foundBy(
          search,
          likeMatch(words.whole),
          keyed,
          undefined,
          ranked.map((one) => one.found.id),
        )).toSorted(rankedOrder(search.sort))
      : [];

  const found = [...ranked, ...liked];

  const placed = grouped(
    search.sort === MESSAGE_SEARCH_SORT.NEWEST
      ? found.toSorted(rankedOrder(MESSAGE_SEARCH_SORT.NEWEST))
      : found,
  );

  return withSnippets(
    placed,
    yield* saidOf(placed, query),
    yield* contextOf(search.userId, placed),
    yield* looksOf(search.userId, placed),
  );
});

function withSnippets(
  placed: readonly Placed[],
  said: ReadonlyMap<string, Snippet>,
  context: ReadonlyMap<string, MessageSearchContext>,
  looks: PlaceLooks,
): readonly MessageSearchHit[] {
  return placed.map(({ found: { score: _score, ...found } }, rank) => {
    const snippet = said.get(found.id) ?? { snippet: "", marks: [] };
    const around = context.get(found.id);

    return {
      ...found,
      rank,
      snippet: snippet.snippet,
      marks: snippet.marks,
      ...(around === undefined ? undefined : { context: around }),
      ...placeLook(found, looks),
    };
  });
}

export function searchMessages(search: MessageSearch) {
  return Effect.flatMap(SqlClient.SqlClient, (client) =>
    inReadSnapshot(Effect.andThen(client.unsafe(STATEMENT_TIMEOUT), searched(search))),
  );
}
