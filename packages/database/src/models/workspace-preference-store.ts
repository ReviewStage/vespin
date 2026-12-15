import { eq, sql } from "drizzle-orm";
import { Effect, Option, Schema } from "effect";
import { SqlSchema } from "effect/sql";
import { Database, type DatabaseServices, type StoreFailure } from "../core/query.js";
import { organization } from "../schemas/auth.js";
import { workspacePreference as preference } from "../schemas/workspace-preference.js";

type PreferenceEffect<A> = Effect.Effect<A, StoreFailure, DatabaseServices>;

const PULL_REQUEST_FOOTER_DEFAULT = true;

const PERSISTENT_REASONING_DEFAULT = false;

export interface PullRequestFooterChoice {
  readonly organizationId: string;
  readonly on: boolean;
  readonly changedBy: string;
  readonly now: Date;
}

export const WORKSPACE_PULL_REQUEST_FOOTER = sql<boolean>`coalesce((select "chosen"."pull_request_footer" from ${preference} as "chosen" where "chosen"."organization_id" = ${organization.id}), ${PULL_REQUEST_FOOTER_DEFAULT})`;

export type PersistentReasoningChoice = PullRequestFooterChoice;

export const WORKSPACE_PERSISTENT_REASONING = sql<boolean>`coalesce((select "chosen"."persistent_reasoning" from ${preference} as "chosen" where "chosen"."organization_id" = ${organization.id}), ${PERSISTENT_REASONING_DEFAULT})`;

const findFooter = SqlSchema.findOneOption({
  Request: Schema.String,
  Result: Schema.Struct({ on: Schema.Boolean }),
  execute: (organizationId) =>
    Database.use((db) =>
      db
        .select({ on: preference.pullRequestFooter })
        .from(preference)
        .where(eq(preference.organizationId, organizationId)),
    ),
});

const upsertFooter = SqlSchema.void({
  Request: Schema.Struct({
    organizationId: Schema.String,
    on: Schema.Boolean,
    changedBy: Schema.String,
    now: Schema.Date,
  }),
  execute: ({ organizationId, on, changedBy, now }) =>
    Database.use((db) =>
      db
        .insert(preference)
        .values({ organizationId, pullRequestFooter: on, changedBy, updatedAt: now })
        .onConflictDoUpdate({
          target: preference.organizationId,
          set: { pullRequestFooter: on, changedBy, updatedAt: now },
        }),
    ),
});

export function readWorkspacePullRequestFooter(organizationId: string): PreferenceEffect<boolean> {
  return Effect.map(
    findFooter(organizationId),
    Option.match({ onNone: () => PULL_REQUEST_FOOTER_DEFAULT, onSome: (row) => row.on }),
  );
}

export function setWorkspacePullRequestFooter(
  choice: PullRequestFooterChoice,
): PreferenceEffect<void> {
  return upsertFooter(choice);
}

const findPersistentReasoning = SqlSchema.findOneOption({
  Request: Schema.String,
  Result: Schema.Struct({ on: Schema.Boolean }),
  execute: (organizationId) =>
    Database.use((db) =>
      db
        .select({ on: preference.persistentReasoning })
        .from(preference)
        .where(eq(preference.organizationId, organizationId)),
    ),
});

const upsertPersistentReasoning = SqlSchema.void({
  Request: Schema.Struct({
    organizationId: Schema.String,
    on: Schema.Boolean,
    changedBy: Schema.String,
    now: Schema.Date,
  }),
  execute: ({ organizationId, on, changedBy, now }) =>
    Database.use((db) =>
      db
        .insert(preference)
        .values({ organizationId, persistentReasoning: on, changedBy, updatedAt: now })
        .onConflictDoUpdate({
          target: preference.organizationId,
          set: { persistentReasoning: on, changedBy, updatedAt: now },
        }),
    ),
});

export function readWorkspacePersistentReasoning(
  organizationId: string,
): PreferenceEffect<boolean> {
  return Effect.map(
    findPersistentReasoning(organizationId),
    Option.match({ onNone: () => PERSISTENT_REASONING_DEFAULT, onSome: (row) => row.on }),
  );
}

export function setWorkspacePersistentReasoning(
  choice: PersistentReasoningChoice,
): PreferenceEffect<void> {
  return upsertPersistentReasoning(choice);
}
