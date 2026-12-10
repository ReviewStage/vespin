import { integrationAutomationsOn } from "@repo/database/models/automation-store";
import { AUTOMATION_FIRING, AUTOMATION_TRIGGER } from "@repo/features/automation-wire";
import {
  type TriggerEvent,
  type TriggerProvider,
  triggerEventFilters,
} from "@repo/features/trigger-catalog";
import { Effect } from "effect";
import { AutomationCadence } from "../automations/automation-cadence.js";
import { integrationFiltersMatch, type NormalizedEvent } from "./trigger-source.js";

const MAXIMUM_AUTOMATIONS = 100;

export const integrationEventHeard = Effect.fnUntraced(function* (
  provider: TriggerProvider,
  organizationId: string,
  event: TriggerEvent,
) {
  const listening = yield* integrationAutomationsOn(organizationId, provider, event, 1);

  return listening.length > 0;
});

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
  const applied = triggerEventFilters(provider, event.event);
  let queued = 0;

  for (const automation of listening) {
    const { trigger } = automation;

    if (trigger.kind !== AUTOMATION_TRIGGER.INTEGRATION) continue;

    if (!integrationFiltersMatch(trigger.filters, event.attributes, applied)) continue;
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
