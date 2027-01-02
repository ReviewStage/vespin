import { AUTOMATION_RUN_REASON, AUTOMATION_RUN_STATUS } from "@repo/features/automation-wire";
import { TURN_STATUS, TURN_UNFINISHED } from "@repo/wire";
import { Data, Effect, Result } from "effect";
import * as SqlClient from "effect/sql/SqlClient";
import type { SqlError } from "effect/sql/SqlError";

export const PREVIEW_FORK_ENVIRONMENT = {
  DEPLOYMENT: "VERCEL_ENV",
  GIT_REF: "VERCEL_GIT_COMMIT_REF",
} as const;

const PREVIEW_DEPLOYMENT = "preview";

const PRODUCTION_DEPLOYMENT = "production";

export const PRODUCTION_NEON_BRANCH = "br-lucky-block-au052vsp";

const NEON_BRANCH_SETTING = "neon.branch_id";

const PRODUCTION_GIT_REF = "main";

export const PREVIEW_FORK_SCRUB_REFUSAL = {
  NOT_PREVIEW: "not-preview",
  PRODUCTION_BRANCH: "production-branch",
  NO_NEON_BRANCH: "no-neon-branch",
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

export class ProductionBranchMoved extends Data.TaggedError("ProductionBranchMoved")<{
  readonly message: string;
}> {}

interface PreviewForkScrubbed {
  readonly outcome: typeof PREVIEW_FORK_SCRUB_OUTCOME.SCRUBBED;
  readonly neonBranch: string;
  readonly turns: number;
  readonly queuedMessages: number;
  readonly pausedQueues: number;
  readonly wakeups: number;
  readonly automations: number;
  readonly automationRuns: number;
}

interface PreviewForkAlreadyScrubbed {
  readonly outcome: typeof PREVIEW_FORK_SCRUB_OUTCOME.ALREADY_SCRUBBED;
  readonly neonBranch: string;
}

export type PreviewForkScrub = PreviewForkScrubbed | PreviewForkAlreadyScrubbed;

type Environment = Readonly<Record<string, string | undefined>>;

const connectedNeonBranch = Effect.gen(function* () {
  const sql = yield* SqlClient.SqlClient;

  const rows = yield* sql<{ readonly branch: string | null }>`
    select current_setting(${NEON_BRANCH_SETTING}, true) as branch
  `;

  return rows[0]?.branch?.trim() || undefined;
});

function refused(reason: PreviewForkScrubRefusal, message: string) {
  return Result.fail(new PreviewForkScrubRefused({ reason, message }));
}

export function previewForkBranch(
  environment: Environment,
  neonBranch: string | undefined,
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
      `a Preview deployment of ${PRODUCTION_GIT_REF} never migrates or scrubs its database`,
    );
  }

  if (!neonBranch) {
    return refused(
      PREVIEW_FORK_SCRUB_REFUSAL.NO_NEON_BRANCH,
      `the database reports no ${NEON_BRANCH_SETTING}, so a Preview cannot tell it is a fork to migrate and scrub`,
    );
  }

  if (neonBranch === PRODUCTION_NEON_BRANCH) {
    return refused(
      PREVIEW_FORK_SCRUB_REFUSAL.PRODUCTION_DATABASE,
      "a Preview never migrates or scrubs the production database",
    );
  }

  return Result.succeed(neonBranch);
}

export const confirmDeploymentBranch = /* @__PURE__ */ Effect.fn("web/confirmDeploymentBranch")(
  function* (
    environment: Environment,
  ): Effect.fn.Return<
    void,
    ProductionBranchMoved | PreviewForkScrubRefused | SqlError,
    SqlClient.SqlClient
  > {
    const deployment = environment[PREVIEW_FORK_ENVIRONMENT.DEPLOYMENT];

    if (deployment !== PRODUCTION_DEPLOYMENT && deployment !== PREVIEW_DEPLOYMENT) return;

    const branch = yield* connectedNeonBranch;

    if (deployment === PREVIEW_DEPLOYMENT) {
      yield* Effect.fromResult(previewForkBranch(environment, branch));

      return;
    }

    if (branch === PRODUCTION_NEON_BRANCH) return;

    return yield* new ProductionBranchMoved({
      message: `production is on Neon branch ${branch ?? "unknown"}, not ${PRODUCTION_NEON_BRANCH}: update PRODUCTION_NEON_BRANCH, which keeps Preview migrations and the fork scrub off production`,
    });
  },
);

const databaseComment = Effect.gen(function* () {
  const sql = yield* SqlClient.SqlClient;

  const rows = yield* sql<{ readonly comment: string | null }>`
    select shobj_description(oid, 'pg_database') as comment
    from pg_database where datname = current_database()
  `;

  return rows[0]?.comment ?? undefined;
});

const commentOnDatabase = (comment: string) =>
  Effect.gen(function* () {
    const sql = yield* SqlClient.SqlClient;

    const statements = yield* sql<{ readonly statement: string }>`
      select format('comment on database %I is %L', current_database(), ${comment}::text) as statement
    `;

    yield* Effect.forEach(statements, ({ statement }) => sql.unsafe(statement), { discard: true });
  });

const UNFINISHED_TURNS = [...TURN_UNFINISHED];

interface CountRow {
  readonly count: number | string;
}

const counted = (rows: ReadonlyArray<CountRow>) => Number(rows[0]?.count ?? 0);

const scrub = (environment: Environment) =>
  Effect.gen(function* () {
    const sql = yield* SqlClient.SqlClient;

    const neonBranch = yield* Effect.fromResult(
      previewForkBranch(environment, yield* connectedNeonBranch),
    );

    const scrubbedMark = `Preview fork scrubbed on ${neonBranch}`;

    if ((yield* databaseComment) === scrubbedMark) {
      return { outcome: PREVIEW_FORK_SCRUB_OUTCOME.ALREADY_SCRUBBED, neonBranch } as const;
    }

    yield* commentOnDatabase(scrubbedMark);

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

    const queuedMessages = counted(
      yield* sql<CountRow>`
        with gone as (delete from queued_message returning 1)
        select count(*) as count from gone
      `,
    );

    const pausedQueues = counted(
      yield* sql<CountRow>`
        with resumed as (
          update agent set queue_paused_because = null, queue_paused_refusal = null
          where queue_paused_because is not null or queue_paused_refusal is not null
          returning 1
        )
        select count(*) as count from resumed
      `,
    );

    const wakeups = counted(
      yield* sql<CountRow>`
        with canceled as (
          update agent set wakeup_due_at = null, wakeup_state = null
          where wakeup_due_at is not null
          returning 1
        )
        select count(*) as count from canceled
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

    yield* sql`truncate claude_session_segment, claude_session_blob, attachment_blob_tombstone`;

    return {
      outcome: PREVIEW_FORK_SCRUB_OUTCOME.SCRUBBED,
      neonBranch,
      turns,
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
): Effect.fn.Return<PreviewForkScrub, PreviewForkScrubRefused | SqlError, SqlClient.SqlClient> {
  const sql = yield* SqlClient.SqlClient;

  return yield* sql.withTransaction(scrub(environment));
});
