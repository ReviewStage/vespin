import { CREDENTIAL_WORDS } from "@repo/features/agent-credentials-model";
import { type PlanUsageRow, percentWords } from "@repo/features/plan-usage-model";
import { untilText } from "@repo/features/time-format";
import { CardPart, MeterRow, type RowGround } from "@repo/ui-native";

export function PlanMeterRows({
  rows,
  now,
  ground,
  carded = false,
}: {
  readonly rows: readonly PlanUsageRow[];
  readonly now: number;
  readonly ground?: RowGround | undefined;
  readonly carded?: boolean | undefined;
}) {
  return rows.map(({ label, usedPercent, resetsAt, full, stopAtPercent }, at) => {
    const row = (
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
    );

    return carded ? (
      <CardPart key={label} underWords={at === 0}>
        {row}
      </CardPart>
    ) : (
      row
    );
  });
}
