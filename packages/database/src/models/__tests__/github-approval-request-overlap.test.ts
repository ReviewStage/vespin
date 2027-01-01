import { expect, it } from "@effect/vitest";
import { eq } from "drizzle-orm";
import { Effect } from "effect";
import { SqlClient } from "effect/sql";
import { Database } from "../../core/query.js";
import { memberDb } from "../../core/scoped-db.js";
import { organization, user } from "../../schemas/auth.js";
import { TOPIC } from "../../sync/notification.js";
import {
  expectTopicsFire,
  getTestDB,
  migrationStatements,
  openAccount,
  openWorkspace,
} from "../../testing/index.js";
import {
  clearGitHubApprovalRequest,
  recordGitHubApprovalRequest,
} from "../github-approval-request-store.js";

const MIGRATION = "20270101035915_organization_github_approval_request";

const AT = new Date("2026-12-31T12:00:00.120Z");

const LATER = new Date("2026-12-31T13:00:00.000Z");

const recordAsLastRelease = (organizationId: string, userId: string, at: Date) =>
  Effect.flatMap(
    SqlClient.SqlClient,
    (sql) => sql`
      insert into github_approval_request (organization_id, requested_by_user_id, requested_at)
      values (${organizationId}, ${userId}, ${at.toISOString()}::timestamptz)
      on conflict (organization_id) do update
      set requested_by_user_id = excluded.requested_by_user_id, requested_at = excluded.requested_at
    `,
  );

const stored = (organizationId: string) =>
  Effect.map(
    Database.use((db) =>
      db
        .select({ request: organization.githubApprovalRequest })
        .from(organization)
        .where(eq(organization.id, organizationId)),
    ),
    ([row]) => row?.request,
  );

const openOwned = Effect.gen(function* () {
  const userId = yield* openAccount;

  return { userId, organizationId: yield* openWorkspace(userId) };
});

it.layer(getTestDB())("GitHub approval requests while the last release still serves", (it) => {
  it.effect("the migration copies each request, and overwrites none run again", () =>
    Effect.gen(function* () {
      const sql = yield* SqlClient.SqlClient;
      const db = yield* Database;
      const asked = yield* openOwned;
      const nameless = yield* openOwned;
      const none = yield* openOwned;

      const migrate = Effect.flatMap(migrationStatements(MIGRATION), (statements) =>
        sql.withTransaction(
          Effect.forEach(statements, (statement) => sql.unsafe(statement), { discard: true }),
        ),
      );

      yield* sql`drop trigger github_approval_request_copy on github_approval_request`;
      yield* recordAsLastRelease(asked.organizationId, asked.userId, AT);
      yield* recordAsLastRelease(nameless.organizationId, nameless.userId, AT);
      yield* db.delete(user).where(eq(user.id, nameless.userId));
      yield* migrate;

      const requestedAt = AT.toISOString();
      expect(yield* stored(asked.organizationId)).toEqual({
        requestedByUserId: asked.userId,
        requestedAt,
      });
      expect(yield* stored(nameless.organizationId)).toEqual({
        requestedByUserId: null,
        requestedAt,
      });
      expect(yield* stored(none.organizationId)).toBeNull();

      yield* recordGitHubApprovalRequest(
        yield* memberDb(asked.userId),
        asked.organizationId,
        LATER,
      );
      yield* migrate;

      expect(yield* stored(asked.organizationId)).toEqual({
        requestedByUserId: asked.userId,
        requestedAt: LATER.toISOString(),
      });
    }),
  );

  it.effect("the last release's writes reach the workspace, and wake only its readers", () =>
    Effect.gen(function* () {
      const sql = yield* SqlClient.SqlClient;
      const { userId, organizationId } = yield* openOwned;
      const woken = [[TOPIC.WORKSPACE, organizationId]] as const;

      for (const at of [AT, LATER]) {
        yield* expectTopicsFire(recordAsLastRelease(organizationId, userId, at), woken);
        expect(yield* stored(organizationId)).toEqual({
          requestedByUserId: userId,
          requestedAt: at.toISOString(),
        });
      }

      yield* expectTopicsFire(
        sql`delete from github_approval_request where organization_id = ${organizationId}`,
        woken,
      );
      expect(yield* stored(organizationId)).toBeNull();
    }),
  );

  it.effect("deleting whoever asked, or their workspace, brings no cleared request back", () =>
    Effect.gen(function* () {
      const db = yield* Database;
      const { userId, organizationId } = yield* openOwned;
      yield* recordAsLastRelease(organizationId, userId, AT);
      yield* clearGitHubApprovalRequest(organizationId);
      yield* db.delete(user).where(eq(user.id, userId));
      expect(yield* stored(organizationId)).toBeNull();

      yield* db.delete(organization).where(eq(organization.id, organizationId));
      expect(yield* stored(organizationId)).toBeUndefined();
    }),
  );
});
