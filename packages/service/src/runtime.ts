import { SandboxRegistry, VercelSnapshots } from "@repo/sandbox";
import { SandboxSessions } from "@repo/sandbox/vercel-usage";
import { ConfigProvider, Effect, Layer, Logger } from "effect";
import { FetchHttpClient } from "effect/http";
import { invitationMailFromEnvironment } from "./accounts/invitation-mail.js";
import { onboardingEventsFromEnvironment } from "./accounts/onboarding-events.js";
import { welcomeMailFromEnvironment } from "./accounts/welcome-mail.js";
import { baseSnapshotBuildsFromEnvironment } from "./agents/base-snapshots.js";
import { agentWakeupsFromEnvironment } from "./agents/coder-host/agent-wakeups.js";
import { settledTurnListener } from "./agents/coder-host/settled-turns.js";
import { startedTurnListener } from "./agents/coder-host/started-turns.js";
import { queuedTurnListener, turnQueueFromEnvironment } from "./agents/coder-host/turn-delivery.js";
import { settledTurnOutbox } from "./agents/durable-agent/due-check-outbox.js";
import { durableTurnsGateFromEnvironment } from "./agents/durable-agent/rollout-gate.js";
import { inProcessTurnSettledStarts } from "./agents/durable-agent/turn-settled-starts.js";
import { HostSandbox } from "./agents/machine/host-sandbox.js";
import { sandboxReleasesFromEnvironment } from "./agents/session-sandboxes.js";
import { bearerCallersLayer } from "./auth/bearer-callers.js";
import { signInRevocationFromEnvironment } from "./auth/sign-in-revocation.js";
import { automationCadenceFromEnvironment } from "./automations/automation-cadence.js";
import { billingEnvironment } from "./billing/billing-environment.js";
import {
  endedSessionsChargedOnDelete,
  usageQueuesFromEnvironment,
} from "./billing/usage-queues.js";
import { webSqlClient } from "./db/sql-client.js";
import { dueCheckListener, dueChecksFromEnvironment } from "./due-checks/due-checks.js";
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
import { slackInboundFromEnvironment } from "./slack/slack-events-app.js";
import { blobStoreFromEnvironment, publicBlobStoreFromEnvironment } from "./storage/blob-store.js";
import { syncFromEnvironment } from "./sync/hub.js";
import { lookLane } from "./sync/lane.js";
import { syncTail } from "./sync/tail.js";
import { linearAppFromEnvironment } from "./triggers/linear/linear-app-config.js";
import { sentryAppFromEnvironment } from "./triggers/sentry/sentry-app-config.js";
import { voiceCallLeasesFromEnvironment } from "./voice/voice-call-lease.js";

const webConfigProvider = ConfigProvider.layer(Effect.sync(() => ConfigProvider.fromEnv()));

const webLogger = Logger.layer([Logger.consoleJson, Logger.tracerLogger, sentryLogger]);

const githubApp = githubAppFromEnvironment.pipe(
  Layer.provide(
    Layer.mergeAll(
      hostedEnvironment,
      FetchHttpClient.layer,
      githubHoldStoreLayer.pipe(Layer.provide(webSqlClient)),
    ),
  ),
);

const slackBot = slackBotFromEnvironment.pipe(
  Layer.provide(Layer.merge(FetchHttpClient.layer, integrationConnectFromEnvironment)),
);

const apnsSender = apnsSenderFromEnvironment.pipe(Layer.provide(apnsHttp2Transport));

const sandboxSessionsHanded = Layer.effect(SandboxSessions, Effect.service(SandboxSessions));

const usageQueues = usageQueuesFromEnvironment.pipe(
  Layer.provide(
    Layer.mergeAll(webSqlClient, FetchHttpClient.layer, billingEnvironment, sandboxSessionsHanded),
  ),
);

export const webServices = Layer.mergeAll(
  Layer.effect(SandboxRegistry, Effect.service(SandboxRegistry)),
  Layer.effect(VercelSnapshots, Effect.service(VercelSnapshots)),
  Layer.effect(HostSandbox, Effect.service(HostSandbox)),
  sandboxSessionsHanded,
  endedSessionsChargedOnDelete.pipe(
    Layer.provide(Layer.mergeAll(webSqlClient, usageQueues, sandboxSessionsHanded)),
  ),
  usageQueues,
  FetchHttpClient.layer,
  webSqlClient,
  hostedEnvironment,
  billingEnvironment,
  githubApp,
  signInRevocationFromEnvironment.pipe(Layer.provide(githubApp)),
  Layer.mergeAll(settledTurnListener, inProcessTurnSettledStarts).pipe(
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
  settledTurnOutbox,
  sentryAppFromEnvironment,
  linearAppFromEnvironment,
  integrationConnectFromEnvironment,
  slackBot,
  slackAppFromEnvironment,
  webLogger,
  syncFromEnvironment,
  syncTail.pipe(Layer.provide(webSqlClient)),
  lookLane,
  bearerCallersLayer,
  pageLinksFromEnvironment,
  automationCadenceFromEnvironment,
  queuedTurnListener,
  startedTurnListener.pipe(Layer.provide(apnsSender)),
  turnQueueFromEnvironment,
  sandboxReleasesFromEnvironment,
  agentWakeupsFromEnvironment,
  durableTurnsGateFromEnvironment,
  dueChecksFromEnvironment,
  dueCheckListener.pipe(
    Layer.provide(
      Layer.mergeAll(webSqlClient, FetchHttpClient.layer, apnsSender, blobStoreFromEnvironment),
    ),
  ),
  baseSnapshotBuildsFromEnvironment,
  githubDeliveryReadsFromEnvironment,
  slackInboundFromEnvironment,
  voiceCallLeasesFromEnvironment,
  modelCatalogLayer,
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
  publicBlobStoreFromEnvironment,
).pipe(Layer.provide(webConfigProvider));

export type WebServices = Layer.Success<typeof webServices>;

export type WebServicesError = Layer.Error<typeof webServices>;
