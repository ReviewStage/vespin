import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { it } from "@effect/vitest";
import {
  BOOT_BOUNDS,
  BOOT_FAILURE,
  BOOT_PHASE,
  BOOT_STEP,
  type BootPhase,
} from "@repo/features/agent-boot";
import { eq, sql } from "drizzle-orm";
import { DateTime, Effect, Option, Schema } from "effect";
import { AgentBootStateSchema } from "../../agent-boot-state.js";
import { Database } from "../../core/query.js";
import { agentTable } from "../../schemas/agent.js";
import { user } from "../../schemas/auth.js";
import {
  getTestDB,
  openAccount,
  openAgentOnOwnTask,
  openWorkspace,
  planOf,
  setAgentBoot,
} from "../../testing/index.js";
import {
  agentBootOf,
  agentBootRunnerUp,
  agentBootStepped,
  agentBootsOf,
  beginAgentBoot,
  endAgentBoot,
  failAgentBoot,
  failLapsedAgentBoot,
  lapsedAgentBoots,
  rebootAgent,
} from "../agent-boot-store.js";

const BEGUN = new Date("2026-12-09T18:00:00Z");

const after = (ms: number) => new Date(BEGUN.getTime() + ms);

const bootingAgent = Effect.gen(function* () {
  const db = yield* Database;
  const owner = `user-${randomUUID()}`;
  yield* db.insert(user).values({ id: owner, name: "Test User", email: `${owner}@app.test` });
  const agentId = yield* openAgentOnOwnTask(owner, yield* openWorkspace(owner));
  yield* beginAgentBoot(agentId, BEGUN, undefined);

  return agentId;
});

const stepOf = (agentId: string) =>
  Effect.map(agentBootOf(agentId), (boot) => Option.getOrUndefined(boot)?.step);

const storedBoot = (agentId: string) =>
  Effect.map(
    Database.use((db) =>
      db.select({ boot: agentTable.bootState }).from(agentTable).where(eq(agentTable.id, agentId)),
    ),
    ([row]) => row?.boot,
  );

it.layer(getTestDB())("an agent's boot step", (it) => {
  it.effect("a failed boot keeps its last step, and its retry starts with none", () =>
    Effect.gen(function* () {
      const agentId = yield* bootingAgent;
      yield* agentBootStepped(agentId, BOOT_STEP.REPOSITORY);
      yield* failAgentBoot(agentId, BOOT_FAILURE.CHECKOUT_FAILED, after(1_000));

      yield* agentBootStepped(agentId, BOOT_STEP.AGENT);
      assert.equal(yield* stepOf(agentId), BOOT_STEP.REPOSITORY);

      yield* rebootAgent(agentId, after(2_000));
      assert.equal(yield* stepOf(agentId), undefined);
    }),
  );
});

it.layer(getTestDB())("an agent's boot as stored", (it) => {
  it.effect(
    "with a failure a later build wrote is read as the machine unavailable, never failing the read of the boots beside it",
    () =>
      Effect.gen(function* () {
        const userId = yield* openAccount;
        const workspaceId = yield* openWorkspace(userId);
        const later = yield* openAgentOnOwnTask(userId, workspaceId);
        const beside = yield* openAgentOnOwnTask(userId, workspaceId);
        const now = yield* DateTime.nowAsDate;
        yield* beginAgentBoot(later, now, undefined);
        yield* beginAgentBoot(beside, now, undefined);

        yield* Database.use((db) =>
          db
            .update(agentTable)
            .set({
              bootState: sql`${agentTable.bootState} || '{"failure":"a-failure-from-a-later-build","step":"a-later-step"}'`,
            })
            .where(eq(agentTable.id, later)),
        );

        const boots = yield* agentBootsOf([later, beside]);

        assert.equal(boots.get(later)?.failure, BOOT_FAILURE.MACHINE_UNAVAILABLE);
        assert.equal(boots.get(later)?.step, undefined);
        assert.equal(boots.get(beside)?.failure, undefined);
      }),
  );

  it.effect("is whole on the agent's row from its start, through a retry, until it ends", () =>
    Effect.gen(function* () {
      const agentId = yield* bootingAgent;

      const started = {
        attempt: 1,
        phase: BOOT_PHASE.STARTING,
        phaseAt: BEGUN.getTime(),
        deadlineAt: BEGUN.getTime() + BOOT_BOUNDS.DEADLINE_MS,
        failure: null,
        step: null,
      };

      const { createdAt, ...first } = (yield* storedBoot(agentId)) ?? assert.fail("no boot stored");
      assert.deepEqual(first, started);

      yield* beginAgentBoot(agentId, after(500), undefined);
      assert.deepEqual(yield* storedBoot(agentId), { ...started, createdAt });

      yield* failAgentBoot(agentId, BOOT_FAILURE.CHECKOUT_FAILED, after(1_000));
      assert.deepEqual(yield* storedBoot(agentId), {
        ...started,
        phase: BOOT_PHASE.FAILED,
        phaseAt: after(1_000).getTime(),
        deadlineAt: after(1_000 + BOOT_BOUNDS.DEADLINE_MS).getTime(),
        failure: BOOT_FAILURE.CHECKOUT_FAILED,
        createdAt,
      });

      yield* rebootAgent(agentId, after(2_000));
      yield* endAgentBoot(agentId);
      assert.deepEqual(yield* storedBoot(agentId), {
        ...started,
        attempt: 2,
        phaseAt: after(2_000).getTime(),
        deadlineAt: after(2_000 + BOOT_BOUNDS.DEADLINE_MS).getTime(),
        createdAt,
      });

      yield* agentBootRunnerUp(agentId, after(3_000), 2);
      assert.equal((yield* storedBoot(agentId))?.phase, BOOT_PHASE.READY);
      yield* endAgentBoot(agentId);
      assert.equal(yield* storedBoot(agentId), null);
      assert.deepEqual(yield* agentBootOf(agentId), Option.none());
    }),
  );

  it.effect("is refused where a time, the phase, or the attempt is not what a boot holds", () =>
    Effect.gen(function* () {
      const decoded = Schema.decodeUnknownEffect(AgentBootStateSchema);

      const whole = {
        attempt: 1,
        phase: BOOT_PHASE.STARTING,
        phaseAt: BEGUN.getTime(),
        deadlineAt: after(1_000).getTime(),
        failure: null,
        step: null,
        createdAt: BEGUN.getTime(),
      };

      assert.deepEqual((yield* decoded(whole)).deadlineAt, after(1_000));

      for (const broken of [
        { ...whole, deadlineAt: after(1_000).toISOString() },
        { ...whole, phase: "napping" },
        { ...whole, attempt: 1.5 },
        { phase: whole.phase },
      ]) {
        assert.equal((yield* Effect.flip(decoded(broken)))._tag, "SchemaError");
      }
    }),
  );
});

const LAPSED = `select "id" from "agent" where "agent"."boot_state" is not null
  and ("agent"."boot_state" ->> 'deadlineAt')::bigint <= $1
  order by ("agent"."boot_state" ->> 'deadlineAt')::bigint asc limit 10`;

it.layer(getTestDB())("a boot past its deadline", (it) => {
  const lapsedIds = (now: Date) =>
    Effect.map(lapsedAgentBoots(now, 10), (boots) => boots.map((boot) => boot.agentId));

  it.effect("is found soonest deadline first, and only while its machine is still starting", () =>
    Effect.gen(function* () {
      const userId = yield* openAccount;
      const workspaceId = yield* openWorkspace(userId);

      const bootAt = (phase: BootPhase, deadlineAt: Date) =>
        Effect.gen(function* () {
          const agentId = yield* openAgentOnOwnTask(userId, workspaceId);
          yield* setAgentBoot(agentId, { phase, phaseAt: BEGUN, deadlineAt });

          return agentId;
        });

      yield* openAgentOnOwnTask(userId, workspaceId);
      const second = yield* bootAt(BOOT_PHASE.STARTING, after(2_000));
      const first = yield* bootAt(BOOT_PHASE.STARTING, after(1_000));
      yield* bootAt(BOOT_PHASE.STARTING, after(9_000));
      yield* bootAt(BOOT_PHASE.READY, after(1_000));
      yield* bootAt(BOOT_PHASE.FAILED, after(1_000));

      assert.deepEqual(yield* lapsedIds(after(2_000)), [first, second]);
    }),
  );

  it.effect("fails alone, leaving another workspace's lapsed boot as it stood", () =>
    Effect.gen(function* () {
      const mine = yield* bootingAgent;
      const theirs = yield* bootingAgent;
      const before = yield* storedBoot(theirs);
      const now = after(BOOT_BOUNDS.DEADLINE_MS);

      assert.equal(yield* failLapsedAgentBoot(mine, now, 1), true);
      yield* rebootAgent(mine, now);
      yield* agentBootRunnerUp(mine, now, 2);
      yield* endAgentBoot(mine);

      assert.equal(yield* storedBoot(mine), null);
      assert.deepEqual(yield* storedBoot(theirs), before);
      assert.ok((yield* lapsedIds(now)).includes(theirs));
    }),
  );

  it.effect("is looked for on the index of the agents that hold a boot", () =>
    Effect.gen(function* () {
      const plan = yield* planOf(LAPSED);

      assert.match(plan, /agent_boot_state_deadline/);
    }),
  );
});
