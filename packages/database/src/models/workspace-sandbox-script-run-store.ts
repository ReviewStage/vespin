import { CLOUD_SETUP_SCRIPT } from "@repo/features/workspace-sandbox-setup-wire";
import { and, eq, inArray } from "drizzle-orm";
import { Duration, Effect, Schema } from "effect";
import { SqlSchema } from "effect/sql";
import { Database, type DatabaseServices, type StoreFailure } from "../core/query.js";
import { Redis, type RedisFailure } from "../core/redis.js";
import type { WorkspaceDatabase } from "../core/scoped-db.js";
import { agentTable } from "../schemas/agent.js";
import { agentVisibleTo } from "./workspace-store.js";

const ScriptSchema = Schema.Literals(Object.values(CLOUD_SETUP_SCRIPT));

const StoredRunSchema = Schema.Struct({
  script: ScriptSchema,
  repository: Schema.NullOr(Schema.String),
  agentId: Schema.String,
  exitCode: Schema.Int,
  ranAt: Schema.Int,
});

type StoredRun = typeof StoredRunSchema.Type;

const readStoredRuns = Schema.decodeUnknownEffect(Schema.Array(StoredRunSchema));

export interface WorkspaceScriptRunWrite extends Omit<StoredRun, "ranAt"> {
  readonly organizationId: string;
  readonly ranAt: Date;
}

const RunAgentSchema = Schema.Struct({
  id: Schema.String,
  taskId: Schema.NullOr(Schema.String),
  title: Schema.NullOr(Schema.String),
  model: Schema.String,
  automationOrigin: Schema.NullOr(Schema.Struct({ name: Schema.String })),
});

type RunAgent = typeof RunAgentSchema.Type;

export interface WorkspaceScriptRun extends Omit<StoredRun, "agentId" | "ranAt"> {
  readonly ranAt: Date;
  readonly agent: RunAgent;
}

const RUN_KEPT = Duration.days(90);

const runsKey = (organizationId: string) => `workspace-script-runs:${organizationId}`;

const runField = ({ script, repository }: StoredRun) =>
  repository === null ? script : `${script}:${repository}`;

const RECORD_UNLESS_NEWER_STANDS = `
local standing = redis.call("HGET", KEYS[1], ARGV[1])
if standing and cjson.decode(standing).ranAt > cjson.decode(ARGV[2]).ranAt then return 0 end
redis.call("HSETEX", KEYS[1], "EX", ARGV[3], "FIELDS", 1, ARGV[1], ARGV[2])
return 1
`;

const findRunAgents = SqlSchema.findAll({
  Request: Schema.Struct({
    organizationId: Schema.String,
    readerId: Schema.String,
    agentIds: Schema.Array(Schema.String),
  }),
  Result: RunAgentSchema,
  execute: ({ organizationId, readerId, agentIds }) =>
    Database.use((db) =>
      db
        .select({
          id: agentTable.id,
          taskId: agentTable.taskId,
          title: agentTable.title,
          model: agentTable.model,
          automationOrigin: agentTable.automationOrigin,
        })
        .from(agentTable)
        .where(
          and(
            inArray(agentTable.id, agentIds),
            eq(agentTable.organizationId, organizationId),
            agentVisibleTo(readerId),
          ),
        ),
    ),
});

export function recordScriptRun({
  organizationId,
  ranAt,
  ...write
}: WorkspaceScriptRunWrite): Effect.Effect<void, RedisFailure, Redis> {
  const run: StoredRun = {
    ...write,
    repository: write.repository?.toLowerCase() ?? null,
    ranAt: ranAt.getTime(),
  };

  return Redis.use((redis) =>
    Effect.asVoid(
      redis.use((client) =>
        client.eval(
          RECORD_UNLESS_NEWER_STANDS,
          [runsKey(organizationId)],
          [runField(run), JSON.stringify(run), Duration.toSeconds(RUN_KEPT)],
        ),
      ),
    ),
  );
}

export const listScriptRuns = Effect.fn("database/listScriptRuns")(function* (
  db: WorkspaceDatabase,
): Effect.fn.Return<readonly WorkspaceScriptRun[], StoreFailure, DatabaseServices> {
  const organizationId = db.workspace.id;
  const redis = yield* Redis;

  const runs = yield* readStoredRuns(
    yield* redis.use((client) => client.hvals(runsKey(organizationId))),
  );

  if (runs.length === 0) return [];

  const agents = yield* findRunAgents({
    organizationId,
    readerId: db.userId,
    agentIds: [...new Set(runs.map(({ agentId }) => agentId))],
  });

  const agentById = new Map(agents.map((agent) => [agent.id, agent]));

  return runs.flatMap(({ agentId, ranAt, ...run }) => {
    const agent = agentById.get(agentId);

    return agent === undefined ? [] : [{ ...run, ranAt: new Date(ranAt), agent }];
  });
});

export function deleteScriptRuns({
  organizationId,
}: Pick<WorkspaceScriptRunWrite, "organizationId">): Effect.Effect<void, RedisFailure, Redis> {
  return Redis.use((redis) =>
    Effect.asVoid(redis.use((client) => client.del(runsKey(organizationId)))),
  );
}
