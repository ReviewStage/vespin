import { AUTOMATION_PRESET, type AutomationPresetName } from "@repo/features/automation-presets";
import { AUTOMATION_SCOPE, type AutomationSummary } from "@repo/features/automation-wire";
import type { WorkspaceExperiment } from "@repo/settings";
import { GLYPH, type Glyph } from "@repo/ui-native";

export interface AutomationSuggestion {
  readonly preset: AutomationPresetName;
  readonly symbol: Glyph;
  readonly experiment?: WorkspaceExperiment;
  readonly sentry?: boolean;
}

export const AUTOMATION_SUGGESTIONS: readonly AutomationSuggestion[] = [
  { preset: AUTOMATION_PRESET.MEMORY_DIGEST, symbol: GLYPH.MEMORY },
  { preset: AUTOMATION_PRESET.RED_MAIN_TRIAGE, symbol: GLYPH.BRANCH },
  { preset: AUTOMATION_PRESET.SENTRY_ALERT_INVESTIGATION, symbol: GLYPH.FAILED, sentry: true },
];

export function takenPresets(listed: readonly AutomationSummary[]): ReadonlySet<string> {
  return new Set(
    listed.flatMap((automation) =>
      (automation.mine === true || automation.scope === AUTOMATION_SCOPE.WORKSPACE) &&
      automation.preset !== undefined &&
      automation.preset !== null
        ? [automation.preset]
        : [],
    ),
  );
}
