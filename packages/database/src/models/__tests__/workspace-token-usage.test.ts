import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { it } from "@effect/vitest";
import { AGENT_KIND, AGENT_PAYER } from "@repo/features/agent-wire";
import { AUTOMATION_FIRING } from "@repo/features/automation-wire";
import { BILLING_TOKEN_SOURCE } from "@repo/features/billing-wire";
import { TURN_ORIGIN, TURN_STATUS } from "@repo/wire";
import { eq } from "drizzle-orm";
import { Effect } from "effect";
import { expect } from "vitest";
import { Database } from "../../core/query.js";
import { agentTable } from "../../schemas/agent.js";
import { user } from "../../schemas/auth.js";
import { conversations, type StoredTurnUsage, turns } from "../../schemas/storage.js";
import { CONVERSATION_KIND } from "../../storage-vocabulary.js";
import {
  getTestDB,
  openAgentConversation,
  openAgentOnOwnTask,
  openManagerAgent,
  openWorkspace,
  WORKSPACE_ROLE,
  workspaceDb,
} from "../../testing/index.js";
import { endTurn } from "../turn-state.js";
import { workspaceTokenTotals } from "../workspace-token-usage.js";

const NOVEMBER = { from: new Date("2026-11-01T00:00:00Z"), to: new Date("2026-12-01T00:00:00Z") };

const EVERYONE = { member: null, managerId: null, includeAgents: true };

const OPUS = "anthropic/claude-opus-5.5";

const SONNET = "anthropic/claude-sonnet-5.5";

const openAccount = Effect.gen(function* () {
  const db = yield* Database;
  const id = `user-${randomUUID()}`;
  yield* db.insert(user).values({ id, name: "Test User", email: `${id}@app.test` });

  return id;
});

function counts(inputTokens: number, outputTokens: number) {
  return { inputTokens, outputTokens, cachedInputTokens: 0, reasoningTokens: 0 };
}

const settledTurn = (
  userId: string,
  conversationId: string,
  model: string | null,
  usage: StoredTurnUsage | null,
  settledAt: string,
) =>
  Effect.gen(function* () {
    const db = yield* Database;
    const at = new Date(settledAt);

    yield* db.insert(turns).values({
      userId,
      conversationId,
      origin: TURN_ORIGIN.TYPED,
      status: TURN_STATUS.SETTLED,
      model,
      usage,
      queuedAt: at,
      startedAt: at,
      settledAt: at,
    });
  });

it.layer(getTestDB())("a workspace's month of tokens", (it) => {
  it.effect(
    "sums the workspace's agents' and workers' turns by starter and model, or one member's alone",
    () =>
      Effect.gen(function* () {
        const db = yield* Database;
        const [ada, grace] = [yield* openAccount, yield* openAccount];
        const [acme, globex] = [yield* openWorkspace(ada), yield* openWorkspace(ada)];
        const adas = yield* openAgentConversation(ada, acme);
        const graces = yield* openAgentConversation(grace, acme);
        const elsewhere = yield* openAgentConversation(ada, globex);
        const worker = randomUUID();

        yield* db.insert(conversations).values({
          id: worker,
          userId: ada,
          kind: CONVERSATION_KIND.AGENT,
          parentConversationId: adas,
        });

        yield* settledTurn(ada, adas, OPUS, counts(1_000, 200), "2026-11-10T00:00:00Z");
        yield* settledTurn(
          ada,
          adas,
          SONNET,
          {
            ...counts(500, 50),
            byModel: [
              { model: OPUS, ...counts(100, 10) },
              { model: SONNET, ...counts(400, 40) },
            ],
          },
          "2026-11-11T00:00:00Z",
        );
        yield* settledTurn(ada, worker, SONNET, counts(60, 6), "2026-11-12T00:00:00Z");
        yield* settledTurn(grace, graces, OPUS, counts(7, 1), "2026-11-12T00:00:00Z");
        yield* settledTurn(ada, adas, OPUS, counts(9_000, 900), "2026-10-31T23:59:59Z");
        yield* settledTurn(ada, adas, OPUS, null, "2026-11-13T00:00:00Z");
        yield* settledTurn(ada, elsewhere, OPUS, counts(80_000, 8_000), "2026-11-13T00:00:00Z");

        const totals = yield* workspaceTokenTotals(
          yield* workspaceDb(ada, acme, WORKSPACE_ROLE.OWNER),
          NOVEMBER.from,
          NOVEMBER.to,
          EVERYONE,
          "UTC",
        );

        const byMember = new Map<string, Map<string | null, readonly number[]>>();

        for (const row of totals) {
          const models = byMember.get(row.userId) ?? new Map<string | null, readonly number[]>();
          const [turnsHeld = 0, input = 0, output = 0] = models.get(row.model) ?? [];
          models.set(row.model, [
            turnsHeld + row.turns,
            input + row.inputTokens,
            output + row.outputTokens,
          ]);
          byMember.set(row.userId, models);
        }

        assert.deepEqual(
          byMember,
          new Map([
            [
              ada,
              new Map([
                [OPUS, [2, 1_100, 210]],
                [SONNET, [2, 460, 46]],
              ]),
            ],
            [grace, new Map([[OPUS, [1, 7, 1]]])],
          ]),
        );

        const adasDays = new Map<string, number>();

        for (const row of totals.filter((each) => each.userId === ada)) {
          adasDays.set(row.day, (adasDays.get(row.day) ?? 0) + row.inputTokens);
        }

        assert.deepEqual(
          adasDays,
          new Map([
            ["2026-11-10", 1_000],
            ["2026-11-11", 500],
            ["2026-11-12", 60],
          ]),
        );
        assert.equal(
          new Set(totals.filter((each) => each.userId === ada).map((each) => each.agentId)).size,
          1,
        );

        assert.deepEqual(
          (yield* workspaceTokenTotals(
            yield* workspaceDb(ada, acme, WORKSPACE_ROLE.OWNER),
            NOVEMBER.from,
            NOVEMBER.to,
            { ...EVERYONE, member: grace },
            "UTC",
          )).map((row) => [row.userId, row.inputTokens]),
          [[grace, 7]],
        );
      }),
  );

  it.effect(
    "classifies each agent's tokens into interactive, manager, or automation without double-counting",
    () =>
      Effect.gen(function* () {
        const db = yield* Database;
        const [ada, outsider] = [yield* openAccount, yield* openAccount];
        const [acme, elsewhere] = [yield* openWorkspace(ada), yield* openWorkspace(outsider)];
        const interactive = yield* openAgentConversation(ada, acme);
        const manager = yield* openAgentConversation(ada, acme);
        const automated = yield* openAgentConversation(ada, acme);
        const otherManager = yield* openAgentConversation(outsider, elsewhere);

        yield* db
          .update(agentTable)
          .set({ kind: AGENT_KIND.MANAGER })
          .where(eq(agentTable.conversationId, manager));

        yield* db
          .update(agentTable)
          .set({ kind: AGENT_KIND.MANAGER })
          .where(eq(agentTable.conversationId, otherManager));

        yield* db
          .update(agentTable)
          .set({
            automationOrigin: {
              name: "Nightly triage",
              firing: {
                kind: AUTOMATION_FIRING.SCHEDULE,
                dueAt: Date.parse("2026-11-10T00:00:00Z"),
              },
              prompt: "Check failures",
            },
          })
          .where(eq(agentTable.conversationId, automated));

        yield* settledTurn(ada, interactive, OPUS, counts(500, 50), "2026-11-10T00:00:00Z");
        yield* settledTurn(ada, manager, OPUS, counts(300, 30), "2026-11-10T00:00:00Z");
        yield* settledTurn(ada, automated, SONNET, counts(200, 20), "2026-11-10T00:00:00Z");
        yield* settledTurn(
          outsider,
          otherManager,
          OPUS,
          counts(9_000, 900),
          "2026-11-10T00:00:00Z",
        );

        const totals = yield* workspaceTokenTotals(
          yield* workspaceDb(ada, acme, WORKSPACE_ROLE.OWNER),
          NOVEMBER.from,
          NOVEMBER.to,
          EVERYONE,
          "UTC",
        );

        expect(
          new Map(totals.map((row) => [row.source, row.inputTokens + row.outputTokens])),
        ).toEqual(
          new Map([
            [BILLING_TOKEN_SOURCE.INTERACTIVE, 550],
            [BILLING_TOKEN_SOURCE.MANAGER, 330],
            [BILLING_TOKEN_SOURCE.AUTOMATION, 220],
          ]),
        );
        expect(
          yield* workspaceTokenTotals(
            yield* workspaceDb(ada, acme, WORKSPACE_ROLE.OWNER),
            NOVEMBER.from,
            NOVEMBER.to,
            { ...EVERYONE, member: outsider },
            "UTC",
          ),
        ).toEqual([]);
      }),
  );
  it.effect("keeps a settled turn's payer when its agent later runs on another", () =>
    Effect.gen(function* () {
      const db = yield* Database;
      const ada = yield* openAccount;
      const acme = yield* openWorkspace(ada);
      const adas = yield* openAgentConversation(ada, acme);
      const worker = randomUUID();
      const at = new Date("2026-11-10T00:00:00Z");

      yield* db.insert(conversations).values({
        id: worker,
        userId: ada,
        kind: CONVERSATION_KIND.AGENT,
        parentConversationId: adas,
      });

      const ranOn = Effect.fnUntraced(function* (conversationId: string) {
        const [open] = yield* db
          .insert(turns)
          .values({
            userId: ada,
            conversationId,
            origin: TURN_ORIGIN.TYPED,
            status: TURN_STATUS.RUNNING,
            model: OPUS,
            queuedAt: at,
            startedAt: at,
          })
          .returning({ id: turns.id });

        assert.ok(open !== undefined);
        assert.ok(
          yield* endTurn(
            { userId: ada, conversationId },
            {
              turnId: open.id,
              attempt: 0,
              lapsedAt: null,
              status: TURN_STATUS.SETTLED,
              settledAt: at,
              failure: null,
              failureDetail: null,
              usage: counts(1_000, 100),
              responseIds: [],
              files: null,
            },
          ),
        );
      });

      yield* db
        .update(agentTable)
        .set({ payer: AGENT_PAYER.CLAUDE_SUBSCRIPTION })
        .where(eq(agentTable.conversationId, adas));
      yield* ranOn(adas);
      yield* ranOn(worker);
      yield* db
        .update(agentTable)
        .set({ payer: AGENT_PAYER.API_KEY })
        .where(eq(agentTable.conversationId, adas));

      const totals = yield* workspaceTokenTotals(
        yield* workspaceDb(ada, acme, WORKSPACE_ROLE.OWNER),
        NOVEMBER.from,
        NOVEMBER.to,
        EVERYONE,
        "UTC",
      );

      expect(totals.map((row) => [row.payer, row.turns])).toEqual([
        [AGENT_PAYER.CLAUDE_SUBSCRIPTION, 2],
      ]);
    }),
  );

  it.effect(
    "names the manager each agent's tokens count under, and narrows to one manager with or without the agents it started",
    () =>
      Effect.gen(function* () {
        const db = yield* Database;
        const [ada, outsider] = [yield* openAccount, yield* openAccount];
        const [acme, elsewhere] = [yield* openWorkspace(ada), yield* openWorkspace(outsider)];
        const manager = yield* openManagerAgent(ada, acme);
        const second = yield* openManagerAgent(ada, acme);
        const worker = yield* openAgentOnOwnTask(ada, acme);
        const helper = yield* openAgentOnOwnTask(ada, acme);
        const alone = yield* openAgentOnOwnTask(ada, acme);

        const startedBy = [
          [second.id, manager.id],
          [worker, manager.id],
          [helper, worker],
        ] as const;

        for (const [agentId, startedByAgentId] of startedBy) {
          yield* db.update(agentTable).set({ startedByAgentId }).where(eq(agentTable.id, agentId));
        }

        const amounts = [
          [manager.id, 1],
          [worker, 20],
          [second.id, 300],
          [helper, 4_000],
          [alone, 50_000],
        ] as const;

        for (const [agentId, amount] of amounts) {
          const [agent] = yield* db
            .select({ conversationId: agentTable.conversationId })
            .from(agentTable)
            .where(eq(agentTable.id, agentId));

          assert.ok(agent);
          yield* settledTurn(
            ada,
            agent.conversationId,
            OPUS,
            counts(amount, 0),
            "2026-11-10T00:00:00Z",
          );
        }

        const read = (
          userId: string,
          workspaceId: string,
          managerId: string | null,
          includeAgents = true,
        ) =>
          Effect.gen(function* () {
            const totals = yield* workspaceTokenTotals(
              yield* workspaceDb(userId, workspaceId, WORKSPACE_ROLE.OWNER),
              NOVEMBER.from,
              NOVEMBER.to,
              { member: null, managerId, includeAgents },
              "UTC",
            );

            return new Map(totals.map((row) => [row.inputTokens, row.managerId]));
          });

        expect(yield* read(ada, acme, null)).toEqual(
          new Map([
            [1, manager.id],
            [20, manager.id],
            [300, second.id],
            [4_000, null],
            [50_000, null],
          ]),
        );
        expect(yield* read(ada, acme, manager.id)).toEqual(
          new Map([
            [1, manager.id],
            [20, manager.id],
          ]),
        );
        expect(yield* read(ada, acme, manager.id, false)).toEqual(new Map([[1, manager.id]]));

        for (const includeAgents of [true, false]) {
          expect(yield* read(outsider, elsewhere, manager.id, includeAgents)).toEqual(new Map());
        }
      }),
  );
});
