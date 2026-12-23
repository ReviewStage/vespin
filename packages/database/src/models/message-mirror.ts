import { Duration, Effect } from "effect";
import { SqlClient } from "effect/sql";
import type { SqlError } from "effect/sql/SqlError";

const BATCH_ROWS = 1000;

const BATCH_PAUSE = Duration.millis(150);

const BEFORE_EVERY_ID = "00000000-0000-0000-0000-000000000000";

interface MirroredSource {
  readonly table: string;
  readonly target: "message" | "thread";
  readonly mirror: string;
  readonly rows: string;
  readonly differs: string;
}

const COMMENT_THREADS: MirroredSource = {
  table: "description_comment_thread",
  target: "thread",
  mirror: "thread_from_description_comment",
  rows: "true",
  differs:
    "(s.workspace_id, s.task_id, s.attachment_id, s.page_id, s.quote, s.status, s.revision, s.updated_at) is distinct from (t.organization_id, t.task_id, t.attachment_id, t.page_id, t.quote, t.status, t.revision, t.updated_at)",
};

const COMMENTS: MirroredSource = {
  table: "description_comment",
  target: "message",
  mirror: "message_from_description_comment",
  rows: "true",
  differs:
    "(s.thread_id, s.seq::bigint, s.client_key, s.kind, s.user_id, s.agent_id, s.words, s.edited_at) is distinct from (t.thread_id, t.seq, t.client_key, t.entry_kind, t.author_user_id, t.author_agent_id, t.text, t.edited_at)",
};

const INBOX_DIFFERS =
  "(s.seq, s.client_key, s.chat_id, s.item_id, s.user_id, s.text, s.item_text, s.ask, s.answers, s.attachments, s.turn_id, s.growing, s.edited_at) is distinct from (t.seq, t.client_key, t.chat_id, t.inbox_item_id, t.author_user_id, t.text, t.item_text, t.ask, t.answers, t.attachments, t.turn_id, t.growing, t.edited_at)";

const INBOX_ROOTS: MirroredSource = {
  table: "inbox_message",
  target: "message",
  mirror: "message_from_inbox",
  rows: "s.thread_root is null",
  differs: INBOX_DIFFERS,
};

const INBOX_REPLIES: MirroredSource = { ...INBOX_ROOTS, rows: "s.thread_root is not null" };

const TRANSCRIPTS: MirroredSource = {
  table: "messages",
  target: "message",
  mirror: "message_from_transcript",
  rows: "true",
  differs:
    "(s.conversation_id, s.seq, s.client_id, s.role, s.sender, s.turn_id, s.awaits_turn_id, s.finished_at, s.withdrawn_at) is distinct from (t.thread_id, t.seq, t.client_key, t.role, t.author_kind, t.turn_id, t.awaits_turn_id, t.finished_at, t.withdrawn_at) or (s.finished_at is not null and (s.revision, s.metadata, s.parts) is distinct from (t.revision, t.metadata, t.parts))",
};

const MIRRORED_SOURCES = {
  commentThreads: COMMENT_THREADS,
  comments: COMMENTS,
  inboxRoots: INBOX_ROOTS,
  inboxReplies: INBOX_REPLIES,
  transcripts: TRANSCRIPTS,
} as const;

export interface MirrorDrift {
  readonly rows: number;
  readonly missing: number;
  readonly differing: number;
}

type MirrorRead<A> = Effect.Effect<A, SqlError, SqlClient.SqlClient>;

const mirroredBatch = (source: MirroredSource, after: string): MirrorRead<string | undefined> =>
  Effect.flatMap(SqlClient.SqlClient, (sql) =>
    sql.withTransaction(
      Effect.gen(function* () {
        const unmirrored = yield* sql<{ readonly id: string }>`
          select s.id from ${sql(source.table)} s
          where s.id > ${after}::uuid and ${sql.literal(source.rows)}
            and not exists (select 1 from ${sql(source.target)} t where t.id = s.id)
          order by s.id limit ${BATCH_ROWS} for share of s skip locked
        `;

        if (unmirrored.length === 0) return undefined;
        const ids = unmirrored.map((row) => row.id);
        yield* sql`select ${sql.literal(source.mirror)}(array(select jsonb_array_elements_text(${JSON.stringify(ids)}::jsonb)::uuid))`;

        return ids.at(-1);
      }),
    ),
  );

const mirrorSource = (source: MirroredSource): MirrorRead<void> =>
  Effect.gen(function* () {
    let after = yield* mirroredBatch(source, BEFORE_EVERY_ID);

    while (after !== undefined) {
      yield* Effect.sleep(BATCH_PAUSE);
      after = yield* mirroredBatch(source, after);
    }
  });

const driftedBatch = (source: MirroredSource, after: string) =>
  Effect.flatMap(
    SqlClient.SqlClient,
    (sql) => sql<MirrorDrift & { readonly last: string | null }>`
      with batch as (
        select s.* from ${sql(source.table)} s
        where s.id > ${after}::uuid and ${sql.literal(source.rows)}
        order by s.id limit ${BATCH_ROWS}
      )
      select count(*)::int as rows,
        count(*) filter (where t.id is null)::int as missing,
        count(*) filter (where t.id is not null and (${sql.literal(source.differs)}))::int as differing,
        max(s.id::text) as last
      from batch s left join ${sql(source.target)} t on t.id = s.id
    `,
  );

const driftOf = (source: MirroredSource): MirrorRead<MirrorDrift> =>
  Effect.gen(function* () {
    let drift: MirrorDrift = { rows: 0, missing: 0, differing: 0 };
    let after: string | null = BEFORE_EVERY_ID;

    while (after !== null) {
      const [batch]: readonly (MirrorDrift & { readonly last: string | null })[] =
        yield* driftedBatch(source, after);

      if (batch === undefined) break;
      drift = {
        rows: drift.rows + batch.rows,
        missing: drift.missing + batch.missing,
        differing: drift.differing + batch.differing,
      };
      after = batch.last;
    }

    return drift;
  });

const unsourcedMessages: MirrorRead<number> = Effect.flatMap(SqlClient.SqlClient, (sql) =>
  Effect.map(
    sql<{ readonly unsourced: number }>`
      select count(*)::int as unsourced from message t
      where not exists (select 1 from messages s where s.id = t.id)
        and not exists (select 1 from inbox_message s where s.id = t.id)
        and not exists (select 1 from description_comment s where s.id = t.id)
    `,
    (rows) => rows[0]?.unsourced ?? 0,
  ),
);

export const backfillMessageMirror: MirrorRead<void> = Effect.forEach(
  Object.values(MIRRORED_SOURCES),
  mirrorSource,
  { discard: true },
);

export const readMessageMirrorDrift = /* @__PURE__ */ Effect.all({
  commentThreads: driftOf(MIRRORED_SOURCES.commentThreads),
  comments: driftOf(MIRRORED_SOURCES.comments),
  inboxRoots: driftOf(MIRRORED_SOURCES.inboxRoots),
  inboxReplies: driftOf(MIRRORED_SOURCES.inboxReplies),
  transcripts: driftOf(MIRRORED_SOURCES.transcripts),
  unsourced: unsourcedMessages,
});
