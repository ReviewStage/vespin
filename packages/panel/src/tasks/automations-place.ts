import type { RunsShown } from "@repo/features/automation-list-model";
import type { AutomationPresetName } from "@repo/features/automation-presets";

export const AUTOMATIONS_PAGE = {
  LIST: "list",
  RUNS: "runs",
  NEW: "new",
  EDIT: "edit",
} as const;

export type AutomationsPlace =
  | {
      readonly kind: typeof AUTOMATIONS_PAGE.LIST;
      readonly deleted?: string;
    }
  | { readonly kind: typeof AUTOMATIONS_PAGE.RUNS; readonly shown?: RunsShown }
  | {
      readonly kind: typeof AUTOMATIONS_PAGE.NEW;
      readonly preset?: AutomationPresetName;
      readonly target?: string;
      readonly proposal?: string;
    }
  | {
      readonly kind: typeof AUTOMATIONS_PAGE.EDIT;
      readonly automationId: string;
      readonly runId?: string;
      readonly created?: true;
    };

export function automationsTab(place: AutomationsPlace): boolean {
  return place.kind === AUTOMATIONS_PAGE.LIST || place.kind === AUTOMATIONS_PAGE.RUNS;
}
