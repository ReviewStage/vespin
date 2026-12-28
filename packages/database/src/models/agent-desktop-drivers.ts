import { and, eq, gt, isNotNull, sql } from "drizzle-orm";
import { Effect, Option, Schema } from "effect";
import { SqlSchema } from "effect/sql";
import { MemberDatabaseSchema } from "../core/member-database.js";
import { Database, type DatabaseServices, type StoreFailure } from "../core/query.js";
import { findRowOption, type RowOf } from "../core/rows.js";
import type { MemberDatabase } from "../core/scoped-db.js";
import { agentTable } from "../schemas/agent.js";
import { agentDesktopDriver } from "../schemas/agent-desktop-driver.js";
import { InstantColumnSchema } from "./columns.js";

type DesktopEffect<A> = Effect.Effect<A, StoreFailure, DatabaseServices>;

const DriverSchema = Schema.Struct({
  userId: Schema.String,
  heldUntil: InstantColumnSchema,
});

export type DesktopDriver = typeof DriverSchema.Type;

type VisibleDesktopRow = RowOf<typeof findVisibleDesktop>;

export interface VisibleDesktop {
  readonly agent: Omit<VisibleDesktopRow, "driverUserId" | "heldUntil">;
  readonly driver: DesktopDriver | null;
}

const HoldSchema = Schema.Struct({
  conversationId: Schema.String,
  userId: Schema.String,
  heldUntil: Schema.Date,
  now: Schema.Date,
});

const HeldSchema = Schema.Struct({ conversationId: Schema.String });

const findVisibleDesktop = findRowOption({
  Request: Schema.Struct({ db: MemberDatabaseSchema, agentId: Schema.String }),
  decode: { userId: Schema.String },
  execute: ({ db, agentId }) =>
    db
      .selectAgents(
        {
          id: agentTable.id,
          userId: agentTable.userId,
          conversationId: agentTable.conversationId,
          taskId: agentTable.taskId,
          githubAccess: agentTable.githubAccess,
          createdAt: agentTable.createdAt,
          driverUserId: agentDesktopDriver.driverUserId,
          heldUntil: agentDesktopDriver.heldUntil,
        },
        and(eq(agentTable.id, agentId), isNotNull(agentTable.userId)),
      )
      .leftJoin(
        agentDesktopDriver,
        eq(agentDesktopDriver.conversationId, agentTable.conversationId),
      ),
});

const findDriver = SqlSchema.findOneOption({
  Request: Schema.Struct({ conversationId: Schema.String, now: Schema.Date }),
  Result: DriverSchema,
  execute: ({ conversationId, now }) =>
    Database.use((db) =>
      db
        .select({
          userId: agentDesktopDriver.driverUserId,
          heldUntil: agentDesktopDriver.heldUntil,
        })
        .from(agentDesktopDriver)
        .where(
          and(
            eq(agentDesktopDriver.conversationId, conversationId),
            gt(agentDesktopDriver.heldUntil, now),
          ),
        ),
    ),
});

const takeDesktop = SqlSchema.findAll({
  Request: HoldSchema,
  Result: HeldSchema,
  execute: ({ conversationId, userId, heldUntil, now }) =>
    Database.use((db) =>
      db
        .insert(agentDesktopDriver)
        .values({ conversationId, driverUserId: userId, heldUntil })
        .onConflictDoUpdate({
          target: agentDesktopDriver.conversationId,
          set: {
            driverUserId: userId,
            heldUntil: sql`case when ${agentDesktopDriver.driverUserId} = ${userId} and ${agentDesktopDriver.heldUntil} > ${now} then greatest(${agentDesktopDriver.heldUntil}, ${heldUntil}) else ${heldUntil}::timestamptz end`,
          },
          setWhere: sql`(${agentDesktopDriver.heldUntil} <= ${now} or ${agentDesktopDriver.driverUserId} = ${userId})`,
        })
        .returning({ conversationId: agentDesktopDriver.conversationId }),
    ),
});

const renewDesktop = SqlSchema.findAll({
  Request: HoldSchema,
  Result: HeldSchema,
  execute: ({ conversationId, userId, heldUntil, now }) =>
    Database.use((db) =>
      db
        .update(agentDesktopDriver)
        .set({ heldUntil: sql`greatest(${agentDesktopDriver.heldUntil}, ${heldUntil})` })
        .where(
          and(
            eq(agentDesktopDriver.conversationId, conversationId),
            eq(agentDesktopDriver.driverUserId, userId),
            gt(agentDesktopDriver.heldUntil, now),
          ),
        )
        .returning({ conversationId: agentDesktopDriver.conversationId }),
    ),
});

const releaseDesktop = SqlSchema.findAll({
  Request: Schema.Struct({ conversationId: Schema.String, userId: Schema.String }),
  Result: HeldSchema,
  execute: ({ conversationId, userId }) =>
    Database.use((db) =>
      db
        .delete(agentDesktopDriver)
        .where(
          and(
            eq(agentDesktopDriver.conversationId, conversationId),
            eq(agentDesktopDriver.driverUserId, userId),
          ),
        )
        .returning({ conversationId: agentDesktopDriver.conversationId }),
    ),
});

function visibleOf(row: VisibleDesktopRow): VisibleDesktop {
  const { driverUserId, heldUntil, ...agent } = row;

  return {
    agent,
    driver:
      driverUserId === null || heldUntil === null ? null : { userId: driverUserId, heldUntil },
  };
}

export function readVisibleDesktop(
  db: MemberDatabase,
  agentId: string,
): DesktopEffect<Option.Option<VisibleDesktop>> {
  return Effect.map(findVisibleDesktop({ db, agentId }), Option.map(visibleOf));
}

export function desktopDriverOf(
  conversationId: string,
  now: Date,
): DesktopEffect<Option.Option<DesktopDriver>> {
  return findDriver({ conversationId, now });
}

export function takeOverDesktop(
  conversationId: string,
  userId: string,
  heldUntil: Date,
  now: Date,
): DesktopEffect<boolean> {
  return Effect.map(
    takeDesktop({ conversationId, userId, heldUntil, now }),
    (rows) => rows.length > 0,
  );
}

export function renewDesktopTakeover(
  conversationId: string,
  userId: string,
  heldUntil: Date,
  now: Date,
): DesktopEffect<boolean> {
  return Effect.map(
    renewDesktop({ conversationId, userId, heldUntil, now }),
    (rows) => rows.length > 0,
  );
}

export function handBackDesktop(conversationId: string, userId: string): DesktopEffect<boolean> {
  return Effect.map(releaseDesktop({ conversationId, userId }), (rows) => rows.length > 0);
}
