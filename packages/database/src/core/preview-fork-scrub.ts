import { AUTOMATION_RUN_REASON, AUTOMATION_RUN_STATUS } from "@repo/features/automation-wire";
import { parsedUrl } from "@repo/features/parsed-url";
import { TURN_STATUS, TURN_UNFINISHED } from "@repo/wire";
import { Data, Effect, Result } from "effect";
import * as SqlClient from "effect/sql/SqlClient";
import type { SqlError } from "effect/sql/SqlError";
import { SESSION_FILE_PREFIX } from "../schemas/claude-session-entry.js";

export const PREVIEW_FORK_ENVIRONMENT = {
  DEPLOYMENT: "VERCEL_ENV",
  GIT_REF: "VERCEL_GIT_COMMIT_REF",
} as const;

const PREVIEW_DEPLOYMENT = "preview";

const PRODUCTION_DEPLOYMENT = "production";

const NEON_POOLER_SUFFIX = "-pooler";

const PRODUCTION_GIT_REF = "main";

export const PREVIEW_FORK_SCRUB_REFUSAL = {
  NOT_PREVIEW: "not-preview",
  PRODUCTION_BRANCH: "production-branch",
  NO_DATABASE_HOST: "no-database-host",
  NO_PRODUCTION_RECORD: "no-production-record",
  PRODUCTION_DATABASE: "production-database",
} as const;

export type PreviewForkScrubRefusal =
  (typeof PREVIEW_FORK_SCRUB_REFUSAL)[keyof typeof PREVIEW_FORK_SCRUB_REFUSAL];

export const PREVIEW_FORK_SCRUB_OUTCOME = {
  SCRUBBED: "scrubbed",
  ALREADY_SCRUBBED: "already-scrubbed",
} as const;

export class PreviewForkScrubRefused extends Data.TaggedError("PreviewForkScrubRefused")<{
  readonly reason: PreviewForkScrubRefusal;
  readonly message: string;
}> {}

interface PreviewForkScrubbed {
  readonly outcome: typeof PREVIEW_FORK_SCRUB_OUTCOME.SCRUBBED;
  readonly databaseHost: string;
  readonly turns: number;
  readonly runnerLeases: number;
  readonly sessionClaims: number;
  readonly sessionFiles: number;
  readonly queuedMessages: number;
  readonly pausedQueues: number;
  readonly wakeups: number;
  readonly automations: number;
  readonly automationRuns: number;
}

interface PreviewForkAlreadyScrubbed {
  readonly outcome: typeof PREVIEW_FORK_SCRUB_OUTCOME.ALREADY_SCRUBBED;
  readonly databaseHost: string;
}

export type PreviewForkScrub = PreviewForkScrubbed | PreviewForkAlreadyScrubbed;

type Environment = Readonly<Record<string, string | undefined>>;

function hostOf(url: string | undefined): string | undefined {
  if (url === undefined || url.trim() === "") return undefined;

  const host = parsedUrl(url.trim())?.host.toLowerCase();

  if (!host) return undefined;

  const [endpoint = "", ...rest] = host.split(".");

  const unpooled = endpoint.endsWith(NEON_POOLER_SUFFIX)
    ? endpoint.slice(0, -NEON_POOLER_SUFFIX.length)
    : endpoint;

  return [unpooled, ...rest].join(".");
}

export const recordProductionDatabase = /* @__PURE__ */ Effect.fn("web/recordProductionDatabase")(
  function* (
    environment: Environment,
    databaseUrl: string | undefined,
  ): Effect.fn.Return<string | undefined, SqlError, SqlClient.SqlClient> {
    if (environment[PREVIEW_FORK_ENVIRONMENT.DEPLOYMENT] !== PRODUCTION_DEPLOYMENT)
      return undefined;

    const host = hostOf(databaseUrl);

    if (host === undefined) return undefined;

    const sql = yield* SqlClient.SqlClient;

    yield* sql`
      insert into production_database (database_host) values (${host})
      on conflict (database_host) do nothing
    `;

    return host;
  },
);

function refused(reason: PreviewForkScrubRefusal, message: string) {
  return Result.fail(new PreviewForkScrubRefused({ reason, message }));
}

export function previewForkScrubHost(
  environment: Environment,
  databaseUrl: string | undefined,
): Result.Result<string, PreviewForkScrubRefused> {
  const deployment = environment[PREVIEW_FORK_ENVIRONMENT.DEPLOYMENT];

  if (deployment !== PREVIEW_DEPLOYMENT) {
    return refused(
      PREVIEW_FORK_SCRUB_REFUSAL.NOT_PREVIEW,
      `the Preview fork scrub runs only where ${PREVIEW_FORK_ENVIRONMENT.DEPLOYMENT} is "${PREVIEW_DEPLOYMENT}", not ${deployment === undefined ? "unset" : `"${deployment}"`}`,
    );
  }

  if (environment[PREVIEW_FORK_ENVIRONMENT.GIT_REF]?.trim() === PRODUCTION_GIT_REF) {
    return refused(
      PREVIEW_FORK_SCRUB_REFUSAL.PRODUCTION_BRANCH,
      `the Preview fork scrub never runs on a deployment of ${PRODUCTION_GIT_REF}`,
    );
  }

  const host = hostOf(databaseUrl);

  if (host === undefined) {
    return refused(
      PREVIEW_FORK_SCRUB_REFUSAL.NO_DATABASE_HOST,
      "the Preview fork scrub needs the database's host to mark the fork it scrubbed",
    );
  }

  return Result.succeed(host);
}

const UNFINISHED_TURNS = [...TURN_UNFINISHED];

interface CountRow {
  readonly count: number | string;
}

const counted = (rows: ReadonlyArray<CountRow>) => Number(rows[0]?.count ?? 0);

const scrub = (databaseHost: string) =>
  Effect.gen(function* () {
    const sql = yield* SqlClient.SqlClient;

    const production = yield* sql<{ readonly database_host: string }>`
      select database_host from production_database
    `;

    if (production.length === 0) {
      return yield* new PreviewForkScrubRefused({
        reason: PREVIEW_FORK_SCRUB_REFUSAL.NO_PRODUCTION_RECORD,
        message:
          "the Preview fork scrub found no production database record, so it cannot tell this database is a fork",
      });
    }

    if (production.some((row) => row.database_host === databaseHost)) {
      return yield* new PreviewForkScrubRefused({
        reason: PREVIEW_FORK_SCRUB_REFUSAL.PRODUCTION_DATABASE,
        message: "the Preview fork scrub never runs on the production database",
      });
    }

    const marked = yield* sql<{ readonly database_host: string }>`
      insert into preview_fork_scrub (database_host) values (${databaseHost})
      on conflict (database_host) do nothing
      returning database_host
    `;

    if (marked.length === 0) {
      return { outcome: PREVIEW_FORK_SCRUB_OUTCOME.ALREADY_SCRUBBED, databaseHost } as const;
    }

    const turns = counted(
      yield* sql<CountRow>`
        with settled as (
          update turns
          set status = ${TURN_STATUS.CANCELED},
            settled_at = now(),
            cancel_requested_at = coalesce(cancel_requested_at, now())
          where status in ${sql.in(UNFINISHED_TURNS)}
          returning id, conversation_id
        ),
        projected as (
          update conversations
          set native_projection = native_projection - 'turn'
          from settled
          where conversations.id = settled.conversation_id
            and conversations.native_projection->'turn'->>'id' = settled.id::text
        )
        select count(*) as count from settled
      `,
    );

    const runnerLeases = counted(
      yield* sql<CountRow>`
        with gone as (delete from agent_runner_lease returning 1)
        select count(*) as count from gone
      `,
    );

    const sessionClaims = counted(
      yield* sql<CountRow>`
        with gone as (delete from session_claim returning 1)
        select count(*) as count from gone
      `,
    );

    const sessionFiles = counted(
      yield* sql<CountRow>`
        with gone as (
          delete from claude_session_blob where starts_with(key, ${`${SESSION_FILE_PREFIX}/`}) returning 1
        )
        select count(*) as count from gone
      `,
    );

    const queuedMessages = counted(
      yield* sql<CountRow>`
        with gone as (delete from queued_message returning 1)
        select count(*) as count from gone
      `,
    );

    const pausedQueues = counted(
      yield* sql<CountRow>`
        with resumed as (
          update agent_queue set paused_because = null, paused_refusal = null
          where paused_because is not null or paused_refusal is not null
          returning 1
        )
        select count(*) as count from resumed
      `,
    );

    const wakeups = counted(
      yield* sql<CountRow>`
        with gone as (delete from agent_wakeup returning 1)
        select count(*) as count from gone
      `,
    );

    const automations = counted(
      yield* sql<CountRow>`
        with disabled as (
          update automation set enabled = false, updated_at = now()
          where enabled
          returning 1
        )
        select count(*) as count from disabled
      `,
    );

    const automationRuns = counted(
      yield* sql<CountRow>`
        with skipped as (
          update automation_run
          set status = ${AUTOMATION_RUN_STATUS.SKIPPED},
            reason = ${AUTOMATION_RUN_REASON.PAUSED},
            settled_at = now()
          where status = ${AUTOMATION_RUN_STATUS.QUEUED}
          returning 1
        )
        select count(*) as count from skipped
      `,
    );

    return {
      outcome: PREVIEW_FORK_SCRUB_OUTCOME.SCRUBBED,
      databaseHost,
      turns,
      runnerLeases,
      sessionClaims,
      sessionFiles,
      queuedMessages,
      pausedQueues,
      wakeups,
      automations,
      automationRuns,
    } as const;
  });

export const scrubForkedPreviewDatabase = /* @__PURE__ */ Effect.fn(
  "web/scrubForkedPreviewDatabase",
)(function* (
  environment: Environment,
  databaseUrl: string | undefined,
): Effect.fn.Return<PreviewForkScrub, PreviewForkScrubRefused | SqlError, SqlClient.SqlClient> {
  const databaseHost = yield* Effect.fromResult(previewForkScrubHost(environment, databaseUrl));
  const sql = yield* SqlClient.SqlClient;

  return yield* sql.withTransaction(scrub(databaseHost));
});
