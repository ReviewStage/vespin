import { HARNESS_INFO } from "@repo/features/agent-credentials-model";
import { percentWords } from "@repo/features/plan-usage-model";
import {
  meterPercent,
  meterWords,
  type UsageDisplayMode,
  type UsageWindow,
  usageDisplay,
  usageSidebarLines,
} from "@repo/features/usage-display";
import { heldValue } from "@repo/host/held-read";
import { PROGRESS_TONE, SidebarMeters, useMinute } from "@repo/ui";
import type { Ref } from "react";
import { usePreferencesWorkspace, useProviderKeys } from "../account-choices.js";
import { HarnessMark } from "../harness-mark.js";
import { usePlanUsageReread } from "../tasks/agent-payer.js";
import { USAGE_WORDS } from "../usage-plans.js";
import { useUsagePreferences } from "../usage-preferences.js";

const REREAD_MS = 5 * 60 * 1000;

export interface UsageStripShown {
  readonly mode: UsageDisplayMode;
  readonly lines: readonly (readonly UsageWindow[])[];
}

export function useUsageStrip(shown: boolean): UsageStripShown {
  const now = useMinute();
  const { held } = useProviderKeys(usePreferencesWorkspace());

  const display = usageDisplay(
    heldValue(held) ?? { subscriptions: [] },
    useUsagePreferences(),
    now,
  );

  const lines = shown ? usageSidebarLines(display) : [];
  usePlanUsageReread(lines.length > 0 && Math.floor(now / REREAD_MS));

  return { mode: display.mode, lines };
}

export function UsageStrip({
  ref,
  usage: { mode, lines },
  expanded,
  onClick,
}: {
  ref?: Ref<HTMLButtonElement> | undefined;
  usage: UsageStripShown;
  expanded?: boolean | undefined;
  onClick?: (() => void) | undefined;
}): React.JSX.Element {
  const ledByMark = lines.every((pins) => pins.every((pin) => pin.provider === pins[0]?.provider));

  const said = lines
    .flat()
    .map(
      ({ provider, row }) =>
        `${HARNESS_INFO[provider].name} ${row.label} ${meterWords(row.usedPercent, mode)}`,
    )
    .join(", ");

  return (
    <SidebarMeters
      ref={ref}
      label={`${USAGE_WORDS.TITLE}: ${said}`}
      expanded={expanded}
      onClick={onClick}
      lines={lines.map((pins, at) => {
        const provider = pins[0]?.provider;

        return {
          key: ledByMark && provider !== undefined ? provider : String(at),
          mark:
            ledByMark && provider !== undefined ? <HarnessMark provider={provider} /> : undefined,
          meters: pins.map(({ id, provider: each, row, unit }) => {
            const percent = meterPercent(row.usedPercent, mode);

            return {
              key: id,
              mark: ledByMark ? undefined : <HarnessMark provider={each} />,
              percent,
              tone: row.full === true ? PROGRESS_TONE.ATTENTION : PROGRESS_TONE.WORKING,
              words: percentWords(percent),
              unit,
            };
          }),
        };
      })}
    />
  );
}
