import { and, eq, isNotNull } from "drizzle-orm";
import { Effect, Option, Schema } from "effect";
import { MemberDatabaseSchema } from "../core/member-database.js";
import type { DatabaseServices, StoreFailure } from "../core/query.js";
import { Redis } from "../core/redis.js";
import { findRowOption, type RowOf } from "../core/rows.js";
import type { MemberDatabase } from "../core/scoped-db.js";
import { agentTable } from "../schemas/agent.js";

type DesktopEffect<A> = Effect.Effect<A, StoreFailure, DatabaseServices>;

const DriverSchema = Schema.Struct({
  userId: Schema.String,
  heldUntil: Schema.DateFromMillis,
});

export type DesktopDriver = typeof DriverSchema.Type;

export interface VisibleDesktop {
  readonly agent: RowOf<typeof findVisibleDesktop>;
  readonly driver: DesktopDriver | null;
}

const findVisibleDesktop = findRowOption({
  Request: Schema.Struct({ db: MemberDatabaseSchema, agentId: Schema.String }),
  decode: { userId: Schema.String },
  execute: ({ db, agentId }) =>
    db.selectAgents(
      {
        id: agentTable.id,
        userId: agentTable.userId,
        conversationId: agentTable.conversationId,
        taskId: agentTable.taskId,
        githubAccess: agentTable.githubAccess,
        createdAt: agentTable.createdAt,
      },
      and(eq(agentTable.id, agentId), isNotNull(agentTable.userId)),
    ),
});

const keyOf = (conversationId: string) => `desktop-driver:${conversationId}`;

const holdScript = (refused: string) => `
local held = redis.call("HMGET", KEYS[1], "userId", "heldUntil")
local standing = held[1] and tonumber(held[2]) > tonumber(ARGV[3])
local own = held[1] == ARGV[1]
if ${refused} then return 0 end
if standing and tonumber(held[2]) >= tonumber(ARGV[2]) then return 1 end
redis.call("HSET", KEYS[1], "userId", ARGV[1], "heldUntil", ARGV[2])
redis.call("PEXPIRE", KEYS[1], tonumber(ARGV[2]) - tonumber(ARGV[3]))
return 1
`;

const TAKE_SCRIPT = holdScript("standing and not own");

const RENEW_SCRIPT = holdScript("not (standing and own)");

const RELEASE_SCRIPT = `
if redis.call("HGET", KEYS[1], "userId") ~= ARGV[1] then return 0 end
return redis.call("DEL", KEYS[1])
`;

const holdArguments = (userId: string, heldUntil: Date, now: Date) => [
  userId,
  String(heldUntil.getTime()),
  String(now.getTime()),
];

const ran = (script: string, conversationId: string, args: string[]): DesktopEffect<boolean> =>
  Effect.flatMap(Redis, ({ use }) =>
    Effect.map(
      use((client) => client.createScript<number>(script).exec([keyOf(conversationId)], args)),
      (answer) => answer === 1,
    ),
  );

const readDriver = (conversationId: string): DesktopEffect<DesktopDriver | null> =>
  Effect.flatMap(Redis, ({ use }) =>
    Effect.flatMap(
      use((client) => client.hgetall(keyOf(conversationId))),
      Schema.decodeUnknownEffect(Schema.NullOr(DriverSchema)),
    ),
  );

export function readVisibleDesktop(
  db: MemberDatabase,
  agentId: string,
): DesktopEffect<Option.Option<VisibleDesktop>> {
  return Effect.gen(function* () {
    const agent = yield* findVisibleDesktop({ db, agentId });

    if (Option.isNone(agent)) return Option.none();
    const driver = yield* readDriver(agent.value.conversationId);

    return Option.some({ agent: agent.value, driver });
  });
}

export function desktopDriverOf(
  conversationId: string,
  now: Date,
): DesktopEffect<Option.Option<DesktopDriver>> {
  return Effect.map(readDriver(conversationId), (driver) =>
    Option.filter(Option.fromNullOr(driver), ({ heldUntil }) => heldUntil > now),
  );
}

export function takeOverDesktop(
  conversationId: string,
  userId: string,
  heldUntil: Date,
  now: Date,
): DesktopEffect<boolean> {
  return ran(TAKE_SCRIPT, conversationId, holdArguments(userId, heldUntil, now));
}

export function renewDesktopTakeover(
  conversationId: string,
  userId: string,
  heldUntil: Date,
  now: Date,
): DesktopEffect<boolean> {
  return ran(RENEW_SCRIPT, conversationId, holdArguments(userId, heldUntil, now));
}

export function handBackDesktop(conversationId: string, userId: string): DesktopEffect<boolean> {
  return ran(RELEASE_SCRIPT, conversationId, [userId]);
}
