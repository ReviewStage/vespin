import { CREDENTIAL_WORDS } from "@repo/features/agent-credentials-model";
import { type PlanUsageRow, percentWords } from "@repo/features/plan-usage-model";
import { untilText } from "@repo/features/time-format";
import { MeterRow, type RowGround } from "@repo/ui-native";

export function PlanMeterRows({
  rows,
  now,
  ground,
}: {
  readonly rows: readonly PlanUsageRow[];
  readonly now: number;
  readonly ground?: RowGround | undefined;
}) {
  return rows.map(({ label, usedPercent, resetsAt, full, stopAtPercent }) => (
    <MeterRow
      key={label}
      ground={ground}
      label={label}
      value={percentWords(usedPercent)}
      share={usedPercent / 100}
      full={full === true}
      mark={
        stopAtPercent === undefined
          ? undefined
          : {
              share: stopAtPercent / 100,
              heard: `${CREDENTIAL_WORDS.STOPS_AT} ${percentWords(stopAtPercent)}`,
            }
      }
      line={resetsAt === undefined ? undefined : `Resets ${untilText(resetsAt, now)}`}
    />
  ));
}
