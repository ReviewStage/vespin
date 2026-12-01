/**
 * trigger-queue.ts -- one integration event queued as the runs of its workspace's automations listening for it whose filters it passes.
 *
 * Every provider's event ends here, whichever route heard it: Sentry's
 * through the trigger ingress (`trigger-ingress-app.ts`), Slack's through
 * our Slack bot's (`../slack/slack-trigger.ts`). Each run is published
 * under the event's own key, which a redelivery's run is recorded under
 * once, and carries the event's subject and its summary, never what the
 * provider sent; the automation-runs queue's consumer records and starts
 * it (`automation-run-consumer.ts`).
 */

import { integrationAutomationsOn } from "@repo/database/models/automation-store";
import { AUTOMATION_FIRING, AUTOMATION_TRIGGER } from "@repo/features/automation-wire";
import type { TriggerEvent, TriggerProvider } from "@repo/features/trigger-catalog";
import { Effect } from "effect";
import { AutomationCadence } from "../automations/automation-cadence.js";
import { integrationFiltersMatch, type NormalizedEvent } from "./trigger-source.js";

/** The most automations one event queues runs for, of those listening for it. */
const MAXIMUM_AUTOMATIONS = 100;

/** Whether any enabled automation of the workspace listens for the provider's event, so a source reads more of it only where one does. */
export const integrationEventHeard = Effect.fnUntraced(function* (
  provider: TriggerProvider,
  organizationId: string,
  event: TriggerEvent,
) {
  const listening = yield* integrationAutomationsOn(organizationId, provider, event, 1);

  return listening.length > 0;
});

/** The runs one event queues in its workspace: one for each automation listening for it whose filters it passes. */
export const queueIntegrationEvent = Effect.fnUntraced(function* (
  provider: TriggerProvider,
  organizationId: string,
  event: NormalizedEvent,
  firedAt: number,
) {
  const listening = yield* integrationAutomationsOn(
    organizationId,
    provider,
    event.event,
    MAXIMUM_AUTOMATIONS,
  );

  const cadence = yield* AutomationCadence;
  let queued = 0;

  for (const automation of listening) {
    const { trigger } = automation;

    if (trigger.kind !== AUTOMATION_TRIGGER.INTEGRATION) continue;

    if (!integrationFiltersMatch(trigger.filters, event.attributes)) continue;
    yield* cadence.publish({
      automationId: automation.id,
      dedupeKey: event.dedupeKey,
      firing: {
        kind: AUTOMATION_FIRING.INTEGRATION,
        provider,
        event: event.event,
        subject: event.subject,
      },
      payload: event.summary,
      firedAt,
    });
    queued += 1;
  }

  return queued;
});
