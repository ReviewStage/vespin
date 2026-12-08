import { entityPool } from "@repo/sync";
import { Effect } from "effect";
import { opfsDatabase } from "../src/app/web-kept-sqlite";
import { keptCollectionsOver, keptSqliteStore } from "@repo/host/kept-sqlite";
const calls: string[] = [];
(window as any).calls = calls;
const keptCollectionsIn = async (database: any, budget: number) => keptCollectionsOver(await keptSqliteStore({
  exec: async (sql: string) => { const t = performance.now(); await database.execute(sql); calls.push(`exec ${(performance.now()-t).toFixed(1)} ${sql.slice(0,90)}`); },
  all: async (sql: string, params: any) => { const t = performance.now(); const r = await database.execute(sql, params); calls.push(`all ${(performance.now()-t).toFixed(1)} rows=${r.length} ${sql.replace(/\s+/g," ").slice(0,140)}`); return r; },
  run: async (sql: string, params: any) => { const t = performance.now(); await database.execute(sql, params); calls.push(`run ${(performance.now()-t).toFixed(1)} ${sql.replace(/\s+/g," ").slice(0,90)}`); },
  close: async () => { await database.close?.(); },
} as any, budget));
import { KEPT_LIST } from "../../../packages/host/src/kept-lists";
import { AGENT, PLAN } from "../../../packages/host/src/task-list-collections";
import { agentsOfTasks, newestPlans } from "../../../packages/host/src/task-list-first";

const mode = new URLSearchParams(location.search).get("mode");
const together = new URLSearchParams(location.search).get("together") === "1";
const PATH = "scratch-list/collections.sqlite";

const listRead = (kept: object) => ({ redraw: () => Effect.void, confirmation: () => undefined, owns: true, restores: true, kept }) as never;
const coldRead = (kept: object, keeps: (row: never) => boolean) => ({ redraw: () => Effect.void, confirmation: () => undefined, restores: true, kept: { ...kept, keeps } }) as never;

const run = Effect.scoped(Effect.gen(function* () {
  const started = performance.now();
  const database = yield* Effect.acquireRelease(
    Effect.promise(async () => keptCollectionsIn(await opfsDatabase(PATH), 256 * 1024 * 1024)),
    (db) => Effect.promise(() => db.close()),
  );
  const open = performance.now() - started;
  const collections = { keep: database.keep, scope: yield* Effect.scope };
  const pool = yield* entityPool({ mintKey: () => "scratch", replayRefused: Effect.void, store: { collections: () => collections } });
  const planStand = pool.stand(PLAN, { ...(listRead(KEPT_LIST.TASK_LIST_PLANS) as object), adopts: () => true } as never);
  const agentStand = pool.stand(AGENT, listRead(KEPT_LIST.TASK_LIST_AGENTS));
  if (mode === "seed") {
    const rows = yield* Effect.promise(() => fetch("/rows.json").then((r) => r.json()));
    const cold = new Set(rows.coldPlans.map((p: { id: string }) => p.id));
    const plans = yield* planStand; const agents = yield* agentStand;
    const coldPlans = yield* pool.stand(PLAN, coldRead(KEPT_LIST.COLD_PLANS, (row: { id: string }) => cold.has(row.id)));
    const coldAgents = yield* pool.stand(AGENT, coldRead(KEPT_LIST.COLD_AGENTS, (row: { taskId: string | null }) => row.taskId !== null && cold.has(row.taskId)));
    yield* (plans as any).answer(rows.open); yield* (agents as any).answer(rows.agents);
    yield* (coldPlans as any).answer(rows.coldPlans); yield* (coldAgents as any).answer(rows.coldAgents);
    return { seeded: [rows.open.length, rows.agents.length, rows.coldPlans.length, rows.coldAgents.length] };
  }
  const planCollection = yield* pool.collection(PLAN);
  const agentCollection = yield* pool.collection(AGENT);
  const plans: any = yield* pool.stand(PLAN, { ...(listRead(KEPT_LIST.TASK_LIST_PLANS) as object), adopts: () => true, restores: { first: () => newestPlans(planCollection) } } as never);
  const plansAt = performance.now() - started;
  const agents: any = yield* pool.stand(AGENT, { ...(listRead(KEPT_LIST.TASK_LIST_AGENTS) as object), restores: { first: () => agentsOfTasks(agentCollection, plans.rows().map((row: any) => row.id)) } } as never);
  const list = performance.now() - started; calls.push(`LIST DRAWN ${list.toFixed(1)} rows ${plans.rows().length} ${agents.rows().length}`);
  const coldPlans: any = yield* pool.stand(PLAN, { ...(coldRead(KEPT_LIST.COLD_PLANS, () => true) as object), restores: {} } as never);
  const coldAgents: any = yield* pool.stand(AGENT, { ...(coldRead(KEPT_LIST.COLD_AGENTS, () => true) as object), restores: {} } as never);
  yield* plans.restored; yield* agents.restored; yield* coldPlans.restored; yield* coldAgents.restored;
  const cold = performance.now() - started;
  return { open, plans: plansAt, list, cold, rows: [plans.rows().length, agents.rows().length, coldPlans.rows().length, coldAgents.rows().length] };
}));

Effect.runPromise(run).then(
  (result) => { (window as any).result = result; },
  (error) => { (window as any).result = { error: String(error?.stack ?? error) }; },
);
