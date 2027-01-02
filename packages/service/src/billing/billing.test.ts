import assert from "node:assert/strict";
import { it } from "@effect/vitest";
import { Database } from "@repo/database/core/query";
import { memberDb } from "@repo/database/core/scoped-db";
import { agentTable } from "@repo/database/schemas/agent";
import { managerMember } from "@repo/database/schemas/manager-member";
import { turns } from "@repo/database/schemas/storage";
import {
  getTestDB,
  joinManager,
  joinWorkspace,
  openAccount,
  openAgentConversation,
  openAgentOnOwnTask,
  openedPullRequest,
  openManagerAgent,
  openPrivateManager,
  openPrivateTask,
  openTaskAgent,
  openWorkspace,
  WORKSPACE_ROLE,
} from "@repo/database/testing";
import {
  AGENT_KIND,
  AGENT_PAYER,
  type AgentPayer,
  CHECK_SUMMARY,
  PULL_REQUEST_STATE,
} from "@repo/features/agent-wire";
import { AUTOMATION_FIRING } from "@repo/features/automation-wire";
import {
  BILLING_TOKEN_SOURCE,
  type BillingTokensAnswer,
  PRIVATE_WORK,
} from "@repo/features/billing-wire";
import { MODEL_PROVIDER } from "@repo/features/models-wire";
import { TURN_ORIGIN, TURN_STATUS } from "@repo/wire";
import { eq, inArray } from "drizzle-orm";
import { type Context, Effect } from "effect";
import { TestClock } from "effect/testing";
import { expect } from "vitest";
import { HOSTED_REFUSAL } from "../http/http-effect.js";
import { modelCatalogOf } from "../providers/model-catalog.js";
import type { WebServices } from "../runtime.js";
import { hostedFetchAsClient } from "../testing/hosted-client.js";
import {
  billingActivity,
  billingBreakdown,
  billingDailyUsage,
  billingMemberUsage,
  billingSession,
  billingStatus,
  billingTokens,
} from "./billing.js";
import { billingProcedures } from "./billing-procedures.js";

it.layer(getTestDB())("a workspace's billing", (it) => {
  it.effect(
    "answers an admin that billing is off and opens no session, refusing an outsider and a member who is no owner or admin",
    () =>
      Effect.gen(function* () {
        const owner = yield* openAccount;
        const member = yield* openAccount;
        const outsider = yield* openAccount;
        const acme = yield* openWorkspace(owner);
        yield* joinWorkspace(acme, member, WORKSPACE_ROLE.MEMBER);

        assert.deepEqual(yield* billingStatus(yield* memberDb(owner), acme), {
          live: false,
          setUp: false,
          blocked: false,
          usage: [],
          includedMicroUsd: 0,
          owedMicroUsd: 0,
        });

        for (const [caller, refusal] of [
          [owner, HOSTED_REFUSAL.UNAVAILABLE],
          [outsider, HOSTED_REFUSAL.NOT_FOUND],
          [member, HOSTED_REFUSAL.NOT_PERMITTED],
        ] as const) {
          assert.deepEqual(
            yield* Effect.flip(billingSession(yield* memberDb(caller), acme)),
            refusal,
          );
        }

        for (const [caller, refusal] of [
          [outsider, HOSTED_REFUSAL.NOT_FOUND],
          [member, HOSTED_REFUSAL.NOT_PERMITTED],
        ] as const) {
          assert.deepEqual(
            yield* Effect.flip(billingStatus(yield* memberDb(caller), acme)),
            refusal,
          );
        }
      }),
  );

  it.effect("answers a member that nothing is charged, and refuses an outsider", () =>
    Effect.gen(function* () {
      const now = Date.parse("2026-12-03T00:00:00Z");
      yield* TestClock.setTime(now);
      const [owner, outsider] = [yield* openAccount, yield* openAccount];
      const acme = yield* openWorkspace(owner);

      const read = Effect.fnUntraced(function* (userId: string) {
        const reader = yield* memberDb(userId);

        return [
          billingMemberUsage(reader, acme),
          billingDailyUsage(reader, acme, "2026-11"),
          billingBreakdown(reader, acme, "2026-11"),
        ] as const;
      });

      expect(yield* Effect.all(yield* read(owner))).toEqual([
        { live: false, members: [] },
        {
          live: false,
          month: "2026-11",
          months: ["2026-12", "2026-11"],
          generatedAt: now,
          days: [],
        },
        { month: "2026-11", repositories: [], agents: [] },
      ]);

      const [members, daily, breakdown] = yield* read(outsider);

      for (const refused of [
        Effect.asVoid(members),
        Effect.asVoid(daily),
        Effect.asVoid(breakdown),
      ]) {
        expect(yield* Effect.flip(refused)).toEqual(HOSTED_REFUSAL.NOT_FOUND);
      }
    }),
  );

  it.effect(
    "answers a month's or a range's tokens with their list-price estimate, a range held to 90 days, every member's to an owner and a member their own alone",
    () =>
      Effect.gen(function* () {
        yield* TestClock.setTime(Date.parse("2026-11-20T00:00:00Z"));
        const db = yield* Database;
        const [owner, member] = [yield* openAccount, yield* openAccount];
        const acme = yield* openWorkspace(owner);
        yield* joinWorkspace(acme, member, WORKSPACE_ROLE.MEMBER);

        const ranTurn = Effect.fnUntraced(function* (
          userId: string,
          model: string,
          payer: AgentPayer,
        ) {
          const conversationId = yield* openAgentConversation(userId, acme);
          const at = new Date("2026-11-10T00:00:00Z");

          yield* db
            .update(agentTable)
            .set({ createdAt: new Date("2026-10-05T00:00:00Z"), payer })
            .where(eq(agentTable.conversationId, conversationId));

          yield* db.insert(turns).values({
            userId,
            conversationId,
            origin: TURN_ORIGIN.TYPED,
            status: TURN_STATUS.SETTLED,
            model,
            usage: {
              inputTokens: 1_000,
              outputTokens: 100,
              cachedInputTokens: 0,
              reasoningTokens: 0,
            },
            queuedAt: at,
            startedAt: at,
            settledAt: at,
          });
        });

        yield* ranTurn(owner, "anthropic/priced", AGENT_PAYER.CLAUDE_SUBSCRIPTION);
        yield* ranTurn(member, "anthropic/unpriced", AGENT_PAYER.API_KEY);

        const catalog = modelCatalogOf([
          {
            id: "anthropic/priced",
            name: "Priced",
            provider: "anthropic",
            efforts: ["high"],
            pricing: { inputUsd: 0.001, outputUsd: 0.01 },
          },
          { id: "anthropic/unpriced", name: "Unpriced", provider: "anthropic", efforts: ["high"] },
        ]);

        const all = yield* billingTokens(yield* memberDb(owner), acme, {}).pipe(
          Effect.provide(catalog),
        );

        assert.deepEqual(
          new Map(all.rows.map((row) => [row.userId, [row.model, row.listPriceMicroUsd]])),
          new Map([
            [owner, ["anthropic/priced", 2_000_000]],
            [member, ["anthropic/unpriced", null]],
          ]),
        );

        assert.deepEqual(all.plans, [
          {
            userId: owner,
            payer: AGENT_PAYER.CLAUDE_SUBSCRIPTION,
            tokens: 1_100,
            unpricedTokens: 0,
            listPriceMicroUsd: 2_000_000,
          },
        ]);

        assert.deepEqual(
          {
            months: all.months,
            days: new Map(all.days.map((row) => [row.userId, [row.day, row.model, row.tokens]])),
            repositories: all.repositories,
            agents: new Map(
              all.agents.map((row) => [row.userId, row.inputTokens + row.outputTokens]),
            ),
          },
          {
            months: ["2026-11", "2026-10"],
            days: new Map([
              [owner, ["2026-11-10", "anthropic/priced", 1_100]],
              [member, ["2026-11-10", "anthropic/unpriced", 1_100]],
            ]),
            repositories: [
              {
                repository: "acme/api",
                inputTokens: 2_000,
                outputTokens: 200,
                cachedInputTokens: 0,
              },
            ],
            agents: new Map([
              [owner, 1_100],
              [member, 1_100],
            ]),
          },
        );

        const own = yield* billingTokens(yield* memberDb(member), acme, { month: "2026-11" }).pipe(
          Effect.provide(catalog),
        );

        assert.deepEqual(
          own.rows.map((row) => [row.userId, row.inputTokens, row.outputTokens, row.turns]),
          [[member, 1_000, 100, 1]],
        );
        assert.deepEqual(own.plans, []);

        const after = yield* billingTokens(yield* memberDb(owner), acme, {
          from: "2026-11-11",
          to: "2026-11-20",
        }).pipe(Effect.provide(catalog));

        const long = yield* billingTokens(yield* memberDb(owner), acme, {
          from: "2026-01-01",
          to: "2026-11-10",
        }).pipe(Effect.provide(catalog));

        assert.deepEqual(
          [after.rows.length, [long.from, long.to], long.rows.length],
          [0, ["2026-08-13", "2026-11-10"], 2],
        );

        const named = yield* billingTokens(yield* memberDb(owner), acme, { userId: member }).pipe(
          Effect.provide(catalog),
        );

        assert.deepEqual(
          {
            rows: named.rows.map((row) => [row.userId, row.model]),
            days: named.days.map((row) => [row.userId, row.tokens]),
            repositories: named.repositories,
            agents: named.agents.map((row) => row.userId),
          },
          {
            rows: [[member, "anthropic/unpriced"]],
            days: [[member, 1_100]],
            repositories: [
              {
                repository: "acme/api",
                inputTokens: 1_000,
                outputTokens: 100,
                cachedInputTokens: 0,
              },
            ],
            agents: [member],
          },
        );

        const reaching = yield* billingTokens(yield* memberDb(member), acme, {
          userId: owner,
        }).pipe(Effect.provide(catalog));

        assert.deepEqual(
          reaching.rows.map((row) => row.userId),
          [member],
        );

        yield* ranTurn(owner, "gpt-6-astra", AGENT_PAYER.API_KEY);

        const openai = yield* billingTokens(yield* memberDb(owner), acme, {
          provider: MODEL_PROVIDER.OPENAI,
        }).pipe(Effect.provide(catalog));

        expect({
          rows: openai.rows.map((row) => [row.userId, row.model]),
          days: openai.days.map((row) => [row.userId, row.model, row.tokens]),
          repositories: openai.repositories,
          sources: openai.sources?.map((row) => [row.source, row.inputTokens]),
          agents: openai.agents.map((row) => row.userId),
        }).toEqual({
          rows: [[owner, "gpt-6-astra"]],
          days: [[owner, "gpt-6-astra", 1_100]],
          repositories: [
            {
              repository: "acme/api",
              inputTokens: 1_000,
              outputTokens: 100,
              cachedInputTokens: 0,
            },
          ],
          sources: [[BILLING_TOKEN_SOURCE.INTERACTIVE, 1_000]],
          agents: [owner],
        });

        const none = yield* billingTokens(yield* memberDb(owner), acme, {
          userId: member,
          provider: MODEL_PROVIDER.OPENAI,
        }).pipe(Effect.provide(catalog));

        expect({
          rows: none.rows,
          days: none.days,
          repositories: none.repositories,
          sources: none.sources,
          agents: none.agents,
        }).toEqual({
          rows: [],
          days: [],
          repositories: [],
          sources: [],
          agents: [],
        });
      }),
  );

  it.effect(
    "aggregates tokens by source (interactive, manager, automation) and respects the person filter",
    () =>
      Effect.gen(function* () {
        yield* TestClock.setTime(Date.parse("2026-11-20T00:00:00Z"));
        const db = yield* Database;
        const [owner, member] = [yield* openAccount, yield* openAccount];
        const acme = yield* openWorkspace(owner);
        yield* joinWorkspace(acme, member, WORKSPACE_ROLE.MEMBER);

        const record = Effect.fnUntraced(function* (
          userId: string,
          inputTokens: number,
          patch: Partial<typeof agentTable.$inferInsert> = {},
        ) {
          const conversationId = yield* openAgentConversation(userId, acme);
          const at = new Date("2026-11-10T00:00:00Z");

          if (Object.keys(patch).length > 0) {
            yield* db
              .update(agentTable)
              .set(patch)
              .where(eq(agentTable.conversationId, conversationId));
          }

          yield* db.insert(turns).values({
            userId,
            conversationId,
            origin: TURN_ORIGIN.TYPED,
            status: TURN_STATUS.SETTLED,
            model: "anthropic/priced",
            usage: { inputTokens, outputTokens: 100, cachedInputTokens: 0, reasoningTokens: 0 },
            queuedAt: at,
            startedAt: at,
            settledAt: at,
          });
        });

        yield* record(owner, 4_000);
        yield* record(owner, 2_000, { kind: AGENT_KIND.MANAGER });
        yield* record(member, 1_000, {
          automationOrigin: {
            name: "Nightly check",
            firing: { kind: AUTOMATION_FIRING.SCHEDULE, dueAt: Date.parse("2026-11-10T00:00:00Z") },
            prompt: "Run checks",
          },
        });

        const catalog = modelCatalogOf([]);

        const all = yield* billingTokens(yield* memberDb(owner), acme, {}).pipe(
          Effect.provide(catalog),
        );

        expect(all.sources).toEqual([
          {
            source: BILLING_TOKEN_SOURCE.INTERACTIVE,
            agents: 1,
            turns: 1,
            inputTokens: 4_000,
            outputTokens: 100,
            cachedInputTokens: 0,
          },
          {
            source: BILLING_TOKEN_SOURCE.MANAGER,
            agents: 1,
            turns: 1,
            inputTokens: 2_000,
            outputTokens: 100,
            cachedInputTokens: 0,
          },
          {
            source: BILLING_TOKEN_SOURCE.AUTOMATION,
            agents: 1,
            turns: 1,
            inputTokens: 1_000,
            outputTokens: 100,
            cachedInputTokens: 0,
          },
        ]);

        const filtered = yield* billingTokens(yield* memberDb(owner), acme, {
          userId: member,
        }).pipe(Effect.provide(catalog));

        expect(filtered.sources).toEqual([
          {
            source: BILLING_TOKEN_SOURCE.AUTOMATION,
            agents: 1,
            turns: 1,
            inputTokens: 1_000,
            outputTokens: 100,
            cachedInputTokens: 0,
          },
        ]);
      }),
  );

  it.effect(
    "cuts Usage days at the reader's midnight across a clock change, in UTC where no zone or no real one is sent",
    () =>
      Effect.gen(function* () {
        yield* TestClock.setTime(Date.parse("2026-11-02T04:30:00Z"));
        const db = yield* Database;
        const owner = yield* openAccount;
        const acme = yield* openWorkspace(owner);
        const conversationId = yield* openAgentConversation(owner, acme);

        yield* db
          .update(agentTable)
          .set({ createdAt: new Date("2026-11-01T03:59:00Z") })
          .where(eq(agentTable.conversationId, conversationId));

        const amounts = [
          ["2026-10-31T03:59:00Z", 1],
          ["2026-10-31T04:00:00Z", 2],
          ["2026-11-01T03:59:00Z", 4],
          ["2026-11-01T04:00:00Z", 8],
          ["2026-11-02T04:59:00Z", 16],
          ["2026-11-02T05:00:00Z", 32],
        ] as const;

        for (const [instant, amount] of amounts) {
          const at = new Date(instant);

          yield* db.insert(turns).values({
            userId: owner,
            conversationId,
            origin: TURN_ORIGIN.TYPED,
            status: TURN_STATUS.SETTLED,
            model: "anthropic/priced",
            usage: {
              inputTokens: amount,
              outputTokens: 0,
              cachedInputTokens: 0,
              reasoningTokens: 0,
            },
            queuedAt: at,
            startedAt: at,
            settledAt: at,
          });
        }

        const reader = yield* memberDb(owner);

        const read = Effect.fnUntraced(function* (timeZone?: string) {
          const asked = {
            from: "2026-10-31",
            to: "2026-11-01",
            ...(timeZone === undefined ? undefined : { timeZone }),
          };

          const tokens = yield* billingTokens(reader, acme, asked).pipe(
            Effect.provide(modelCatalogOf([])),
          );

          const activity = yield* billingActivity(reader, acme, asked);

          return {
            tokens: new Map(tokens.days.map((row) => [row.day, row.tokens])),
            today: activity.calendar.at(-1)?.day,
            started: activity.calendar.filter((row) => row.agentsStarted > 0).map((row) => row.day),
          };
        });

        const newYork = new Map([
          ["2026-10-31", 2 + 4],
          ["2026-11-01", 8 + 16],
        ]);

        expect(yield* read("America/New_York")).toEqual({
          tokens: newYork,
          today: "2026-11-01",
          started: ["2026-10-31"],
        });

        const utc = new Map([
          ["2026-10-31", 1 + 2],
          ["2026-11-01", 4 + 8],
        ]);

        for (const zone of [undefined, "UTC", "Mars/Olympus", "+05:00"]) {
          expect(yield* read(zone)).toEqual({
            tokens: utc,
            today: "2026-11-02",
            started: ["2026-11-01"],
          });
        }
      }),
  );

  it.effect(
    "answers a month's work, a pull request two members' agents share counted once in all, and a member their own alone",
    () =>
      Effect.gen(function* () {
        yield* TestClock.setTime(Date.parse("2026-12-03T00:00:00Z"));
        const [owner, member] = [yield* openAccount, yield* openAccount];
        const acme = yield* openWorkspace(owner);
        yield* joinWorkspace(acme, member, WORKSPACE_ROLE.MEMBER);
        const owners = yield* openAgentOnOwnTask(owner, acme);
        const members = yield* openAgentOnOwnTask(member, acme);
        const ownersSecond = yield* openAgentOnOwnTask(owner, acme);
        const db = yield* Database;

        yield* db
          .update(agentTable)
          .set({ createdAt: new Date("2026-12-01T00:00:00Z") })
          .where(inArray(agentTable.id, [owners, members, ownersSecond]));

        const merged = {
          number: 7,
          title: "Expire stale invitations",
          url: "https://github.com/acme/api/pull/7",
          state: PULL_REQUEST_STATE.MERGED,
          checks: CHECK_SUMMARY.NONE,
          additions: 1,
          deletions: 1,
          changedFiles: 1,
          mergedAt: Date.parse("2026-12-02T00:00:00Z"),
        };

        yield* openedPullRequest(owner, owners, merged);
        yield* openedPullRequest(member, members, merged);
        yield* openedPullRequest(owner, ownersSecond, merged, "Acme/API");

        const all = yield* billingActivity(yield* memberDb(owner), acme, {});

        assert.deepEqual(
          {
            agentsStarted: all.agentsStarted,
            pullRequestsMerged: all.pullRequestsMerged,
            members: new Map(all.members.map((row) => [row.userId, row.pullRequestsMerged])),
            repositories: all.repositories,
          },
          {
            agentsStarted: 3,
            pullRequestsMerged: 1,
            members: new Map([
              [owner, 1],
              [member, 1],
            ]),
            repositories: [{ repository: "acme/api", agentsStarted: 3, pullRequestsMerged: 1 }],
          },
        );

        const startedOn = (calendar: typeof all.calendar) =>
          calendar
            .filter((row) => row.agentsStarted > 0)
            .map((row) => [row.day, row.agentsStarted]);

        assert.deepEqual(
          [all.calendar.length, all.calendar.at(-1)?.day, startedOn(all.calendar)],
          [371, "2026-12-03", [["2026-12-01", 3]]],
        );

        const own = yield* billingActivity(yield* memberDb(member), acme, { month: "2026-12" });

        assert.deepEqual(
          own.members.map((row) => [row.userId, row.agentsStarted, row.pullRequestsMerged]),
          [[member, 1, 1]],
        );
        assert.deepEqual(startedOn(own.calendar), [["2026-12-01", 1]]);

        const named = yield* billingActivity(yield* memberDb(owner), acme, { userId: member });

        assert.deepEqual(
          [named.agentsStarted, startedOn(named.calendar)],
          [1, [["2026-12-01", 1]]],
        );

        const reaching = yield* billingActivity(yield* memberDb(member), acme, { userId: owner });

        assert.deepEqual(
          reaching.members.map((row) => row.userId),
          [member],
        );
        assert.deepEqual(startedOn(reaching.calendar), [["2026-12-01", 1]]);
      }),
  );

  it.effect(
    "shows a private manager's usage to its members in full, and to anyone else as one Private work row under who pays",
    () =>
      Effect.gen(function* () {
        yield* TestClock.setTime(Date.parse("2026-11-20T00:00:00Z"));
        const db = yield* Database;
        const at = new Date("2026-11-10T00:00:00Z");
        const [admin, owner, joined] = [yield* openAccount, yield* openAccount, yield* openAccount];
        const stranger = yield* openAccount;
        const acme = yield* openWorkspace(admin);
        const elsewhere = yield* openWorkspace(stranger);
        yield* joinWorkspace(acme, owner, WORKSPACE_ROLE.MEMBER);
        yield* joinWorkspace(acme, joined, WORKSPACE_ROLE.ADMIN);

        const manager = yield* openPrivateManager(owner, acme);
        yield* joinManager(manager.id, joined);
        const task = yield* openPrivateTask(owner, acme, manager.id, "Acquire Globex");
        const first = yield* openTaskAgent(owner, acme, task.id);
        const second = yield* openTaskAgent(owner, acme, task.id);
        const joineds = yield* openTaskAgent(joined, acme, task.id);
        const open = yield* openAgentOnOwnTask(owner, acme);

        const ran = Effect.fnUntraced(function* (
          agentId: string,
          userId: string,
          title: string,
          repository: string | undefined,
          size: number,
        ) {
          const [agent] = yield* db
            .update(agentTable)
            .set({ title, createdAt: at })
            .where(eq(agentTable.id, agentId))
            .returning({ conversationId: agentTable.conversationId });

          assert.ok(agent);

          if (repository !== undefined) {
            yield* db.update(agentTable).set({ repository }).where(eq(agentTable.id, agentId));
          }

          yield* db.insert(turns).values({
            userId,
            conversationId: agent.conversationId,
            origin: TURN_ORIGIN.TYPED,
            status: TURN_STATUS.SETTLED,
            model: "anthropic/priced",
            usage: {
              inputTokens: size,
              outputTokens: 0,
              cachedInputTokens: 0,
              reasoningTokens: 0,
            },
            queuedAt: at,
            startedAt: at,
            settledAt: at,
          });
        });

        yield* ran(manager.id, owner, "Secret manager", undefined, 1);
        yield* ran(first, owner, "Secret first", "acme/secret-one", 20);
        yield* ran(second, owner, "Secret second", "acme/secret-two", 300);
        yield* ran(joineds, joined, "Secret third", "acme/secret-one", 4_000);
        yield* ran(open, owner, "Open agent", "acme/api", 50_000);

        const merged = {
          title: "Secret pull request",
          url: "https://github.com/acme/api/pull/7",
          state: PULL_REQUEST_STATE.MERGED,
          checks: CHECK_SUMMARY.NONE,
          additions: 1,
          deletions: 1,
          changedFiles: 1,
          mergedAt: at.getTime(),
        };

        yield* openedPullRequest(owner, first, { ...merged, number: 7 }, "acme/secret-one");
        yield* openedPullRequest(owner, first, { ...merged, number: 8 }, "acme/api");
        yield* openedPullRequest(owner, open, { ...merged, number: 8 }, "acme/api");

        const readBy = Effect.fnUntraced(function* (userId: string) {
          const reader = yield* memberDb(userId);
          const month = { month: "2026-11" };

          return {
            tokens: yield* billingTokens(reader, acme, month).pipe(
              Effect.provide(modelCatalogOf([])),
            ),
            activity: yield* billingActivity(reader, acme, month),
          };
        });

        const full = yield* readBy(joined);
        const outside = yield* readBy(admin);

        expect(full.tokens.agents.map((row) => [row.agentId, row.title])).toEqual([
          [open, "Open agent"],
          [joineds, "Secret third"],
          [second, "Secret second"],
          [first, "Secret first"],
          [manager.id, "Secret manager"],
        ]);

        for (const { repositories } of [full.tokens, full.activity]) {
          expect(repositories.map((row) => row.repository)).toEqual(
            expect.arrayContaining(["acme/api", "acme/secret-one", "acme/secret-two"]),
          );
        }

        const rolledUp = (userId: string) => ({
          agentId: `private-work:${userId}`,
          title: PRIVATE_WORK,
          repository: null,
          privateWork: true,
          userId,
        });

        const counts = { outputTokens: 0, cachedInputTokens: 0 };
        expect(outside.tokens.agents).toEqual([
          expect.objectContaining({ agentId: open, title: "Open agent", inputTokens: 50_000 }),
          { ...rolledUp(joined), inputTokens: 4_000, ...counts },
          { ...rolledUp(owner), inputTokens: 321, ...counts },
        ]);
        expect(outside.tokens.repositories).toEqual([
          { repository: "acme/api", inputTokens: 50_000, ...counts },
          { repository: PRIVATE_WORK, privateWork: true, inputTokens: 4_321, ...counts },
        ]);
        expect(new Set(outside.activity.repositories)).toEqual(
          new Set([
            { repository: "acme/api", agentsStarted: 1, pullRequestsMerged: 1 },
            {
              repository: PRIVATE_WORK,
              privateWork: true,
              agentsStarted: 3,
              pullRequestsMerged: 1,
            },
          ]),
        );

        const totalsOf = ({ tokens, activity }: typeof full) => ({
          rows: new Set(tokens.rows),
          days: new Set(tokens.days),
          sources: tokens.sources,
          plans: tokens.plans,
          members: new Set(activity.members),
          agentsStarted: activity.agentsStarted,
          pullRequestsMerged: activity.pullRequestsMerged,
        });

        expect(totalsOf(outside)).toEqual(totalsOf(full));

        const sent = JSON.stringify(outside);

        for (const hidden of [manager.id, task.id, first, second, joineds, "ecret", "Globex"]) {
          expect(sent).not.toContain(hidden);
        }

        const removed = yield* memberDb(joined);
        yield* db.delete(managerMember).where(eq(managerMember.userId, joined));

        const { agents } = yield* billingTokens(removed, acme, { month: "2026-11" }).pipe(
          Effect.provide(modelCatalogOf([])),
        );

        expect(agents).toEqual(outside.tokens.agents);

        const foreign = yield* memberDb(stranger);

        for (const refused of [
          Effect.asVoid(billingActivity(foreign, acme, {})),
          Effect.asVoid(billingTokens(foreign, acme, {})).pipe(Effect.provide(modelCatalogOf([]))),
        ]) {
          expect(yield* Effect.flip(refused)).toEqual(HOSTED_REFUSAL.NOT_FOUND);
        }

        const own = yield* billingTokens(foreign, elsewhere, { month: "2026-11" }).pipe(
          Effect.provide(modelCatalogOf([])),
        );

        expect([own.agents, own.repositories]).toEqual([[], []]);
      }),
  );

  it.effect(
    "rolls a manager's own and its agents' usage up under it, narrows to one manager or its own turns, and gives away none the reader cannot open",
    () =>
      Effect.gen(function* () {
        yield* TestClock.setTime(Date.parse("2026-11-20T00:00:00Z"));
        const db = yield* Database;
        const at = new Date("2026-11-10T00:00:00Z");

        const [admin, owner, stranger] = [
          yield* openAccount,
          yield* openAccount,
          yield* openAccount,
        ];

        const acme = yield* openWorkspace(admin);
        const elsewhere = yield* openWorkspace(stranger);
        yield* joinWorkspace(acme, owner, WORKSPACE_ROLE.MEMBER);

        const open = yield* openManagerAgent(admin, acme);
        const secret = yield* openPrivateManager(owner, acme);
        const secretTask = yield* openPrivateTask(owner, acme, secret.id, "Acquire Globex");
        const priced = yield* openAgentOnOwnTask(admin, acme);
        const unpriced = yield* openAgentOnOwnTask(owner, acme);
        const hiddenWorker = yield* openTaskAgent(owner, acme, secretTask.id);
        const secretsWorker = yield* openAgentOnOwnTask(owner, acme);
        const alone = yield* openAgentOnOwnTask(admin, acme);

        const ran = Effect.fnUntraced(function* (
          agentId: string,
          userId: string,
          model: string,
          inputTokens: number,
          startedByAgentId: string | null = null,
        ) {
          const [agent] = yield* db
            .update(agentTable)
            .set({ title: `Agent ${inputTokens}`, createdAt: at, startedByAgentId })
            .where(eq(agentTable.id, agentId))
            .returning({ conversationId: agentTable.conversationId });

          assert.ok(agent);
          yield* db.insert(turns).values({
            userId,
            conversationId: agent.conversationId,
            origin: TURN_ORIGIN.TYPED,
            status: TURN_STATUS.SETTLED,
            model,
            usage: { inputTokens, outputTokens: 0, cachedInputTokens: 0, reasoningTokens: 0 },
            queuedAt: at,
            startedAt: at,
            settledAt: at,
          });
        });

        yield* ran(open.id, admin, "anthropic/priced", 1);
        yield* ran(priced, admin, "anthropic/priced", 20, open.id);
        yield* ran(unpriced, owner, "anthropic/unpriced", 300, open.id);
        yield* ran(hiddenWorker, owner, "anthropic/priced", 4_000, open.id);
        yield* ran(secret.id, owner, "anthropic/priced", 50_000);
        yield* ran(secretsWorker, owner, "anthropic/priced", 600_000, secret.id);
        yield* ran(alone, admin, "anthropic/priced", 7_000_000);

        const catalog = modelCatalogOf([
          {
            id: "anthropic/priced",
            name: "Priced",
            provider: "anthropic",
            efforts: ["high"],
            pricing: { inputUsd: 0.001, outputUsd: 0.01 },
          },
        ]);

        const tokensFor = Effect.fnUntraced(function* (
          userId: string,
          workspaceId: string,
          managerAgentId?: string,
          includeAgents?: boolean,
        ) {
          return yield* billingTokens(yield* memberDb(userId), workspaceId, {
            ...(managerAgentId === undefined ? undefined : { managerAgentId }),
            ...(includeAgents === undefined ? undefined : { includeAgents }),
          }).pipe(Effect.provide(catalog));
        });

        const counts = { outputTokens: 0, cachedInputTokens: 0 };

        const opens = {
          agentId: open.id,
          title: "Agent 1",
          userId: admin,
          agents: 3,
          inputTokens: 321,
          ...counts,
          unpricedTokens: 300,
          listPriceMicroUsd: 21_000,
        };

        const adminSees = yield* tokensFor(admin, acme);

        expect(adminSees.managers).toEqual([
          {
            agentId: `private-work:${owner}`,
            title: PRIVATE_WORK,
            privateWork: true,
            userId: owner,
            agents: 3,
            inputTokens: 654_000,
            ...counts,
            unpricedTokens: 0,
            listPriceMicroUsd: 654_000_000,
          },
          opens,
        ]);
        expect(JSON.stringify(adminSees)).not.toContain(secret.id);
        expect(JSON.stringify(adminSees)).not.toContain(hiddenWorker);

        const narrowed = yield* tokensFor(admin, acme, open.id);
        expect(narrowed.managers).toEqual([opens]);
        expect(new Set(narrowed.agents.map((row) => row.agentId))).toEqual(
          new Set([open.id, priced, unpriced]),
        );
        expect(narrowed.rows.reduce((sum, row) => sum + row.inputTokens, 0)).toBe(321);

        expect(
          (yield* tokensFor(owner, acme)).managers?.map((row) => [row.agentId, row.inputTokens]),
        ).toEqual([
          [secret.id, 650_000],
          [open.id, 4_300],
        ]);

        expect(yield* tokensFor(admin, acme, undefined, true)).toEqual(adminSees);
        expect(yield* tokensFor(admin, acme, open.id, true)).toEqual(narrowed);

        const itself = {
          ...opens,
          agents: 1,
          inputTokens: 1,
          unpricedTokens: 0,
          listPriceMicroUsd: 1_000,
        };

        const adminSeesChats = yield* tokensFor(admin, acme, undefined, false);

        expect(
          adminSeesChats.managers?.map((row) => [row.agentId, row.agents, row.inputTokens]),
        ).toEqual([
          [`private-work:${owner}`, 1, 50_000],
          [open.id, 1, 1],
        ]);
        expect(adminSeesChats.rows).toEqual(adminSees.rows);

        const chat = yield* tokensFor(admin, acme, open.id, false);
        expect(chat.managers).toEqual([itself]);
        expect(chat.agents.map((row) => row.agentId)).toEqual([open.id]);
        expect(chat.rows.reduce((sum, row) => sum + row.inputTokens, 0)).toBe(1);

        for (const [asked, started] of [
          [{}, 2],
          [{ includeAgents: true }, 2],
          [{ includeAgents: false }, 0],
        ] as const) {
          const activity = yield* billingActivity(yield* memberDb(admin), acme, {
            managerAgentId: open.id,
            ...asked,
          });

          expect([
            activity.agentsStarted,
            activity.calendar.reduce((sum, row) => sum + row.agentsStarted, 0),
          ]).toEqual([started, started]);
        }

        for (const [reader, workspaceId, managerAgentId] of [
          [admin, acme, secret.id],
          [stranger, acme, open.id],
          [stranger, elsewhere, open.id],
        ] as const) {
          for (const includeAgents of [true, false]) {
            expect(
              yield* Effect.flip(tokensFor(reader, workspaceId, managerAgentId, includeAgents)),
            ).toEqual(HOSTED_REFUSAL.NOT_FOUND);
            expect(
              yield* Effect.flip(
                billingActivity(yield* memberDb(reader), workspaceId, {
                  managerAgentId,
                  includeAgents,
                }),
              ),
            ).toEqual(HOSTED_REFUSAL.NOT_FOUND);
          }
        }

        expect((yield* tokensFor(stranger, elsewhere)).managers).toEqual([]);

        // SAFETY: the billing reads yield the database, the clock and the model catalog alone, which the test's own context holds.
        const services = (yield* Effect.context<never>().pipe(
          Effect.provide(catalog),
        )) as Context.Context<WebServices>;

        const handle = hostedFetchAsClient({
          billing: billingProcedures({ resolveUserId: () => Effect.succeedSome(admin) }),
        });

        for (const [query, status, inputTokens] of [
          ["", 200, 321],
          ["&includeAgents=true", 200, 321],
          ["&includeAgents=false", 200, 1],
          ["&includeAgents=no", 400, undefined],
        ] as const) {
          const url = `https://app.test/api/workspaces/billing/tokens?workspaceId=${acme}&managerAgentId=${open.id}${query}`;
          const response = yield* Effect.promise(() => handle(new Request(url), services));
          expect(response.status).toBe(status);

          if (inputTokens === undefined) continue;

          // SAFETY: the route answers what its contract declares, which the test compares.
          const body = (yield* Effect.promise(() => response.json())) as BillingTokensAnswer;
          expect(body.managers?.map((row) => row.inputTokens)).toEqual([inputTokens]);
        }
      }),
  );
});
