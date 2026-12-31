import { Effect } from "effect";
import { SqlClient } from "effect/sql";
import type { SqlError } from "effect/sql/SqlError";

const BATCH_ROWS = 2000;

const BEFORE_EVERY_ID = "00000000-0000-0000-0000-000000000000";

interface MirroredSource {
  readonly table: string;
  readonly target: "message" | "thread";
  readonly differs: string;
}

const editsDiffer = (versions: string, words: string, owner: string) =>
  `(select array_agg((v.${words}, v.written_at, v.replaced_at)::text order by v.replaced_at, v.id) from ${versions} v where v.${owner} = s.id) is distinct from (select array_agg((e.edit ->> 'text', (e.edit ->> 'written_at')::timestamptz, (e.edit ->> 'replaced_at')::timestamptz)::text order by e.place) from jsonb_array_elements(t.edit_history) with ordinality e(edit, place))`;

const MIRRORED_SOURCES = {
  commentThreads: {
    table: "description_comment_thread",
    target: "thread",
    differs:
      "('description_comment', s.workspace_id, s.task_id, s.attachment_id, s.page_id, s.page_version, s.page_element, s.scope, s.quote, s.anchor_from, s.anchor_to, s.section, s.media_id, s.media_region, s.media_timestamp_ms, s.status, s.revision, s.created_at, s.updated_at) is distinct from (t.kind, t.organization_id, t.task_id, t.attachment_id, t.page_id, t.page_version, t.page_element, t.scope, t.quote, t.anchor_from, t.anchor_to, t.section, t.media_id, t.media_region, t.media_timestamp_ms, t.status, t.revision, t.created_at, t.updated_at)",
  },
  comments: {
    table: "description_comment",
    target: "message",
    differs: [
      "(s.thread_id, s.seq::bigint, s.client_key, case s.actor when 'member' then 'user' else 'assistant' end, s.kind, s.actor, s.user_id, s.agent_id, s.asked_actor, s.asked_agent_id, s.words, s.created_at, s.edited_at) is distinct from (t.thread_id, t.seq, t.client_key, t.role, t.entry_kind, t.author_kind, t.author_user_id, t.author_agent_id, t.asked_actor, t.asked_agent_id, t.text, t.created_at, t.edited_at)",
      editsDiffer("description_comment_version", "words", "comment_id"),
    ].join(" or "),
  },
  inbox: {
    table: "inbox_message",
    target: "message",
    differs: [
      "(case when s.chat_id is null then s.item_id when s.thread_root is null then s.agent_id else (select r.id from inbox_message r where r.agent_id = s.agent_id and r.chat_id = s.thread_root) end, s.seq, s.client_key, s.chat_id, s.item_id, case s.author when 'member' then 'user' else 'assistant' end, s.author, s.user_id, case when s.author = 'agent' then coalesce(s.agent_id, (select i.agent_id from inbox_item i where i.id = s.item_id)) end, s.slack_author, s.via_client_id, s.addressee_id, s.text, s.item_text, s.ask, s.answers, s.intent, s.suggestion, s.slack_unsent, s.broadcast, s.growing, s.turn_id, s.line_id, s.created_at, s.edited_at) is distinct from (t.thread_id, t.seq, t.client_key, t.chat_id, t.inbox_item_id, t.role, t.author_kind, t.author_user_id, t.author_agent_id, t.external_author, t.via_client_id, t.addressee_user_id, t.text, t.item_text, t.ask, t.answers, t.intent, t.suggestion, t.slack_unsent, t.broadcast, t.growing, t.turn_id, t.line_id, t.created_at, t.edited_at)",
      editsDiffer("inbox_message_version", "text", "message_id"),
      "exists (select 1 from thread c where c.parent_message_id = s.id and c.thread_summary is distinct from s.thread_summary)",
    ].join(" or "),
  },
  transcripts: {
    table: "messages",
    target: "message",
    differs:
      "(s.conversation_id, s.seq, s.client_id, s.role, s.sender, s.sender_user_id, (select a.id from agent a where a.id = s.sender_agent_id), (select a.id from automation a where a.id = s.sender_automation_id), s.sender_model, case when s.sender <> 'member' then s.sender_name end, s.via_client_id, s.metadata, s.revision, s.turn_id, (select w.id from turns w where w.id = s.awaits_turn_id), s.taken_after_step, s.created_at, s.placed_at, s.finished_at, s.withdrawn_at) is distinct from (t.thread_id, t.seq, t.client_key, t.role, t.author_kind, t.author_user_id, t.author_agent_id, t.author_automation_id, t.author_model, t.external_author ->> 'name', t.via_client_id, t.metadata, t.revision, t.turn_id, t.awaits_turn_id, t.taken_after_step, t.created_at, t.placed_at, t.finished_at, t.withdrawn_at)",
  },
} as const satisfies Record<string, MirroredSource>;

export interface MirrorDrift {
  readonly rows: number;
  readonly missing: number;
  readonly differing: number;
}

export interface ReactionDrift extends MirrorDrift {
  readonly unmessaged: number;
  readonly unsourced: number;
}

type MirrorRead<A> = Effect.Effect<A, SqlError, SqlClient.SqlClient>;

const driftedBatch = (source: MirroredSource, after: string) =>
  Effect.flatMap(
    SqlClient.SqlClient,
    (sql) => sql<MirrorDrift & { readonly last: string | null }>`
      with batch as (
        select * from ${sql(source.table)} where id > ${after}::uuid order by id limit ${BATCH_ROWS}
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

const REACTION_SOURCES = `
  select reaction_message_of_line(reactor_agent_id, line_id) as message_id, null::text as reactor_user_id,
    reactor_agent_id, kind, emoji, created_at
  from agent_message_reaction
  union all
  select reaction_message_of_chat(inbox_message_id, agent_id, message_id), reactor_user_id,
    case when reactor_user_id is null then agent_id end, kind, emoji, created_at
  from manager_chat_reaction
  union all
  select comment_id, user_id, null::uuid, kind, emoji, created_at from description_comment_reaction`;

const reactionDrift: MirrorRead<ReactionDrift> = Effect.flatMap(SqlClient.SqlClient, (sql) =>
  Effect.map(
    sql<ReactionDrift>`
      select count(s.kind)::int as rows,
        count(*) filter (where s.kind is not null and s.message_id is null)::int as unmessaged,
        count(*) filter (where s.message_id is not null and t.id is null)::int as missing,
        count(*) filter (where s.message_id is not null and t.id is not null and (s.emoji, s.created_at) is distinct from (t.emoji, t.created_at))::int as differing,
        count(*) filter (where s.kind is null)::int as unsourced
      from (${sql.literal(REACTION_SOURCES)}) s
      full join reaction t on t.message_id = s.message_id and t.kind = s.kind
        and coalesce(t.reactor_user_id, t.reactor_agent_id::text) = coalesce(s.reactor_user_id, s.reactor_agent_id::text)
    `,
    ([drift]) => drift ?? { rows: 0, missing: 0, differing: 0, unmessaged: 0, unsourced: 0 },
  ),
);

export const readMessageMirrorDrift = /* @__PURE__ */ Effect.all({
  commentThreads: driftOf(MIRRORED_SOURCES.commentThreads),
  comments: driftOf(MIRRORED_SOURCES.comments),
  inbox: driftOf(MIRRORED_SOURCES.inbox),
  transcripts: driftOf(MIRRORED_SOURCES.transcripts),
  unsourced: unsourcedMessages,
  reactions: reactionDrift,
});
