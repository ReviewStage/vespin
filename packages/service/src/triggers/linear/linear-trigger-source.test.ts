import { createHmac, randomUUID } from "node:crypto";
import { expect, it } from "@effect/vitest";
import { Database } from "@repo/database/core/query";
import { Redis } from "@repo/database/core/redis";
import { memberDb } from "@repo/database/core/scoped-db";
import { createAutomation, listAutomationRuns } from "@repo/database/models/automation-store";
import { linkIntegrationInstallation } from "@repo/database/models/integration-installation-store";
import { getTestDB, startTask } from "@repo/database/testing";
import {
  AUTOMATION_ACTION,
  AUTOMATION_DEFAULT_GUARDS,
  AUTOMATION_TRIGGER,
  type IntegrationTrigger,
} from "@repo/features/automation-wire";
import { LINEAR_TRIGGER_EVENT, TRIGGER_PROVIDER } from "@repo/features/trigger-catalog";
import { Clock, Effect, Layer, Option, Redacted } from "effect";
import { HttpRouter } from "effect/http";
import { SqlClient } from "effect/sql";
import { HOSTED_HTTP_STATUS } from "../../http/http.js";
import { openGithubUser } from "../../testing/github-app-fake.js";
import { SentryApp, sentryAppService } from "../sentry/sentry-app-config.js";
import { triggerIngressApp } from "../trigger-ingress-app.js";
import { LinearApp, linearAppService } from "./linear-app-config.js";

const ORIGIN = "https://app.test";
const PATH = "/api/triggers/linear";
const WEBHOOK_SECRET = "synthetic-webhook-secret";

interface BotActor {
  readonly type: string;
  readonly name: string;
}

const standing = Effect.gen(function* () {
  const services = Layer.mergeAll(
    Layer.succeed(SqlClient.SqlClient, yield* SqlClient.SqlClient),
    Layer.succeed(Redis, yield* Redis),
    Layer.succeed(Database, yield* Database),
    Layer.succeed(Clock.Clock, yield* Clock.Clock),
    Layer.succeed(SentryApp, sentryAppService(undefined, [])),
    Layer.succeed(
      LinearApp,
      linearAppService(
        {
          clientId: "synthetic-client",
          clientSecret: Redacted.make("synthetic-client-secret"),
          webhookSecret: Redacted.make(WEBHOOK_SECRET),
        },
        [],
      ),
    ),
  );

  const ingress = HttpRouter.toWebHandler(
    triggerIngressApp().pipe(HttpRouter.provideRequest(services)),
    { disableLogger: true },
  );

  yield* Effect.addFinalizer(() => Effect.promise(() => ingress.dispose()));

  return (
    payload: LinearDelivery,
    options: {
      readonly secret?: string;
      readonly ageMs?: number;
      readonly deliveryId?: string;
    } = {},
  ) =>
    Effect.gen(function* () {
      const now = yield* Clock.currentTimeMillis;
      const body = JSON.stringify({ ...payload, webhookTimestamp: now - (options.ageMs ?? 0) });

      const response = yield* Effect.promise(() =>
        ingress.handler(
          new Request(`${ORIGIN}${PATH}`, {
            method: "POST",
            headers: {
              "content-type": "application/json",
              "linear-delivery": options.deliveryId ?? randomUUID(),
              "linear-signature": createHmac("sha256", options.secret ?? WEBHOOK_SECRET)
                .update(body)
                .digest("hex"),
            },
            body,
          }),
        ),
      );

      return { status: response.status, body: yield* Effect.promise(() => response.json()) };
    });
});

const openWorkspace = Effect.gen(function* () {
  const owner = yield* openGithubUser();
  const task = yield* startTask(owner, { name: "Issues", repository: null });
  const linearOrganization = randomUUID();
  yield* linkIntegrationInstallation({
    provider: TRIGGER_PROVIDER.LINEAR,
    externalId: linearOrganization,
    organizationId: task.workspaceId,
    userId: owner,
    accountLabel: "Acme",
  });

  return { owner, workspaceId: task.workspaceId, linearOrganization };
});

type LinearTrigger = Extract<IntegrationTrigger, { provider: "linear" }>;

const linearAutomation = (
  owner: string,
  workspaceId: string,
  event: LinearTrigger["event"],
  filters?: LinearTrigger["filters"],
) =>
  Effect.map(
    Effect.flatMap(memberDb(owner), (db) =>
      createAutomation(db, {
        organizationId: workspaceId,
        repositories: ["Acme/Storefront"],
        name: "Take labeled issues",
        trigger: {
          kind: AUTOMATION_TRIGGER.INTEGRATION,
          provider: TRIGGER_PROVIDER.LINEAR,
          event,
          ...(filters === undefined ? undefined : { filters }),
        },
        action: { kind: AUTOMATION_ACTION.AGENT, prompt: "Fix the issue the event names." },
        guards: AUTOMATION_DEFAULT_GUARDS,
        nextRunAt: null,
        webhookSecretHash: null,
      }),
    ),
    Option.getOrThrow,
  );

const ACTOR = { id: "user-1", name: "Ada Example", type: "user" };

const TEAM = { id: "team-1", key: "ENG", name: "Engineering" };

const LABELS = {
  BUG: { id: "label-bug", name: "Bug" },
  AGENT: { id: "label-agent", name: "vespin" },
};

interface OAuthAppRevoked {
  readonly action: "revoked";
  readonly type: "OAuthApp";
  readonly organizationId: string;
  readonly oauthClientId: string;
}

type LinearDelivery =
  | ReturnType<typeof issueUpdate>
  | ReturnType<typeof commentCreated>
  | OAuthAppRevoked;

function issueUpdate(
  linearOrganization: string,
  labels: readonly { readonly id: string; readonly name: string }[],
  labelsBefore: readonly string[],
) {
  return {
    action: "update",
    type: "Issue",
    organizationId: linearOrganization,
    actor: ACTOR,
    url: "https://linear.app/acme/issue/ENG-7/checkout-total-rounds-wrong",
    data: {
      id: "issue-7",
      identifier: "ENG-7",
      title: "Checkout total rounds wrong",
      description: "The total shows one cent less.",
      url: "https://linear.app/acme/issue/ENG-7/checkout-total-rounds-wrong",
      priorityLabel: "High",
      team: TEAM,
      state: { id: "state-todo", name: "Todo" },
      assignee: null,
      assigneeId: null,
      labels,
      labelIds: labels.map(({ id }) => id),
    },
    updatedFrom: { labelIds: labelsBefore },
  };
}

function commentCreated(linearOrganization: string, botActor: BotActor | null) {
  return {
    action: "create",
    type: "Comment",
    organizationId: linearOrganization,
    actor: ACTOR,
    url: "https://linear.app/acme/issue/ENG-7#comment-1",
    data: {
      id: "comment-1",
      body: "Still happens on the latest build.",
      botActor,
      user: { id: ACTOR.id, name: ACTOR.name },
      issue: {
        id: "issue-7",
        identifier: "ENG-7",
        title: "Checkout total rounds wrong",
        url: "https://linear.app/acme/issue/ENG-7/checkout-total-rounds-wrong",
        team: TEAM,
      },
    },
  };
}

it.layer(getTestDB())("the Linear trigger", (it) => {
  it.effect(
    "a label added to an issue starts only the automation filtered on that label, answered 200",
    () =>
      Effect.gen(function* () {
        const { owner, workspaceId, linearOrganization } = yield* openWorkspace;
        const send = yield* standing;

        const wanted = yield* linearAutomation(
          owner,
          workspaceId,
          LINEAR_TRIGGER_EVENT.ISSUE_LABELED,
          { label: ["vespin"] },
        );

        const other = yield* linearAutomation(
          owner,
          workspaceId,
          LINEAR_TRIGGER_EVENT.ISSUE_LABELED,
          { label: ["Design"] },
        );

        const answer = yield* send(
          issueUpdate(linearOrganization, [LABELS.BUG, LABELS.AGENT], [LABELS.BUG.id]),
        );

        expect(answer).toEqual({ status: HOSTED_HTTP_STATUS.OK, body: { queued: 1 } });
        expect((yield* listAutomationRuns(yield* memberDb(owner), wanted.id)).length).toBe(1);
        expect((yield* listAutomationRuns(yield* memberDb(owner), other.id)).length).toBe(0);
      }),
  );

  it.effect("an issue whose labels did not change fires no label automation", () =>
    Effect.gen(function* () {
      const { owner, workspaceId, linearOrganization } = yield* openWorkspace;
      const send = yield* standing;

      const automation = yield* linearAutomation(
        owner,
        workspaceId,
        LINEAR_TRIGGER_EVENT.ISSUE_LABELED,
      );

      yield* send(issueUpdate(linearOrganization, [LABELS.BUG], [LABELS.BUG.id]));

      expect((yield* listAutomationRuns(yield* memberDb(owner), automation.id)).length).toBe(0);
    }),
  );

  it.effect("a person's comment starts a run, and a comment an app wrote does not", () =>
    Effect.gen(function* () {
      const { owner, workspaceId, linearOrganization } = yield* openWorkspace;
      const send = yield* standing;

      const automation = yield* linearAutomation(
        owner,
        workspaceId,
        LINEAR_TRIGGER_EVENT.COMMENT_CREATED,
      );

      yield* send(commentCreated(linearOrganization, { type: "oauthClient", name: "An app" }));
      expect((yield* listAutomationRuns(yield* memberDb(owner), automation.id)).length).toBe(0);

      yield* send(commentCreated(linearOrganization, null));
      expect((yield* listAutomationRuns(yield* memberDb(owner), automation.id)).length).toBe(1);
    }),
  );

  it.effect("a delivery sent again starts one run", () =>
    Effect.gen(function* () {
      const { owner, workspaceId, linearOrganization } = yield* openWorkspace;
      const send = yield* standing;

      const automation = yield* linearAutomation(
        owner,
        workspaceId,
        LINEAR_TRIGGER_EVENT.ISSUE_LABELED,
      );

      const labeled = issueUpdate(linearOrganization, [LABELS.AGENT], []);
      const deliveryId = randomUUID();
      yield* send(labeled, { deliveryId });
      yield* send(labeled, { deliveryId, ageMs: 1_000 });

      expect((yield* listAutomationRuns(yield* memberDb(owner), automation.id)).length).toBe(1);
    }),
  );

  it.effect("a forged or stale delivery is refused and starts nothing", () =>
    Effect.gen(function* () {
      const { owner, workspaceId, linearOrganization } = yield* openWorkspace;
      const send = yield* standing;

      const automation = yield* linearAutomation(
        owner,
        workspaceId,
        LINEAR_TRIGGER_EVENT.ISSUE_LABELED,
      );

      const labeled = issueUpdate(linearOrganization, [LABELS.AGENT], []);
      const forged = yield* send(labeled, { secret: "another-secret" });
      const stale = yield* send(labeled, { ageMs: 5 * 60 * 1000 });

      expect([forged.status, stale.status]).toEqual([
        HOSTED_HTTP_STATUS.UNAUTHORIZED,
        HOSTED_HTTP_STATUS.UNAUTHORIZED,
      ]);
      expect((yield* listAutomationRuns(yield* memberDb(owner), automation.id)).length).toBe(0);
    }),
  );

  it.effect("once Linear revokes the app, the workspace's deliveries start nothing", () =>
    Effect.gen(function* () {
      const { owner, workspaceId, linearOrganization } = yield* openWorkspace;
      const send = yield* standing;

      const automation = yield* linearAutomation(
        owner,
        workspaceId,
        LINEAR_TRIGGER_EVENT.ISSUE_LABELED,
      );

      const revoked = yield* send({
        action: "revoked",
        type: "OAuthApp",
        organizationId: linearOrganization,
        oauthClientId: "synthetic-client",
      });

      yield* send(issueUpdate(linearOrganization, [LABELS.AGENT], []));

      expect(revoked.status).toBe(HOSTED_HTTP_STATUS.OK);
      expect((yield* listAutomationRuns(yield* memberDb(owner), automation.id)).length).toBe(0);
    }),
  );
});
