import { and, eq, isNotNull, sql } from "drizzle-orm";
import { Effect, Option, Schema } from "effect";
import { SqlSchema } from "effect/sql";
import { Database, type DatabaseServices, type StoreFailure } from "../core/query.js";
import { sandboxTerminalLease } from "../schemas/sandbox-terminal-lease.js";

type LeaseEffect<A> = Effect.Effect<A, StoreFailure, DatabaseServices>;

const claimCredential = SqlSchema.findAll({
  Request: Schema.Struct({
    conversationId: Schema.String,
    sandboxSessionId: Schema.String,
    now: Schema.Date,
    renewedBefore: Schema.Date,
  }),
  Result: Schema.Struct({ conversationId: Schema.String }),
  execute: ({ conversationId, sandboxSessionId, now, renewedBefore }) =>
    Database.use((db) =>
      db
        .insert(sandboxTerminalLease)
        .values({ conversationId, credentialAt: now, credentialSession: sandboxSessionId })
        .onConflictDoUpdate({
          target: sandboxTerminalLease.conversationId,
          set: { credentialAt: now, credentialSession: sandboxSessionId },
          setWhere: sql`(${sandboxTerminalLease.credentialAt} is null or ${sandboxTerminalLease.credentialAt} < ${renewedBefore} or ${sandboxTerminalLease.credentialSession} is distinct from ${sandboxSessionId})`,
        })
        .returning({ conversationId: sandboxTerminalLease.conversationId }),
    ),
});

const findCredentialAt = SqlSchema.findOneOption({
  Request: Schema.Struct({ conversationId: Schema.String, sandboxSessionId: Schema.String }),
  Result: Schema.Struct({ credentialAt: Schema.Date }),
  execute: ({ conversationId, sandboxSessionId }) =>
    Database.use((db) =>
      db
        .select({ credentialAt: sandboxTerminalLease.credentialAt })
        .from(sandboxTerminalLease)
        .where(
          and(
            eq(sandboxTerminalLease.conversationId, conversationId),
            eq(sandboxTerminalLease.credentialSession, sandboxSessionId),
            isNotNull(sandboxTerminalLease.credentialAt),
          ),
        ),
    ),
});

const unclaimCredential = SqlSchema.void({
  Request: Schema.Struct({
    conversationId: Schema.String,
    sandboxSessionId: Schema.String,
    claimedAt: Schema.Date,
  }),
  execute: ({ conversationId, sandboxSessionId, claimedAt }) =>
    Database.use((db) =>
      db
        .update(sandboxTerminalLease)
        .set({ credentialAt: null })
        .where(
          and(
            eq(sandboxTerminalLease.conversationId, conversationId),
            eq(sandboxTerminalLease.credentialAt, claimedAt),
            eq(sandboxTerminalLease.credentialSession, sandboxSessionId),
          ),
        ),
    ),
});

export function claimCredentialRenewal(
  conversationId: string,
  sandboxSessionId: string,
  now: Date,
  renewedBefore: Date,
): LeaseEffect<boolean> {
  return Effect.map(
    claimCredential({ conversationId, sandboxSessionId, now, renewedBefore }),
    (rows) => rows.length > 0,
  );
}

export function credentialRenewedAt(
  conversationId: string,
  sandboxSessionId: string,
): LeaseEffect<Option.Option<Date>> {
  return Effect.map(
    findCredentialAt({ conversationId, sandboxSessionId }),
    Option.map(({ credentialAt }) => credentialAt),
  );
}

export function releaseCredentialRenewal(
  conversationId: string,
  sandboxSessionId: string,
  claimedAt: Date,
): LeaseEffect<void> {
  return unclaimCredential({ conversationId, sandboxSessionId, claimedAt });
}
