import { CREDENTIAL_WORDS } from "@repo/features/agent-credentials-model";
import type { PlanUsageRow } from "@repo/features/plan-usage-model";
import { untilText } from "@repo/features/time-format";
import { meterPercent, meterWords, USAGE_DISPLAY_MODE } from "@repo/features/usage-display";
import { type MeterPin, MeterRow } from "@repo/ui-native";
import { useUsageDisplayMode } from "./usage-preferences.js";

interface PlanMeterRow extends PlanUsageRow {
  readonly pin?: MeterPin | undefined;
}

export function PlanMeterRows({
  rows,
  now,
}: {
  readonly rows: readonly PlanMeterRow[];
  readonly now: number;
}) {
  const mode = useUsageDisplayMode();

  return rows.map(({ label, usedPercent, resetsAt, full, stopAtPercent, pin }) => (
    <MeterRow
      key={label}
      label={label}
      value={meterWords(usedPercent, mode)}
      share={meterPercent(usedPercent, mode) / 100}
      full={full === true}
      spent={mode === USAGE_DISPLAY_MODE.REMAINING && meterPercent(usedPercent, mode) === 0}
      mark={
        stopAtPercent === undefined
          ? undefined
          : {
              share: meterPercent(stopAtPercent, mode) / 100,
              heard: `${CREDENTIAL_WORDS.STOPS_AT} ${meterWords(stopAtPercent, mode)}`,
            }
      }
      line={resetsAt === undefined ? undefined : `Resets ${untilText(resetsAt, now)}`}
      pin={pin}
    />
  ));
}
