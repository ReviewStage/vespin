import { FAILURE_SURFACE } from "@repo/features/shown-failure";
import { searchAnchorProps } from "@repo/settings/settings-anchors";
import {
  SavedTick,
  SettingsRow,
  type SettingsRowDensity,
  type SettingsRowIndent,
  Switch,
} from "@repo/ui";
import { ReplayWords } from "@repo/ui/session-replay-marks";
import { refusalShown } from "../failure-report.js";
import { replayMaskedError } from "./marks.js";
import { type RowChange, useSettledWrite } from "./row-write.js";

export function SwitchRow({
  label,
  switchLabel = label,
  labelReplayUnmasked = false,
  labelReplayMasked = false,
  mark,
  detail,
  checked,
  anchor,
  disabled,
  locked,
  density,
  indent,
  leading,
  before,
  write,
  onChange,
}: RowChange<boolean> & {
  label: string;
  switchLabel?: string | undefined;
  labelReplayUnmasked?: boolean | undefined;
  labelReplayMasked?: boolean | undefined;
  mark?: React.ReactNode;
  detail?: React.ReactNode;
  checked: boolean;
  anchor?: string;
  disabled?: boolean;
  locked?: string | undefined;
  density?: SettingsRowDensity | undefined;
  indent?: SettingsRowIndent | undefined;
  leading?: React.ReactNode;
  before?: React.ReactNode;
}): React.JSX.Element {
  const ahead = write?.ahead;
  useSettledWrite(write, checked);
  const run = write === undefined ? onChange : write.run;

  return (
    <SettingsRow
      label={
        <>
          <ReplayWords unmasked={labelReplayUnmasked} masked={labelReplayMasked}>
            {label}
          </ReplayWords>
          {mark === undefined ? null : <> {mark}</>}
        </>
      }
      adornment={<SavedTick saves={write?.savedAt ?? 0} />}
      description={detail}
      error={replayMaskedError(refusalShown(write?.refusal, FAILURE_SURFACE.SETTING_WRITE))}
      density={density}
      indent={indent}
      leading={leading}
      labelsControl
    >
      {(control) => (
        <>
          {before}
          <Switch
            id={control.controlId}
            {...(anchor === undefined ? undefined : searchAnchorProps(anchor))}
            checked={ahead === undefined ? checked : ahead.value}
            label={switchLabel}
            describedBy={control["aria-describedby"]}
            aria-invalid={control["aria-invalid"]}
            disabled={disabled}
            locked={locked}
            onChange={(next) => run(next)}
          />
        </>
      )}
    </SettingsRow>
  );
}
