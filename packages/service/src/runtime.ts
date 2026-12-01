/**
 * runtime.ts -- the services the deployment's effects run against, as a layer.
 *
 * This module builds nothing and runs nothing: each edge that runs an effect
 * against the deployment's services (`apps/web/server/runtime.ts` for the web
 * functions) builds its one
 * `ManagedRuntime` over this layer.
 */

import { Sandbox } from "@repo/sandbox";
import { ConfigProvider, Effect, Layer, Logger } from "effect";
import { FetchHttpClient } from "effect/http";
import { invitationMailFromEnvironment } from "./accounts/invitation-mail.js";
import { onboardingEventsFromEnvironment } from "./accounts/onboarding-events.js";
import { welcomeMailFromEnvironment } from "./accounts/welcome-mail.js";
import { agentWakeupsFromEnvironment } from "./agents/coder-host/agent-wakeups.js";
import { settledTurnListener } from "./agents/coder-host/settled-turns.js";
import { startedTurnListener } from "./agents/coder-host/started-turns.js";
import { pendingSwitchApplier } from "./agents/coder-host/switch.js";
import { queuedTurnListener, turnQueueFromEnvironment } from "./agents/coder-host/turn-delivery.js";
import { sandboxReleasesFromEnvironment } from "./agents/session-sandboxes.js";
import { workspaceDriveBuildsFromEnvironment } from "./agents/workspace-drive-builds.js";
import { bearerCallersLayer } from "./auth/bearer-callers.js";
import { signInRevocationFromEnvironment } from "./auth/sign-in-revocation.js";
import { automationCadenceFromEnvironment } from "./automations/automation-cadence.js";
import { billingEnvironment } from "./billing/billing-environment.js";
import {
  endedSessionsChargedOnDelete,
  usageQueuesFromEnvironment,
} from "./billing/usage-queues.js";
import { webSqlClient } from "./db/sql-client.js";
import { hostedEnvironment } from "./environment.js";
import { productAnalyticsFromEnvironment } from "./events/server-events.js";
import { githubAppFromEnvironment } from "./github/github-app.js";
import { githubHoldStoreLayer } from "./github/github-hold-store.js";
import { githubDeliveryReadsFromEnvironment } from "./github/github-webhook-app.js";
import { pullRequestLinksLayer } from "./github/pull-request-links.js";
import { integrationConnectFromEnvironment } from "./integrations/integration-connect.js";
import { sentryLogger } from "./observability/sentry.js";
import { pageLinksFromEnvironment } from "./pages/page-links.js";
import { cursorModelCatalogLayer } from "./providers/cursor-models.js";
import { modelCatalogLayer } from "./providers/model-catalog.js";
import { apnsSenderFromEnvironment } from "./push/apns.js";
import { apnsHttp2Transport } from "./push/apns-http2.js";
import { slackAppFromEnvironment } from "./slack/slack-app.js";
import { slackBotFromEnvironment } from "./slack/slack-bot.js";
import { blobStoreFromEnvironment } from "./storage/blob-store.js";
import { syncFromEnvironment } from "./sync/hub.js";
import { sentryAppFromEnvironment } from "./triggers/sentry/sentry-app-config.js";
import { voiceCallLeasesFromEnvironment } from "./voice/voice-call-lease.js";

/**
 * The deployment's own environment, read as these services are built rather
 * than once for the process. The default `ConfigProvider` is a
 * `Context.Reference` whose default value is computed once and then kept on
 * the reference itself, so the record `ConfigProvider.fromEnv()` copies out of
 * `process.env` would be the record every later instance still read. An
 * instance builds its services from the environment it was started with, and
 * a test that sets one and disposes the runtime gets the environment it set.
 */
const webConfigProvider = ConfigProvider.layer(Effect.sync(() => ConfigProvider.fromEnv()));

/**
 * Where an `Effect.log*` on this runtime goes: one JSON object per line on the
 * console, which Vercel's log drain parses into a structured entry, with the
 * level, the annotations, the enclosing spans, and the cause a log line was
 * handed rendered as fields rather than folded into the message. v4 states the
 * whole active set of loggers rather than swapping one out of it, so the
 * tracer's logger is named beside the JSON one: it is what puts a line on the
 * span it was written under. The third sends every line to Sentry's logs
 * with its annotations (`observability/sentry.ts`), which the runtime's edge
 * starts.
 */
const webLogger = Logger.layer([Logger.consoleJson, Logger.tracerLogger, sentryLogger]);

/**
 * Our GitHub App as the environment names it, named once so every layer that
 * reaches it shares one. Every request to GitHub's API goes through its
 * `@repo/github` client, which queues, spaces, and holds its requests itself,
 * and keeps its holds in the database over `webSqlClient`.
 */
const githubApp = githubAppFromEnvironment.pipe(
  Layer.provide(
    Layer.mergeAll(
      hostedEnvironment,
      FetchHttpClient.layer,
      githubHoldStoreLayer.pipe(Layer.provide(webSqlClient)),
    ),
  ),
);

/** Our Slack bot as the environment names it, named once so every layer that reaches it shares one. */
const slackBot = slackBotFromEnvironment.pipe(
  Layer.provide(Layer.merge(FetchHttpClient.layer, integrationConnectFromEnvironment)),
);

/** The APNs sender as the environment names it, named once so the turn listener and every request share one provider token and connection. */
const apnsSender = apnsSenderFromEnvironment.pipe(Layer.provide(apnsHttp2Transport));

/**
 * `UsageQueues` publishes each sandbox's usage check and each charge's send
 * (`billing/usage-queues.ts`); off Vercel it delivers them in this process,
 * over the ledger, the edge's sandboxes, and Metronome it is built on here.
 */
const usageQueues = usageQueuesFromEnvironment.pipe(
  Layer.provide(
    Layer.mergeAll(
      webSqlClient,
      FetchHttpClient.layer,
      billingEnvironment,
      Layer.effect(Sandbox, Effect.service(Sandbox)),
    ),
  ),
);

/**
 * The services every web function's and every agent's effects run against. A
 * function reaches this layer only through its edge's runtime, so a service
 * added here is built once per instance rather than once per invocation.
 *
 * What the deployment's environment says about the hosted tier is read here
 * too, once per instance rather than at each invocation: `HostedEnvironment`
 * is the one place the brain model override, the accounts' key ring, and the
 * analytics processor's own deletion key and project are read, and
 * `GitHubApp` the one place our GitHub App's id, slug, client, and
 * private key are.
 *
 * `IntegrationConnect` is the one place each integration's connector UID and
 * allowlist are read, for the account routes that connect and disconnect an account and
 * the agents that read its tokens alike. `SlackBot` opens each workspace's
 * own bot token (`slack/slack-bot.ts`), and `SlackApp` is the one place our
 * own Slack app's client and signing secrets are (`slack/slack-app.ts`).
 *
 * `SettledTurnListener` is here because the store writer tells it of every
 * coding agent turn it settles, on whichever function the settle ran: it
 * counts the turn, hands the agent's final message to the agent that
 * started it, sends an automation run's result on Slack, and hands on the
 * agent's queue (`agents/coder-host/settled-turns.ts`).
 *
 * `StartedTurnListener` is here on the same terms: the store writer tells it
 * of every coding agent turn it starts running, which refreshes the Live
 * Activity of the member's phones (`agents/coder-host/started-turns.ts`).
 *
 * `QueuedTurnListener` is here on the same terms: the store writer tells it
 * of every coding agent turn it leaves queued for a runner, which it
 * publishes on the `TurnQueue` beside it, Vercel Queues on production and on
 * a Preview, and this process's own anywhere else
 * (`agents/coder-host/turn-delivery.ts`).
 *
 * `ModelCatalog` is here for the same reason: its read of AI Gateway's
 * public catalog is cached on the service, so one instance reads the catalog
 * once an hour for every route that offers or checks a model.
 * `PullRequestLinks` is here on the same terms: one instance reads a pull
 * request a link draws once a minute, however many links ask for it.
 *
 * Every request to GitHub's API goes through `@repo/github`, on the clients
 * the App hands out (`github/github-app.ts`'s `GitHubBearer`), so one
 * instance sends GitHub one request at a time per identity, spaced where it
 * writes, and none while GitHub says that identity is rate limited to any
 * instance, the holds kept in the database over `webSqlClient`, the very
 * layer below (`github/github-hold-store.ts`). The plain `HttpClient` here
 * carries only what is not GitHub's API: GitHub's OAuth endpoints, an
 * image's address, codeload, and every other provider.
 *
 * `Sync` is here for the same reason: Sync's hub holds one `LISTEN`
 * per instance, shared by every held read and wait on it (`sync/hub.ts`),
 * over `DATABASE_URL_UNPOOLED`, and its heartbeat notifies over that same
 * connection. Without that URL its listener stays down, and every wait
 * polls on its own clock.
 *
 * `InvitationMail` is the one place the Resend key and the sender a
 * workspace invitation is emailed from are read (`accounts/invitation-mail.ts`).
 *
 * `BillingEnvironment` is the one place the Metronome account usage is sent
 * to, and its webhook's secret, are read (`billing/billing-environment.ts`).
 *
 * `ApnsSender` is the one place the deployment's APNs key is read
 * (`push/apns.ts`), over one HTTP/2 connection per Apple gateway that the
 * instance keeps for its life (`push/apns-http2.ts`), so every push an
 * instance sends shares it, as Apple asks.
 *
 * `BlobStore` is the one place the deployment's private Blob store is named
 * (`storage/blob-store.ts`), by the `BLOB_STORE_ID` the project's storage
 * connection sets, reached under the function's own OIDC token.
 *
 * `BearerCallers` keeps the caller each bearer resolved to for a minute
 * (`auth/bearer-callers.ts`), so a held read and the polls inside it ask the
 * auth service once a minute per bearer rather than on every request.
 *
 * `AutomationCadence` is Vercel Schedules and Queues on production alone,
 * where an automation's schedule is kept and its firings published
 * (`automations/automation-cadence.ts`); anywhere else it keeps no schedule
 * and records a firing for nothing to start, since a Preview's database is a
 * branch of production's and holds production's automations.
 *
 * `PageLinks` is the one place the sandbox agents' pages are drawn from on
 * the web is read, with the key their links are signed with
 * (`pages/page-links.ts`), for the frame that mints a link and the page
 * route that reads it back alike.
 *
 * `@effect/platform-node` has no entry: a Vercel function's platform is the
 * Web `fetch` its runtime already carries, and a Node-reaching companion
 * behind this door would have to be traced into every bundle. `@effect/sql-pg`
 * does have one: a web function's database is the platform Vercel gives it, and
 * `repository-checks.sh` keeps that specifier out of `api/`, where the stubs
 * that re-export a bundle stand, rather than out of the bundle itself.
 */
export const webServices = Layer.mergeAll(
  // The sandboxes are the edge's to pick, which provides its provider's adapter beneath these.
  Layer.effect(Sandbox, Effect.service(Sandbox)),
  // A deleted sandbox's ended sessions, read by the adapter just before its delete, are charged to the ledger and published to be sent.
  endedSessionsChargedOnDelete.pipe(Layer.provide(Layer.merge(webSqlClient, usageQueues))),
  usageQueues,
  FetchHttpClient.layer,
  webSqlClient,
  hostedEnvironment,
  billingEnvironment,
  githubApp,
  signInRevocationFromEnvironment.pipe(Layer.provide(githubApp)),
  settledTurnListener.pipe(
    Layer.provide(
      Layer.mergeAll(
        FetchHttpClient.layer,
        githubApp,
        hostedEnvironment,
        slackBot,
        apnsSender,
        blobStoreFromEnvironment,
      ),
    ),
  ),
  sentryAppFromEnvironment,
  integrationConnectFromEnvironment,
  slackBot,
  slackAppFromEnvironment,
  webLogger,
  syncFromEnvironment,
  bearerCallersLayer,
  pageLinksFromEnvironment,
  automationCadenceFromEnvironment,
  queuedTurnListener,
  pendingSwitchApplier,
  startedTurnListener.pipe(Layer.provide(apnsSender)),
  turnQueueFromEnvironment,
  sandboxReleasesFromEnvironment,
  agentWakeupsFromEnvironment,
  workspaceDriveBuildsFromEnvironment,
  githubDeliveryReadsFromEnvironment,
  voiceCallLeasesFromEnvironment,
  modelCatalogLayer.pipe(Layer.provide(Layer.merge(FetchHttpClient.layer, hostedEnvironment))),
  cursorModelCatalogLayer.pipe(
    Layer.provide(Layer.merge(FetchHttpClient.layer, hostedEnvironment)),
  ),
  pullRequestLinksLayer,
  productAnalyticsFromEnvironment.pipe(
    Layer.provide(Layer.mergeAll(FetchHttpClient.layer, hostedEnvironment, webSqlClient)),
  ),
  invitationMailFromEnvironment.pipe(Layer.provide(FetchHttpClient.layer)),
  welcomeMailFromEnvironment.pipe(Layer.provide(FetchHttpClient.layer)),
  onboardingEventsFromEnvironment.pipe(Layer.provide(FetchHttpClient.layer)),
  apnsSender,
  blobStoreFromEnvironment,
).pipe(Layer.provide(webConfigProvider));

/** What an effect run on a runtime over these services may require. */
export type WebServices = Layer.Success<typeof webServices>;

/**
 * How building those services can fail, which is a missing `DATABASE_URL`: the
 * layer names the database every deployed function reaches, so an invocation
 * on an instance configured without one is refused at the edge rather than at
 * whichever query ran first.
 */
export type WebServicesError = Layer.Error<typeof webServices>;
