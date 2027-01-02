import { searchAnchorProps } from "@repo/settings/settings-anchors";
import {
  CHOICE_BAR_LOOK,
  ChoiceBar,
  SavedTick,
  SETTINGS_ROW_REACH,
  Select,
  SettingsRow,
  type SettingsRowControls,
  usePhoneSettingsRows,
} from "@repo/ui";
import type { ShownError } from "@repo/ui/reported-failure";

export function ChoiceRow<Value extends string>({
  label,
  detail,
  saves = 0,
  error,
  items,
  value,
  anchor,
  controls,
  onChange,
}: {
  label: string;
  detail?: React.ReactNode;
  saves?: number | undefined;
  error?: ShownError | undefined;
  items: readonly { readonly value: Value; readonly label: string }[];
  value: Value;
  anchor?: string | undefined;
  controls?: SettingsRowControls | undefined;
  onChange: (value: Value) => void;
}): React.JSX.Element {
  const phone = usePhoneSettingsRows();
  const anchored = anchor === undefined ? undefined : searchAnchorProps(anchor);

  return (
    <SettingsRow
      label={label}
      adornment={<SavedTick saves={saves} />}
      description={detail}
      error={error}
      controls={controls}
      reach={SETTINGS_ROW_REACH.VALUE}
    >
      {(control) =>
        phone ? (
          <Select
            {...anchored}
            aria-label={label}
            aria-describedby={control["aria-describedby"]}
            aria-invalid={control["aria-invalid"]}
            className="w-auto max-w-full"
            value={value}
            options={items}
            onChange={(next) => {
              const picked = items.find((item) => item.value === next);

              if (picked !== undefined) onChange(picked.value);
            }}
          />
        ) : (
          <ChoiceBar
            label={label}
            items={items}
            value={value}
            look={CHOICE_BAR_LOOK.SEGMENTED}
            {...anchored}
            onChange={onChange}
          />
        )
      }
    </SettingsRow>
  );
}
