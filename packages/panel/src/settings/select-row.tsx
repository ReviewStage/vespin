import { FAILURE_SURFACE } from "@repo/features/shown-failure";
import { searchAnchorProps } from "@repo/settings/settings-anchors";
import {
  CHIP_WIDTH,
  type ChipWidth,
  type FootRow,
  type RowActions,
  SavedTick,
  Select,
  SettingsRow,
  type SettingsRowDensity,
  type SettingsRowIndent,
} from "@repo/ui";
import type { ShownError } from "@repo/ui/reported-failure";
import { refusalShown } from "../failure-report.js";
import { replayMaskedError } from "./marks.js";
import { FIELD_WIDTH, PickerRow } from "./picker-row.js";
import { type RowChange, useSettledWrite } from "./row-write.js";

const NO_MATCH = "No options match";

export function SelectRow<Value extends string | number>({
  label,
  detail,
  value,
  options,
  parse,
  placeholder,
  anchor,
  busy: restBusy,
  locked,
  density,
  indent,
  leading,
  width = CHIP_WIDTH.FIELD,
  error,
  action,
  foot,
  pickOther,
  write,
  onChange,
}: RowChange<Value> & {
  label: string;
  detail?: React.ReactNode;
  value: Value;
  options: readonly {
    value: Value;
    label: string;
    faces?: React.ReactNode;
    icon?: React.ReactNode;
    hint?: string | undefined;
    tag?: string | undefined;
    disabled?: string | undefined;
    section?: string | undefined;
    masked?: boolean | undefined;
    actions?: RowActions | undefined;
  }[];
  parse: (raw: string) => Value | undefined;
  placeholder?: string | undefined;
  anchor?: string;
  busy?: boolean;
  locked?: string | undefined;
  density?: SettingsRowDensity | undefined;
  indent?: SettingsRowIndent | undefined;
  leading?: React.ReactNode;
  width?: ChipWidth | undefined;
  error?: ShownError | undefined;
  action?: React.ReactNode;
  foot?: readonly FootRow[] | undefined;
  pickOther?: ((id: string) => boolean) | undefined;
}): React.JSX.Element {
  const run = write === undefined ? onChange : write.run;
  const ahead = write?.ahead;
  useSettledWrite(write, value);
  const shown = ahead === undefined ? value : ahead.value;
  const chosen = options.find((option) => option.value === shown);
  const refused = refusalShown(write?.refusal, FAILURE_SURFACE.SETTING_WRITE) ?? error;

  const pick = (id: string) => {
    if (pickOther?.(id) === true) return;
    const next = parse(id);

    if (next !== undefined) run(next);
  };

  if (placeholder === undefined && foot === undefined)
    return (
      <SettingsRow
        density={density}
        indent={indent}
        leading={leading}
        label={label}
        adornment={<SavedTick saves={write?.savedAt ?? 0} />}
        description={detail}
        error={replayMaskedError(refused)}
      >
        {(control) => (
          <>
            <Select
              {...(anchor ? searchAnchorProps(anchor) : undefined)}
              aria-label={label}
              aria-describedby={control["aria-describedby"]}
              aria-invalid={control["aria-invalid"]}
              className={FIELD_WIDTH[width]}
              disabled={write?.busy === true || Boolean(restBusy)}
              locked={locked}
              value={String(shown)}
              placeholder={String(shown)}
              options={options.map((option) => ({
                value: String(option.value),
                label: option.label,
                icon: option.faces ?? option.icon,
                description: option.disabled ?? option.hint,
                disabled: option.disabled !== undefined,
                masked: option.masked,
                act: option.tag,
              }))}
              onChange={pick}
            />
            {action}
          </>
        )}
      </SettingsRow>
    );

  return (
    <PickerRow
      label={label}
      detail={detail}
      saves={write?.savedAt}
      error={refused}
      density={density}
      indent={indent}
      leading={leading}
      width={width}
      action={action}
      value={String(shown)}
      valueLabel={chosen?.label ?? String(shown)}
      valueReplayMasked={chosen?.masked === true}
      valueIcon={chosen?.faces ?? chosen?.icon}
      rows={options.map((option) => ({
        id: String(option.value),
        label: option.label,
        ...(option.faces === undefined ? undefined : { faces: option.faces }),
        ...(option.icon === undefined ? undefined : { icon: option.icon }),
        ...(option.hint === undefined ? undefined : { detail: option.hint, detailUnder: true }),
        ...(option.tag === undefined ? undefined : { detail: option.tag }),
        disabled: option.disabled,
        section: option.section,
        replayMasked: option.masked,
        actions: option.actions,
      }))}
      foot={foot}
      placeholder={placeholder}
      noMatch={NO_MATCH}
      replayUnmasked
      anchor={anchor}
      disabled={write?.busy === true || Boolean(restBusy)}
      locked={locked}
      onPick={pick}
    />
  );
}
