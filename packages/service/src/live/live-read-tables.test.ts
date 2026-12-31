import { expect, it } from "@effect/vitest";
import type { LiveStatement } from "@repo/database/core/live-statement";
import * as schemas from "@repo/database/schemas";
import { getTestDB } from "@repo/database/testing";
import { hostedContract } from "@repo/features/contract";
import { LIVE_PARAM } from "@repo/features/live-read";
import { THREAD_KEY } from "@repo/features/messages-live";
import { is } from "drizzle-orm";
import { getTableConfig, PgTable } from "drizzle-orm/pg-core";
import { Effect, Option } from "effect";
import { SqlClient } from "effect/sql";
import type { LiveReadName, SyncMoved } from "../sync/live-query.js";
import { boundLiveReads } from "../testing/bound-live-reads.js";
import type { BoundLiveRead } from "./live-read-binding.js";

const ID = "00000000-0000-4000-8000-000000000001";

const TABLES: ReadonlySet<string> = new Set(
  Object.values(schemas).flatMap((value) =>
    is(value, PgTable) ? [getTableConfig(value).name] : [],
  ),
);

interface Unwatched {
  readonly tables: readonly string[];
  readonly reads?: readonly LiveReadName[];
  readonly because: string;
}

const UNWATCHED: readonly Unwatched[] = [
  {
    tables: ["message_part"],
    because: "a part is written in the transaction that moves its message's revision",
  },
  {
    tables: ["reaction"],
    because:
      "a trigger writes it in the transaction that writes the older reaction table, which the read watches",
  },
  {
    tables: ["message", "thread"],
    reads: ["agentTranscript"],
    because: "they only place a reaction, and are written before it",
  },
  {
    tables: ["origin"],
    because: "an origin is written once, before the origin_link that brings it into a read",
  },
  {
    tables: ["agent_session_sandbox"],
    because: "it only leads to the agent_sandbox row, which is written again as the machine boots",
  },
  {
    tables: ["oauth_client"],
    because: "it only names the app a message or an edit came through, registered before either",
  },
  {
    tables: ["slack_chat_message"],
    because: "it only adds a message's Slack link, which waits for the message's next change",
  },
  {
    tables: ["slack_installation"],
    because:
      "it only names the workspace in a message's Slack link, which waits for the message's next change",
  },
  {
    tables: ["messages", "origin_link"],
    reads: [
      "inboxItems",
      "inboxThread",
      "taskInbox",
      "managerChat",
      "managerChatThread",
      "managerChatPins",
      "managerThreads",
      "managerThreadRows",
      "managerChatPinRows",
      "messages",
    ],
    because: "they say where an inbox_message came from, which is settled as that row is written",
  },
  {
    tables: ["inbox_message"],
    reads: ["inbox", "tasks", "taskRows", "taskRelations", "taskPage", "taskSearch", "personPage"],
    because: "it only says who asked for a task or agent, or which thread a reminder is on",
  },
  {
    tables: ["task"],
    reads: ["agentFollowers"],
    because: "the read serves only an agent on no task, so its task's reach is never asked",
  },
  {
    tables: ["agent_repository"],
    because:
      "its first repository is written with the agent row, and another just before its pull request",
  },
  {
    tables: ["workspace_token_repository"],
    because:
      "a repository connected or disconnected changes who reads an agent with none of its own from the next read, not on an open screen",
  },
  {
    tables: ["workspace_repository", "github_repository"],
    because:
      "a repository connected or disconnected changes the one an agent or a task with none of its own shows from the next read, not on an open screen",
  },
  {
    tables: ["agent"],
    reads: ["taskComments"],
    because: "a Manager made private or public writes manager_everyone, which wakes its tasks",
  },
  {
    tables: ["agent"],
    reads: ["taskPages", "taskRecord"],
    because:
      "an agent decides a page's reach only where the page is on no task, and the name on an edit waits for the task's next change",
  },
];

const MOVED: SyncMoved = {
  keys: () => [ID],
  topics: () => [ID],
  named: () => [{ key: ID, topics: [ID] }],
};

function sampleParams(read: BoundLiveRead): readonly Readonly<Record<string, string>>[] {
  const named = (optional: string, kind: string) =>
    Object.fromEntries(
      Object.entries(read.declaration.params).map(([key, param]) => {
        if (read.name === "messages" && key === "kind") return [key, kind];

        return [key, param === LIVE_PARAM.USER || param === LIVE_PARAM.ID ? ID : optional];
      }),
    );

  return ["", "1"].flatMap((optional) =>
    Object.values(THREAD_KEY).map((kind) => named(optional, kind)),
  );
}

function statementsOf(read: BoundLiveRead): readonly LiveStatement[] {
  const { delta } = read;

  return sampleParams(read).flatMap((params) => {
    const parts = [
      read.statements(params),
      read.statements(params, "1"),
      delta?.statements(params, MOVED),
      delta?.page?.statements(params, { keys: [ID], first: true }),
    ].flatMap((built) =>
      built === undefined ? [] : Object.values<LiveStatement>(Option.getOrThrow(built)),
    );

    const beside = [
      delta?.lost?.(params, MOVED),
      ...Object.values(delta?.withheld?.(params, MOVED) ?? {}),
    ].flatMap((built) => (built === undefined ? [] : [Option.getOrThrow(built)]));

    return [...parts, ...beside];
  });
}

function tablesIn(statement: LiveStatement): readonly string[] {
  return [...statement.sql.matchAll(/\b(?:from|join)\s+(?:lateral\s+)?\(*"?(\w+)"?(?![\w".])/giu)]
    .flatMap(([, name]) => (name === undefined ? [] : [name]))
    .filter((name) => TABLES.has(name));
}

const READS = await boundLiveReads();

it("finds every live read the contract serves", () => {
  expect(READS.map((read) => read.name).sort()).toEqual(Object.keys(hostedContract.live).sort());
});

it.each(READS.map((read) => [read.name, read] as const))(
  "%s lists in its reads every table its statements read",
  (name, read) => {
    const watched = new Set(read.reads.map((table) => table.name));

    const exempt = new Set(
      UNWATCHED.flatMap(({ tables, reads }) =>
        reads === undefined || reads.includes(name) ? tables : [],
      ),
    );

    const missing = new Set(
      statementsOf(read)
        .flatMap(tablesIn)
        .filter((table) => !watched.has(table) && !exempt.has(table)),
    );

    expect([...missing].sort()).toEqual([]);
  },
);

const prepared = (statement: LiveStatement) =>
  Effect.gen(function* () {
    const sql = yield* SqlClient.SqlClient;
    yield* sql.unsafe(`prepare live_read as ${statement.sql}`);
    yield* sql.unsafe("deallocate live_read");
  });

it.layer(getTestDB())("on Postgres", (it) => {
  it.effect.each(READS.map((read) => [read.name, read] as const))(
    "%s builds only statements whose types Postgres resolves",
    ([, read]) =>
      Effect.flatMap(SqlClient.SqlClient, (sql) =>
        sql.withTransaction(Effect.forEach(statementsOf(read), prepared, { discard: true })),
      ),
  );
});
