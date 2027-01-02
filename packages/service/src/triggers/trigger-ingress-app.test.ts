import assert from "node:assert/strict";
import { createHmac, randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { it } from "@effect/vitest";
import { Database } from "@repo/database/core/query";
import { Redis } from "@repo/database/core/redis";
import { memberDb } from "@repo/database/core/scoped-db";
import { createAutomation, listAutomationRuns } from "@repo/database/models/automation-store";
import { linkIntegrationInstallation } from "@repo/database/models/integration-installation-store";
import { getTestDB, startTask } from "@repo/database/testing";
import { HOSTED_API_ERROR } from "@repo/features";
import {
  AUTOMATION_ACTION,
  AUTOMATION_DEFAULT_GUARDS,
  AUTOMATION_TRIGGER,
  type IntegrationTrigger,
} from "@repo/features/automation-wire";
import {
  SENTRY_LEVEL,
  SENTRY_TRIGGER_EVENT,
  TRIGGER_PROVIDER,
} from "@repo/features/trigger-catalog";
import type { WireBoundaryInput } from "@repo/wire";
import { Clock, Effect, Layer, Option, Redacted } from "effect";
import { HttpRouter } from "effect/http";
import { SqlClient } from "effect/sql";
import { TestClock } from "effect/testing";
import { HOSTED_HTTP_STATUS } from "../http/http.js";
import { openGithubUser } from "../testing/github-app-fake.js";
import type { Answer } from "../testing/hosted-route.js";
import { countedWebhooks, timedWebhooks } from "../testing/sent-metrics.js";
import { recordingSentry } from "../testing/sentry-transport.js";
import { LinearApp, linearAppService } from "./linear/linear-app-config.js";
import { SentryApp, type SentryAppSettings, sentryAppService } from "./sentry/sentry-app-config.js";
import { triggerIngressApp } from "./trigger-ingress-app.js";

const ORIGIN = "https://app.test";
const PATH = "/api/triggers/sentry";
const LINEAR_PATH = "/api/triggers/linear";
const SECRET = "synthetic-client-secret";
const FIXTURE_INSTALLATION = "a8e5d37a-696c-4c54-adb5-b3f28d64c7de";

const SETTINGS: SentryAppSettings = {
  slug: "luke",
  clientId: "client",
  clientSecret: Redacted.make(SECRET),
};

const standing = (settings: SentryAppSettings | undefined) =>
  Effect.gen(function* () {
    const services = Layer.mergeAll(
      Layer.succeed(SqlClient.SqlClient, yield* SqlClient.SqlClient),
      Layer.succeed(Redis, yield* Redis),
      Layer.succeed(Database, yield* Database),
      Layer.succeed(Clock.Clock, yield* Clock.Clock),
      Layer.succeed(SentryApp, sentryAppService(settings, ["SENTRY_APP_CLIENT_SECRET"])),
      Layer.succeed(LinearApp, linearAppService(undefined, ["LINEAR_APP_WEBHOOK_SECRET"])),
    );

    const ingress = HttpRouter.toWebHandler(
      triggerIngressApp().pipe(HttpRouter.provideRequest(services)),
      { disableLogger: true },
    );

    yield* Effect.addFinalizer(() => Effect.promise(() => ingress.dispose()));

    const ask = (init: RequestInit, path = PATH) =>
      Effect.gen(function* () {
        const response = yield* Effect.promise(() =>
          ingress.handler(new Request(`${ORIGIN}${path}`, init)),
        );

        // SAFETY: the group answers JSON; the test reads it as the wire value it is.
        const body = (yield* Effect.promise(() => response.json())) as WireBoundaryInput;

        return { status: response.status, body } satisfies Answer;
      });

    return { ask };
  });

function fixture(name: string, installation: string): string {
  return readFileSync(
    new URL(`./sentry/__fixtures__/${name}.json`, import.meta.url),
    "utf8",
  ).replaceAll(FIXTURE_INSTALLATION, installation);
}

function delivery(
  resource: string,
  body: string,
  options: { readonly requestId?: string; readonly secret?: string } = {},
): RequestInit {
  return {
    method: "POST",
    headers: {
      "content-type": "application/json",
      "request-id": options.requestId ?? randomUUID(),
      "sentry-hook-resource": resource,
      "sentry-hook-signature": createHmac("sha256", options.secret ?? SECRET)
        .update(body)
        .digest("hex"),
    },
    body,
  };
}

const openWorkspace = Effect.gen(function* () {
  const owner = yield* openGithubUser();
  const task = yield* startTask(owner, { name: "Errors", repository: null });
  const installation = randomUUID();
  yield* linkIntegrationInstallation({
    provider: TRIGGER_PROVIDER.SENTRY,
    externalId: installation,
    organizationId: task.workspaceId,
    userId: owner,
  });

  return { owner, workspaceId: task.workspaceId, installation };
});

type SentryTrigger = Extract<IntegrationTrigger, { provider: "sentry" }>;

const sentryAutomation = (
  owner: string,
  workspaceId: string,
  event: SentryTrigger["event"],
  filters?: SentryTrigger["filters"],
) =>
  Effect.map(
    Effect.flatMap(memberDb(owner), (db) =>
      createAutomation(db, {
        organizationId: workspaceId,
        repositories: ["Acme/Storefront"],
        name: "Fix Sentry errors",
        trigger: {
          kind: AUTOMATION_TRIGGER.INTEGRATION,
          provider: TRIGGER_PROVIDER.SENTRY,
          event,
          ...(filters === undefined ? undefined : { filters }),
        },
        action: { kind: AUTOMATION_ACTION.AGENT, prompt: "Fix the error the event names." },
        guards: AUTOMATION_DEFAULT_GUARDS,
        nextRunAt: null,
        webhookSecretHash: null,
      }),
    ),
    Option.getOrThrow,
  );

it.layer(getTestDB())("the trigger ingress", (it) => {
  it.effect("another workspace's automation never queues on a workspace's delivery", () =>
    Effect.gen(function* () {
      const ours = yield* openWorkspace;
      const theirs = yield* openWorkspace;
      const { ask } = yield* standing(SETTINGS);

      const mine = yield* sentryAutomation(
        ours.owner,
        ours.workspaceId,
        SENTRY_TRIGGER_EVENT.ISSUE_CREATED,
      );

      const other = yield* sentryAutomation(
        theirs.owner,
        theirs.workspaceId,
        SENTRY_TRIGGER_EVENT.ISSUE_CREATED,
      );

      const answer = yield* ask(delivery("issue", fixture("issue-created", ours.installation)));

      assert.deepEqual(answer, { status: HOSTED_HTTP_STATUS.ACCEPTED, body: { queued: 1 } });
      assert.equal((yield* listAutomationRuns(yield* memberDb(ours.owner), mine.id)).length, 1);
      assert.equal((yield* listAutomationRuns(yield* memberDb(theirs.owner), other.id)).length, 0);
    }),
  );

  it.effect(
    "a delivery sent again starts one run, and one whose signature does not hold is refused before its body is parsed",
    () =>
      Effect.gen(function* () {
        const { owner, workspaceId, installation } = yield* openWorkspace;
        const { ask } = yield* standing(SETTINGS);

        const automation = yield* sentryAutomation(
          owner,
          workspaceId,
          SENTRY_TRIGGER_EVENT.ISSUE_CREATED,
        );

        const requestId = randomUUID();
        const body = fixture("issue-created", installation);
        const first = yield* ask(delivery("issue", body, { requestId }));
        const again = yield* ask(delivery("issue", body, { requestId }));

        assert.deepEqual(
          [first.status, again.status],
          [HOSTED_HTTP_STATUS.ACCEPTED, HOSTED_HTTP_STATUS.ACCEPTED],
        );
        assert.equal((yield* listAutomationRuns(yield* memberDb(owner), automation.id)).length, 1);

        const unparsable = [
          yield* ask(delivery("issue", "{", { secret: "another-secret" })),
          yield* ask(delivery("issue", "{")),
        ];

        assert.deepEqual(
          unparsable.map(({ status }) => status),
          [HOSTED_HTTP_STATUS.UNAUTHORIZED, HOSTED_HTTP_STATUS.BAD_REQUEST],
        );
      }),
  );

  it.effect("a new issue queues an automation saved with an Environments filter", () =>
    Effect.gen(function* () {
      const { owner, workspaceId, installation } = yield* openWorkspace;
      const { ask } = yield* standing(SETTINGS);

      const automation = yield* sentryAutomation(
        owner,
        workspaceId,
        SENTRY_TRIGGER_EVENT.ISSUE_CREATED,
        { environment: ["production"] },
      );

      const answer = yield* ask(delivery("issue", fixture("issue-created", installation)));

      assert.deepEqual(answer, { status: HOSTED_HTTP_STATUS.ACCEPTED, body: { queued: 1 } });
      assert.equal((yield* listAutomationRuns(yield* memberDb(owner), automation.id)).length, 1);
    }),
  );

  it.effect("a match is queued behind 100 older automations whose filters do not match", () =>
    Effect.gen(function* () {
      const { owner, workspaceId, installation } = yield* openWorkspace;
      const { ask } = yield* standing(SETTINGS);

      yield* Effect.replicateEffect(
        sentryAutomation(owner, workspaceId, SENTRY_TRIGGER_EVENT.ISSUE_CREATED, {
          level: [SENTRY_LEVEL.DEBUG],
        }),
        100,
      );
      yield* TestClock.adjust("1 second");

      const newest = yield* sentryAutomation(
        owner,
        workspaceId,
        SENTRY_TRIGGER_EVENT.ISSUE_CREATED,
        { level: [SENTRY_LEVEL.FATAL] },
      );

      const answer = yield* ask(delivery("issue", fixture("issue-created", installation)));

      assert.deepEqual(answer, { status: HOSTED_HTTP_STATUS.ACCEPTED, body: { queued: 1 } });
      assert.equal((yield* listAutomationRuns(yield* memberDb(owner), newest.id)).length, 1);
    }),
  );

  it.effect(
    "a delivery signed under another secret, unsigned, changed after signing, or not a POST is refused, and an unconfigured deployment refuses them all",
    () =>
      Effect.gen(function* () {
        const { owner, workspaceId, installation } = yield* openWorkspace;

        const automation = yield* sentryAutomation(
          owner,
          workspaceId,
          SENTRY_TRIGGER_EVENT.ISSUE_CREATED,
        );

        const body = fixture("issue-created", installation);
        const { ask } = yield* standing(SETTINGS);
        const unconfigured = yield* standing(undefined);
        const signed = delivery("issue", body);

        const sentry = recordingSentry();

        const answers = yield* Effect.all([
          ask(delivery("issue", body, { secret: "another-secret" })),
          ask({ method: "POST", headers: { "sentry-hook-resource": "issue" }, body }),
          ask({ ...signed, body: body.replace("connection pool exhausted", "all is well") }),
          ask({ method: "GET" }),
          unconfigured.ask(signed),
          unconfigured.ask(signed, LINEAR_PATH),
        ]).pipe(Effect.provide(sentry.layer));

        assert.deepEqual(countedWebhooks(sentry), [
          ["sentry", "invalid_signature"],
          ["sentry", "invalid_signature"],
          ["sentry", "invalid_signature"],
          ["sentry", "bad_request"],
          ["sentry", "error"],
          ["linear", "error"],
        ]);
        assert.deepEqual(timedWebhooks(sentry), [...Array(5).fill("sentry"), "linear"]);
        assert.deepEqual(answers, [
          {
            status: HOSTED_HTTP_STATUS.UNAUTHORIZED,
            body: { error: HOSTED_API_ERROR.INVALID_TOKEN },
          },
          {
            status: HOSTED_HTTP_STATUS.UNAUTHORIZED,
            body: { error: HOSTED_API_ERROR.INVALID_TOKEN },
          },
          {
            status: HOSTED_HTTP_STATUS.UNAUTHORIZED,
            body: { error: HOSTED_API_ERROR.INVALID_TOKEN },
          },
          {
            status: HOSTED_HTTP_STATUS.METHOD_NOT_ALLOWED,
            body: { error: HOSTED_API_ERROR.METHOD_NOT_ALLOWED },
          },
          {
            status: HOSTED_HTTP_STATUS.SERVICE_UNAVAILABLE,
            body: { error: HOSTED_API_ERROR.UNAVAILABLE },
          },
          {
            status: HOSTED_HTTP_STATUS.SERVICE_UNAVAILABLE,
            body: { error: HOSTED_API_ERROR.UNAVAILABLE },
          },
        ]);
        assert.equal((yield* listAutomationRuns(yield* memberDb(owner), automation.id)).length, 0);
      }),
  );
});
