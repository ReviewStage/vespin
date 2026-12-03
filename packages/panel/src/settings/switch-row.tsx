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

/**
 * A settings switch: `@repo/ui`'s `SettingsRow` holding its `Switch`, the
 * row's name, optional why, and the thumb. The visible name is the switch's
 * own name and the why is its description, so a reader hears the words a
 * sighted hand clicks. A switch that writes takes its caller's write
 * (`row-write.ts`) and flips at once, drawing the value its newest write
 * asks for, until the stored value agrees; a write the store refuses puts
 * the switch back and says why under the row, in its error line, as a
 * pop-up's refusal is said (`SelectRow`), and the switch never rests
 * disabled for a write (Dean, 2026-10-23). A
 * switch that only changes a draft takes a plain change. A switch the reader
 * may not change is locked, its why its tooltip.
 */
export function SwitchRow({
  label,
  switchLabel = label,
  labelReplayUnmasked = false,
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
  /** What the switch itself is named, where the row's name alone would not say what it turns: the row's name where none is given. */
  switchLabel?: string | undefined;
  /** Whether its name is the app's own words, which a screen recording shows as they read; masked where none is named. */
  labelReplayUnmasked?: boolean | undefined;
  /** The why under the name: words, and where a row needs one, a link among them. */
  detail?: React.ReactNode;
  checked: boolean;
  /** The id a pressed search result lands on: marked on the switch itself, which then takes the keyboard. */
  anchor?: string;
  /** Whether the switch rests for a reason of its caller's; a write in flight never rests it. */
  disabled?: boolean;
  /** Why the reader may not change it, where they may not, said as its tooltip (`Switch`'s `locked`). */
  locked?: string | undefined;
  /** How the row stands; in a settings card where none is named. */
  density?: SettingsRowDensity | undefined;
  /** Whether the row stands inset under the row above, one of its things. */
  indent?: SettingsRowIndent | undefined;
  /** The glyph the row leads with, where what it sets has one. */
  leading?: React.ReactNode;
  /** What stands before the switch: the chevron of the rows it folds open, so the switch keeps its place whether one stands or not. */
  before?: React.ReactNode;
}): React.JSX.Element {
  const ahead = write?.ahead;
  useSettledWrite(write, checked);
  const run = write === undefined ? onChange : write.run;

  return (
    <SettingsRow
      label={<ReplayWords unmasked={labelReplayUnmasked}>{label}</ReplayWords>}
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
