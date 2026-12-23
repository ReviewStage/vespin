import { Effect } from "effect";
import { SqlClient } from "effect/sql";
import type { SqlError } from "effect/sql/SqlError";

type MirrorRead<A> = Effect.Effect<A, SqlError, SqlClient.SqlClient>;

const AGENT_REACTIONS = `
  select message_id_of_agent_line(r.reactor_agent_id, r.line_id) as message_id, 'agent' as actor_kind,
    null::text as actor_user_id, r.reactor_agent_id as actor_agent_id, r.kind, r.emoji, r.created_at
  from agent_message_reaction r`;

const CHAT_REACTIONS = `
  select message_id_of_chat_mark(r.agent_id, r.message_id, r.inbox_message_id) as message_id,
    case when r.reactor_user_id is null then 'agent' else 'member' end as actor_kind,
    r.reactor_user_id as actor_user_id, case when r.reactor_user_id is null then r.agent_id end as actor_agent_id,
    r.kind, r.emoji, r.created_at
  from manager_chat_reaction r`;

const PINS = `
  select message_id_of_chat_mark(r.agent_id, r.message_id, r.inbox_message_id) as message_id, r.pinned_at,
    r.pinned_by_user_id, case when r.pinned_by_kind = 'agent' then r.agent_id end as pinned_by_agent_id
  from manager_chat_pin r`;

const PIN_COLUMNS = "pinned_at, pinned_by_user_id, pinned_by_agent_id";

export interface ReactionDrift {
  readonly rows: number;
  readonly unresolved: number;
  readonly missing: number;
  readonly unsourced: number;
}

const copyReactions = (source: string): MirrorRead<void> =>
  Effect.flatMap(
    SqlClient.SqlClient,
    (sql) => sql`
      with held as (${sql.literal(source)} for share of r)
      insert into reaction (message_id, actor_kind, actor_user_id, actor_agent_id, kind, emoji, created_at)
      select held.* from held join message m on m.id = held.message_id
      on conflict do nothing
    `,
  ).pipe(Effect.asVoid);

const copyPins: MirrorRead<void> = Effect.flatMap(
  SqlClient.SqlClient,
  (sql) => sql`
    with held as (${sql.literal(PINS)} for share of r)
    update message m set pinned_at = held.pinned_at, pinned_by_user_id = held.pinned_by_user_id,
      pinned_by_agent_id = held.pinned_by_agent_id
    from held where m.id = held.message_id and m.pinned_at is null
  `,
).pipe(Effect.asVoid);

export const backfillReactionMirror: MirrorRead<void> = Effect.andThen(
  Effect.forEach([AGENT_REACTIONS, CHAT_REACTIONS], copyReactions, { discard: true }),
  copyPins,
);

const driftOf = (source: string, target: string, columns: string): MirrorRead<ReactionDrift> =>
  Effect.flatMap(SqlClient.SqlClient, (sql) =>
    Effect.map(
      sql<ReactionDrift>`
        with source as materialized (${sql.literal(source)}),
          target as materialized (${sql.literal(target)}),
          resolved as (select s.* from source s join message m on m.id = s.message_id)
        select (select count(*)::int from source) as rows,
          (select count(*)::int from source s where not exists (select 1 from message m where m.id = s.message_id)) as unresolved,
          (select count(*)::int from (select message_id, ${sql.literal(columns)} from resolved except select message_id, ${sql.literal(columns)} from target) a) as missing,
          (select count(*)::int from (select message_id, ${sql.literal(columns)} from target except select message_id, ${sql.literal(columns)} from resolved) b) as unsourced
      `,
      ([drift]) => drift ?? { rows: 0, unresolved: 0, missing: 0, unsourced: 0 },
    ),
  );

export const readReactionMirrorDrift = /* @__PURE__ */ Effect.all({
  reactions: driftOf(
    `${AGENT_REACTIONS} union all ${CHAT_REACTIONS}`,
    "select * from reaction",
    "actor_kind, actor_user_id, actor_agent_id, kind, emoji, created_at",
  ),
  pins: driftOf(
    PINS,
    `select id as message_id, ${PIN_COLUMNS} from message where pinned_at is not null`,
    PIN_COLUMNS,
  ),
});
