import { Duration, Effect } from "effect";
import { SqlClient } from "effect/sql";
import type { SqlError } from "effect/sql/SqlError";

const BATCH_ROWS = 250;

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
    "(s.workspace_id, s.task_id, s.attachment_id, s.page_id, s.page_version, s.page_element, s.scope, s.quote, s.anchor_from, s.anchor_to, s.section, s.media_id, s.media_region, s.media_timestamp_ms, s.status, s.revision, s.created_at, s.updated_at) is distinct from (t.organization_id, t.task_id, t.attachment_id, t.page_id, t.page_version, t.page_element, t.scope, t.quote, t.anchor_from, t.anchor_to, t.section, t.media_id, t.media_region, t.media_timestamp_ms, t.status, t.revision, t.created_at, t.updated_at)",
};

const COMMENTS: MirroredSource = {
  table: "description_comment",
  target: "message",
  mirror: "message_from_description_comment",
  rows: "true",
  differs: [
    "(s.thread_id, (s.seq::bigint), s.client_key, (case s.actor when 'member' then 'user' else 'assistant' end), s.kind, s.actor, s.user_id, s.agent_id, s.asked_actor, s.asked_agent_id, s.words, s.created_at, s.edited_at) is distinct from (t.thread_id, t.seq, t.client_key, t.role, t.entry_kind, t.author_kind, t.author_user_id, t.author_agent_id, t.asked_actor, t.asked_agent_id, t.text, t.created_at, t.edited_at)",
    "(select array_agg(v.words order by v.replaced_at, v.id) from description_comment_version v where v.comment_id = s.id) is distinct from (select array_agg(e.edit ->> 'text' order by e.place) from jsonb_array_elements(t.edit_history) with ordinality e(edit, place))",
  ].join(" or "),
};

const INBOX_DIFFERS = [
  "((case when s.chat_id is null then s.item_id when s.thread_root is null then s.agent_id else (select r.id from inbox_message r where r.agent_id = s.agent_id and r.chat_id = s.thread_root) end), s.seq, s.client_key, s.chat_id, s.item_id, (case s.author when 'member' then 'user' else 'assistant' end), s.author, s.user_id, (case when s.author = 'agent' then coalesce(s.agent_id, (select i.agent_id from inbox_item i where i.id = s.item_id)) end), s.slack_author, s.via_client_id, s.addressee_id, s.text, s.item_text, s.ask, s.answers, s.attachments, s.intent, s.suggestion, s.broadcast, s.growing, s.turn_id, s.line_id, s.created_at, s.edited_at) is distinct from (t.thread_id, t.seq, t.client_key, t.chat_id, t.inbox_item_id, t.role, t.author_kind, t.author_user_id, t.author_agent_id, t.external_author, t.via_client_id, t.addressee_user_id, t.text, t.item_text, t.ask, t.answers, t.attachments, t.intent, t.suggestion, t.broadcast, t.growing, t.turn_id, t.line_id, t.created_at, t.edited_at)",
  "(select array_agg(v.text order by v.replaced_at, v.id) from inbox_message_version v where v.message_id = s.id) is distinct from (select array_agg(e.edit ->> 'text' order by e.place) from jsonb_array_elements(t.edit_history) with ordinality e(edit, place))",
  "exists (select 1 from thread c where c.parent_message_id = s.id and c.thread_summary is distinct from s.thread_summary)",
].join(" or ");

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
  differs: [
    "(s.conversation_id, s.seq, s.client_id, s.role, s.sender, s.sender_user_id, s.sender_agent_id, s.sender_automation_id, s.sender_model, (case when s.sender <> 'member' and num_nonnulls(s.sender_agent_id, s.sender_automation_id) = 0 then s.sender_name end), s.via_client_id, s.turn_id, s.awaits_turn_id, s.taken_after_step, s.created_at, s.placed_at, s.finished_at, s.withdrawn_at) is distinct from (t.thread_id, t.seq, t.client_key, t.role, t.author_kind, t.author_user_id, t.author_agent_id, t.author_automation_id, t.author_model, t.external_author ->> 'name', t.via_client_id, t.turn_id, t.awaits_turn_id, t.taken_after_step, t.created_at, t.placed_at, t.finished_at, t.withdrawn_at)",
    "case when s.finished_at is null then num_nonnulls(t.revision, t.metadata, t.parts) > 0 else (s.revision, s.metadata, s.parts) is distinct from (t.revision, t.metadata, t.parts) end",
  ].join(" or "),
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
