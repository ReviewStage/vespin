import {
  AUTOMATION_FIRING,
  type AutomationFiring,
  type AutomationTrigger,
} from "./automation-wire.js";
import { INTEGRATION_PROVIDER, type IntegrationProvider } from "./integration-wire.js";

export const FIRING_MARK = {
  PROVIDER: "provider",
  SCHEDULE: "schedule",
  WEBHOOK: "webhook",
  MANUAL: "manual",
} as const;

export type FiringMark =
  | { readonly kind: typeof FIRING_MARK.PROVIDER; readonly provider: IntegrationProvider }
  | {
      readonly kind:
        | typeof FIRING_MARK.SCHEDULE
        | typeof FIRING_MARK.WEBHOOK
        | typeof FIRING_MARK.MANUAL;
    };

export function firingMark(of: AutomationFiring | AutomationTrigger): FiringMark {
  switch (of.kind) {
    case AUTOMATION_FIRING.GITHUB:
      return { kind: FIRING_MARK.PROVIDER, provider: INTEGRATION_PROVIDER.GITHUB };
    case AUTOMATION_FIRING.INTEGRATION:
      return { kind: FIRING_MARK.PROVIDER, provider: of.provider };
    case AUTOMATION_FIRING.WEBHOOK:
      return { kind: FIRING_MARK.WEBHOOK };
    case AUTOMATION_FIRING.MANUAL:
      return { kind: FIRING_MARK.MANUAL };
    case AUTOMATION_FIRING.SCHEDULE:
      return { kind: FIRING_MARK.SCHEDULE };
  }
}
