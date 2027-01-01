import { randomUUID } from "node:crypto";
import { ALLOWED_COMMAND_BOUNDS } from "@repo/features/allowed-command-wire";
import type { CommandPrefix } from "@repo/wire";
import { eq, inArray, sql } from "drizzle-orm";
import { Effect, Option, Schema } from "effect";
import { SqlSchema } from "effect/sql";
import {
  Database,
  type DatabaseServices,
  inTransaction,
  type StoreFailure,
} from "../core/query.js";
import { findRowOption } from "../core/rows.js";
import type { MemberDatabase } from "../core/scoped-db.js";
import {
  jsonMerged,
  type StoredAllowedCommand,
  StoredAllowedCommandsSchema,
  UserPreferencesSchema,
} from "../preferences-json.js";
import { agentTable } from "../schemas/agent.js";
import { user } from "../schemas/auth.js";

type AllowedCommandEffect<A> = Effect.Effect<A, StoreFailure, DatabaseServices>;

export const ALLOWED_COMMAND_ADDED = {
  ADDED: "added",
  KEPT: "kept",
  FULL: "full",
} as const;

export type AllowedCommandAdded =
  (typeof ALLOWED_COMMAND_ADDED)[keyof typeof ALLOWED_COMMAND_ADDED];

export type AllowedCommandRow = StoredAllowedCommand;

const findPreferences = findRowOption({
  Request: Schema.String,
  decode: { preferences: UserPreferencesSchema },
  execute: (userId) =>
    Database.use((db) =>
      db.select({ preferences: user.preferences }).from(user).where(eq(user.id, userId)),
    ),
});

const findStandingAgents = SqlSchema.findAll({
  Request: Schema.Array(Schema.String),
  Result: Schema.Struct({ id: Schema.String }),
  execute: (ids) =>
    Database.use((db) =>
      db
        .select({ id: agentTable.id })
        .from(agentTable)
        .where(inArray(agentTable.id, [...ids])),
    ),
});

const lockCommands = SqlSchema.findOneOption({
  Request: Schema.String,
  Result: Schema.Struct({ commands: Schema.NullOr(StoredAllowedCommandsSchema) }),
  execute: (userId) =>
    Database.use((db) =>
      db
        .select({ commands: sql`${user.preferences} -> 'allowedCommands'` })
        .from(user)
        .where(eq(user.id, userId))
        .for("no key update"),
    ),
});

const writeCommands = SqlSchema.void({
  Request: Schema.Struct({ userId: Schema.String, allowedCommands: StoredAllowedCommandsSchema }),
  execute: ({ userId, allowedCommands }) =>
    Database.use((db) =>
      db
        .update(user)
        .set({ preferences: jsonMerged(user.preferences, [], { allowedCommands }) })
        .where(eq(user.id, userId)),
    ),
});

const lockedCommands = (userId: string) =>
  Effect.map(
    lockCommands(userId),
    Option.match({ onNone: () => [], onSome: ({ commands }) => commands ?? [] }),
  );

function samePrefix(one: readonly string[], other: readonly string[]): boolean {
  return one.length === other.length && one.every((token, index) => token === other[index]);
}

export const listAllowedCommands = Effect.fnUntraced(function* (
  db: MemberDatabase,
): Effect.fn.Return<readonly AllowedCommandRow[], StoreFailure, DatabaseServices> {
  const found = yield* findPreferences(db.userId);

  const commands = Option.match(found, {
    onNone: () => [],
    onSome: ({ preferences }) => preferences.allowedCommands ?? [],
  });

  const named = new Set(commands.flatMap(({ agentId }) => agentId ?? []));

  if (named.size === 0) return commands;
  const standing = new Set((yield* findStandingAgents([...named])).map(({ id }) => id));

  return commands.map((command) =>
    command.agentId === null || standing.has(command.agentId)
      ? command
      : { ...command, agentId: null },
  );
});

export function addAllowedCommand(
  { userId }: MemberDatabase,
  add: {
    readonly prefix: CommandPrefix;
    readonly agentId: string | null;
    readonly at: Date;
  },
): AllowedCommandEffect<AllowedCommandAdded> {
  return inTransaction(
    Effect.gen(function* () {
      const kept = yield* lockedCommands(userId);

      if (kept.some(({ prefix }) => samePrefix(prefix, add.prefix))) {
        return ALLOWED_COMMAND_ADDED.KEPT;
      }

      if (kept.length >= ALLOWED_COMMAND_BOUNDS.MAX_COMMANDS) return ALLOWED_COMMAND_ADDED.FULL;

      const { prefix, agentId, at } = add;
      const added = { id: randomUUID(), prefix, agentId, createdAt: at };
      yield* writeCommands({ userId, allowedCommands: [...kept, added] });

      return ALLOWED_COMMAND_ADDED.ADDED;
    }),
  );
}

export function editAllowedCommand(
  { userId }: MemberDatabase,
  {
    id,
    prefix,
    at,
  }: {
    readonly id: string;
    readonly prefix: CommandPrefix;
    readonly at: Date;
  },
): AllowedCommandEffect<void> {
  return inTransaction(
    Effect.gen(function* () {
      const kept = yield* lockedCommands(userId);
      const others = kept.filter((each) => each.id !== id);

      if (others.length === kept.length) return;
      const keptElsewhere = others.some((each) => samePrefix(each.prefix, prefix));

      yield* writeCommands({
        userId,
        allowedCommands: keptElsewhere
          ? others
          : [...others, { id, prefix, agentId: null, createdAt: at }],
      });
    }),
  );
}

export function removeAllowedCommand(
  { userId }: MemberDatabase,
  id: string,
): AllowedCommandEffect<void> {
  return inTransaction(
    Effect.gen(function* () {
      const kept = yield* lockedCommands(userId);
      const others = kept.filter((each) => each.id !== id);

      if (others.length === kept.length) return;
      yield* writeCommands({ userId, allowedCommands: others });
    }),
  );
}
