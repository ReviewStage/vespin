import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { it } from "@effect/vitest";
import { Database } from "@repo/database/core/query";
import { memberDb } from "@repo/database/core/scoped-db";
import { recordSandboxOwner } from "@repo/database/models/sandbox-owners";
import { recordUsageCharges, type UsageCharge } from "@repo/database/models/usage-charges";
import {
  recordMetronomeCustomer,
  recordStripeCustomer,
} from "@repo/database/models/workspace-billing";
import { agentTable } from "@repo/database/schemas/agent";
import { turns } from "@repo/database/schemas/storage";
import {
  getTestDB,
  joinWorkspace,
  madeManagerInPlace,
  openAccount,
  openAgentConversation,
  openAgentOnOwnTask,
  openedPullRequest,
  openPrivateManager,
  openPrivateTask,
  openTaskAgent,
  openWorkspace,
  WORKSPACE_ROLE,
} from "@repo/database/testing";
import { USAGE_KIND } from "@repo/database/usage-vocabulary";
import {
  AGENT_KIND,
  AGENT_PAYER,
  type AgentPayer,
  CHECK_SUMMARY,
  PULL_REQUEST_STATE,
} from "@repo/features/agent-wire";
import { AUTOMATION_FIRING } from "@repo/features/automation-wire";
import { BILLING_TOKEN_SOURCE } from "@repo/features/billing-wire";
import { MODEL_PROVIDER } from "@repo/features/models-wire";
import { TURN_ORIGIN, TURN_STATUS } from "@repo/wire";
import { fakeHttpClientLayer } from "@repo/wire/testing";
import { eq, inArray } from "drizzle-orm";
import { Effect, Layer, Redacted } from "effect";
import { TestClock } from "effect/testing";
import { expect } from "vitest";
import { HostedEnvironment } from "../environment.js";
import { HOSTED_REFUSAL } from "../http/http-effect.js";
import { modelCatalogOf } from "../providers/model-catalog.js";
import { noHostedEnvironment } from "../testing/hosted-environment.js";
import {
  billingActivity,
  billingBreakdown,
  billingDailyUsage,
  billingMemberUsage,
  billingPortal,
  billingSetup,
  billingStatus,
  billingTokens,
} from "./billing.js";
import { BillingEnvironment, type BillingEnvironmentValues } from "./billing-environment.js";

const ORIGIN = "https://vespin.test";

const HOSTED = Layer.succeed(HostedEnvironment, {
  ...noHostedEnvironment,
  deploymentOrigin: ORIGIN,
});

interface SentToStripe {
  readonly path: string;
  readonly form: URLSearchParams;
}

function stripe() {
  const sent: SentToStripe[] = [];

  const layer = fakeHttpClientLayer((url, init) => {
    const path = new URL(url).pathname;
    sent.push({ path, form: new URLSearchParams(String(init.body)) });

    return new Response(JSON.stringify({ url: `https://stripe.test${path}` }), { status: 200 });
  });

  return { layer, sent };
}

function environment(live: boolean): Layer.Layer<BillingEnvironment> {
  const values: BillingEnvironmentValues = {
    live,
    metronome: undefined,
    metronomeWebhookSecret: undefined,
    stripeSecretKey: Redacted.make("stripe-test-key"),
    stripeWebhookSecret: undefined,
    exemptWorkspaceId: undefined,
  };

  return Layer.succeed(BillingEnvironment, values);
}

function sessionCharge(
  organizationId: string,
  userId: string | null,
  amountMicroUsd: number,
): UsageCharge {
  return {
    organizationId,
    userId,
    kind: USAGE_KIND.SANDBOX_SESSION,
    sourceId: `sbx_${randomUUID()}`,
    figures: {
      sandboxName: `agent-sandbox-${randomUUID()}`,
      status: "stopped",
      region: "iad1",
      vcpus: 4,
      memoryMb: 8192,
      startedAt: null,
      stoppedAt: null,
      durationMs: 60_000,
      billedMinutes: 1,
      activeCpuMs: null,
      ingressBytes: null,
      egressBytes: null,
      cpuMicroUsdPerHour: 128_000,
      memoryMicroUsdPerGbHour: 21_200,
      transferMicroUsdPerGb: 150_000,
    },
    amountMicroUsd,
    occurredAt: new Date("2026-11-15T12:00:00Z"),
  };
}

it.layer(getTestDB())("a workspace's billing", (it) => {
  it.effect(
    "opens Checkout in setup mode, and once set up opens the Portal on the workspace's customer",
    () =>
      Effect.gen(function* () {
        const owner = yield* openAccount;
        const acme = yield* openWorkspace(owner);
        const fake = stripe();
        const services = Layer.mergeAll(fake.layer, environment(true), HOSTED);

        assert.deepEqual(
          yield* billingPortal(yield* memberDb(owner), acme).pipe(
            Effect.provide(services),
            Effect.flip,
          ),
          HOSTED_REFUSAL.NOT_FOUND,
        );
        assert.deepEqual(
          yield* billingSetup(yield* memberDb(owner), acme).pipe(Effect.provide(services)),
          {
            url: "https://stripe.test/v1/checkout/sessions",
          },
        );
        assert.deepEqual(Object.fromEntries(fake.sent[0]?.form ?? []), {
          mode: "setup",
          currency: "usd",
          client_reference_id: acme,
          success_url: `${ORIGIN}/app`,
          cancel_url: `${ORIGIN}/app`,
          customer_creation: "always",
        });

        const customer = `cus_${randomUUID()}`;
        yield* recordMetronomeCustomer(acme, `customer-${acme}`);
        yield* recordStripeCustomer(acme, customer);

        assert.equal(
          (yield* billingStatus(yield* memberDb(owner), acme).pipe(Effect.provide(services))).setUp,
          true,
        );
        yield* billingSetup(yield* memberDb(owner), acme).pipe(Effect.provide(services));
        assert.equal(fake.sent[1]?.form.get("customer"), customer);
        assert.deepEqual(
          yield* billingPortal(yield* memberDb(owner), acme).pipe(Effect.provide(services)),
          {
            url: "https://stripe.test/v1/billing_portal/sessions",
          },
        );
        assert.deepEqual(Object.fromEntries(fake.sent[2]?.form ?? []), {
          customer,
          return_url: `${ORIGIN}/app`,
        });
      }),
  );

  it.effect("refuses an outsider and a member who is no owner or admin, and calls no Stripe", () =>
    Effect.gen(function* () {
      const owner = yield* openAccount;
      const member = yield* openAccount;
      const outsider = yield* openAccount;
      const acme = yield* openWorkspace(owner);
      yield* joinWorkspace(acme, member, WORKSPACE_ROLE.MEMBER);
      yield* recordMetronomeCustomer(acme, `customer-${acme}`);
      yield* recordStripeCustomer(acme, `cus_${randomUUID()}`);
      const fake = stripe();
      const services = Layer.mergeAll(fake.layer, environment(true), HOSTED);

      for (const [caller, refusal] of [
        [outsider, HOSTED_REFUSAL.NOT_FOUND],
        [member, HOSTED_REFUSAL.NOT_PERMITTED],
      ] as const) {
        assert.deepEqual(
          yield* billingStatus(yield* memberDb(caller), acme).pipe(
            Effect.provide(services),
            Effect.flip,
          ),
          refusal,
        );
        assert.deepEqual(
          yield* billingSetup(yield* memberDb(caller), acme).pipe(
            Effect.provide(services),
            Effect.flip,
          ),
          refusal,
        );
        assert.deepEqual(
          yield* billingPortal(yield* memberDb(caller), acme).pipe(
            Effect.provide(services),
            Effect.flip,
          ),
          refusal,
        );
      }

      assert.deepEqual(fake.sent, []);
    }),
  );

  it.effect(
    "answers an owner every member's usage, summing to the status's total, and a member their own alone",
    () =>
      Effect.gen(function* () {
        yield* TestClock.setTime(Date.parse("2026-11-20T00:00:00Z"));

        const [owner, member, outsider] = [
          yield* openAccount,
          yield* openAccount,
          yield* openAccount,
        ];

        const acme = yield* openWorkspace(owner);
        yield* joinWorkspace(acme, member, WORKSPACE_ROLE.MEMBER);

        yield* recordUsageCharges([
          sessionCharge(acme, owner, 1_000_000),
          sessionCharge(acme, member, 250_000),
          sessionCharge(acme, member, 50_000),
          sessionCharge(acme, null, 7_000),
        ]);

        const services = environment(true);

        const owners = yield* billingMemberUsage(yield* memberDb(owner), acme).pipe(
          Effect.provide(services),
        );

        assert.deepEqual(
          new Map(owners.members.map((row) => [row.userId, row.amountMicroUsd])),
          new Map([
            [owner, 1_000_000],
            [member, 300_000],
            [null, 7_000],
          ]),
        );

        const status = yield* billingStatus(yield* memberDb(owner), acme).pipe(
          Effect.provide(services),
        );

        assert.equal(
          owners.members.reduce((sum, row) => sum + row.amountMicroUsd, 0),
          status.usage.reduce((sum, row) => sum + row.amountMicroUsd, 0),
        );

        assert.deepEqual(
          yield* billingMemberUsage(yield* memberDb(member), acme).pipe(Effect.provide(services)),
          {
            live: true,
            members: [{ userId: member, amountMicroUsd: 300_000 }],
          },
        );

        assert.deepEqual(
          yield* billingMemberUsage(yield* memberDb(outsider), acme).pipe(
            Effect.provide(services),
            Effect.flip,
          ),
          HOSTED_REFUSAL.NOT_FOUND,
        );
      }),
  );

  it.effect(
    "answers a month's usage by day, every member's to an owner and a member their own alone, offering this month though it holds none",
    () =>
      Effect.gen(function* () {
        yield* TestClock.setTime(Date.parse("2026-12-03T00:00:00Z"));

        const [owner, member] = [yield* openAccount, yield* openAccount];
        const acme = yield* openWorkspace(owner);
        yield* joinWorkspace(acme, member, WORKSPACE_ROLE.MEMBER);

        yield* recordUsageCharges([
          sessionCharge(acme, owner, 1_000_000),
          { ...sessionCharge(acme, member, 250_000), occurredAt: new Date("2026-10-02T00:00:00Z") },
          sessionCharge(acme, member, 50_000),
        ]);

        const services = environment(true);

        const owners = yield* billingDailyUsage(yield* memberDb(owner), acme, "2026-11").pipe(
          Effect.provide(services),
        );

        assert.deepEqual(
          new Map(owners.days.map((row) => [row.userId, [row.day, row.amountMicroUsd]])),
          new Map([
            [owner, ["2026-11-15", 1_000_000]],
            [member, ["2026-11-15", 50_000]],
          ]),
        );
        assert.deepEqual(owners.months, ["2026-12", "2026-11", "2026-10"]);

        const members = yield* billingDailyUsage(yield* memberDb(member), acme, undefined).pipe(
          Effect.provide(services),
        );

        assert.deepEqual(
          { month: members.month, months: members.months, days: members.days },
          { month: "2026-12", months: ["2026-12", "2026-11", "2026-10"], days: [] },
        );

        const november = yield* billingDailyUsage(yield* memberDb(member), acme, "2026-11").pipe(
          Effect.provide(services),
        );

        assert.deepEqual(november.days, [
          { day: "2026-11-15", userId: member, amountMicroUsd: 50_000 },
        ]);
      }),
  );

  it.effect(
    "answers a month's usage by repository and agent, every member's to an owner and a member their own alone",
    () =>
      Effect.gen(function* () {
        yield* TestClock.setTime(Date.parse("2026-11-20T00:00:00Z"));

        const [owner, member] = [yield* openAccount, yield* openAccount];
        const acme = yield* openWorkspace(owner);
        yield* joinWorkspace(acme, member, WORKSPACE_ROLE.MEMBER);

        const ranAgent = Effect.fnUntraced(function* (userId: string, amountMicroUsd: number) {
          const agentId = yield* openAgentOnOwnTask(userId, acme);
          const charge = sessionCharge(acme, userId, amountMicroUsd);

          yield* recordSandboxOwner({
            sandboxName: charge.figures.sandboxName,
            organizationId: acme,
            agentId,
            userId,
            createdAt: charge.occurredAt,
          });
          yield* recordUsageCharges([charge]);

          return agentId;
        });

        const owners = yield* ranAgent(owner, 1_000_000);
        const members = yield* ranAgent(member, 250_000);

        const all = yield* billingBreakdown(yield* memberDb(owner), acme, undefined);

        assert.deepEqual(
          all.agents.map((row) => row.agentId),
          [owners, members],
        );
        assert.deepEqual(
          all.repositories.map((row) => [row.repository, row.amountMicroUsd]),
          [["acme/api", 1_250_000]],
        );

        const own = yield* billingBreakdown(yield* memberDb(member), acme, "2026-11");

        assert.deepEqual(
          own.agents.map((row) => row.agentId),
          [members],
        );
        assert.deepEqual(
          own.repositories.map((row) => [row.repository, row.amountMicroUsd]),
          [["acme/api", 250_000]],
        );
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
    "returns daily sandbox billed minutes by source within the requested range and enforces member isolation",
    () =>
      Effect.gen(function* () {
        yield* TestClock.setTime(Date.parse("2026-11-20T00:00:00Z"));
        const [owner, member] = [yield* openAccount, yield* openAccount];
        const acme = yield* openWorkspace(owner);
        yield* joinWorkspace(acme, member, WORKSPACE_ROLE.MEMBER);

        const managerAgent = yield* openAgentOnOwnTask(owner, acme);
        const memberAgent = yield* openAgentOnOwnTask(member, acme);

        yield* madeManagerInPlace(managerAgent);

        const recordSandbox = Effect.fnUntraced(function* (
          userId: string,
          agentId: string,
          billedMinutes: number,
          occurredAt: string,
        ) {
          const charge = {
            ...sessionCharge(acme, userId, 100_000),
            occurredAt: new Date(occurredAt),
          };

          yield* recordSandboxOwner({
            sandboxName: charge.figures.sandboxName,
            organizationId: acme,
            agentId,
            userId,
            createdAt: charge.occurredAt,
          });
          yield* recordUsageCharges([{ ...charge, figures: { ...charge.figures, billedMinutes } }]);
        });

        yield* recordSandbox(owner, managerAgent, 90, "2026-11-10T12:00:00Z");
        yield* recordSandbox(member, memberAgent, 30, "2026-11-12T12:00:00Z");

        const catalog = modelCatalogOf([]);

        const all = yield* billingTokens(yield* memberDb(owner), acme, {
          from: "2026-11-10",
          to: "2026-11-15",
        }).pipe(Effect.provide(catalog));

        expect(all.sandboxDays).toEqual([
          {
            day: "2026-11-10",
            userId: owner,
            source: BILLING_TOKEN_SOURCE.MANAGER,
            billedMinutes: 90,
          },
          {
            day: "2026-11-12",
            userId: member,
            source: BILLING_TOKEN_SOURCE.INTERACTIVE,
            billedMinutes: 30,
          },
        ]);

        const filtered = yield* billingTokens(yield* memberDb(owner), acme, {
          from: "2026-11-10",
          to: "2026-11-15",
          userId: member,
        }).pipe(Effect.provide(catalog));

        expect(filtered.sandboxDays).toEqual([
          {
            day: "2026-11-12",
            userId: member,
            source: BILLING_TOKEN_SOURCE.INTERACTIVE,
            billedMinutes: 30,
          },
        ]);

        const reaching = yield* billingTokens(yield* memberDb(member), acme, {
          from: "2026-11-10",
          to: "2026-11-15",
          userId: owner,
        }).pipe(Effect.provide(catalog));

        expect(reaching.sandboxDays).toEqual([
          {
            day: "2026-11-12",
            userId: member,
            source: BILLING_TOKEN_SOURCE.INTERACTIVE,
            billedMinutes: 30,
          },
        ]);

        const priorCharge = {
          ...sessionCharge(acme, owner, 50_000),
          occurredAt: new Date("2026-09-15T12:00:00Z"),
        };

        yield* recordUsageCharges([priorCharge]);

        const withPrior = yield* billingTokens(yield* memberDb(owner), acme, {
          from: "2026-11-10",
          to: "2026-11-15",
        }).pipe(Effect.provide(catalog));

        expect(withPrior.months).toContain("2026-09");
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
    "names a private Manager's agent to its members alone, and counts its usage for every admin",
    () =>
      Effect.gen(function* () {
        yield* TestClock.setTime(Date.parse("2026-11-20T00:00:00Z"));
        const [owner, admin] = [yield* openAccount, yield* openAccount];
        const acme = yield* openWorkspace(owner);
        yield* joinWorkspace(acme, admin, WORKSPACE_ROLE.ADMIN);
        const manager = yield* openPrivateManager(owner, acme);
        const { id: taskId } = yield* openPrivateTask(owner, acme, manager.id, "Private work");
        const agentId = yield* openTaskAgent(owner, acme, taskId);
        const title = "Private agent";
        const at = new Date("2026-11-10T00:00:00Z");
        const db = yield* Database;

        const [agent] = yield* db
          .update(agentTable)
          .set({ title })
          .where(eq(agentTable.id, agentId))
          .returning({ conversationId: agentTable.conversationId });

        assert.ok(agent);

        yield* db.insert(turns).values({
          userId: owner,
          conversationId: agent.conversationId,
          origin: TURN_ORIGIN.TYPED,
          status: TURN_STATUS.SETTLED,
          model: "anthropic/priced",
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

        const charge = sessionCharge(acme, owner, 1_000_000);
        yield* recordSandboxOwner({
          sandboxName: charge.figures.sandboxName,
          organizationId: acme,
          agentId,
          userId: owner,
          createdAt: charge.occurredAt,
        });
        yield* recordUsageCharges([charge]);

        const readBy = Effect.fnUntraced(function* (userId: string) {
          const reader = yield* memberDb(userId);

          return {
            tokens: yield* billingTokens(reader, acme, { month: "2026-11" }).pipe(
              Effect.provide(modelCatalogOf([])),
            ),
            breakdown: yield* billingBreakdown(reader, acme, "2026-11"),
          };
        });

        const { tokens, breakdown } = yield* readBy(owner);
        expect(tokens.agents).toMatchObject([{ agentId, title, inputTokens: 1_000 }]);
        expect(breakdown.agents).toMatchObject([
          { agentId, title, taskId, amountMicroUsd: 1_000_000 },
        ]);

        expect(yield* readBy(admin)).toEqual({
          tokens: { ...tokens, agents: tokens.agents.map((row) => ({ ...row, title: null })) },
          breakdown: {
            ...breakdown,
            agents: breakdown.agents.map((row) => ({ ...row, title: null, taskId: null })),
          },
        });
      }),
  );
});
