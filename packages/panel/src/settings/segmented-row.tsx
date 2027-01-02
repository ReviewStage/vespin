import { CHOICE_BAR_LOOK, ChoiceBar, SETTINGS_ROW_DENSITY, SettingsRow } from "@repo/ui";

export function SegmentedRow<Value extends string>({
  label,
  detail,
  value,
  options,
  onChange,
}: {
  label: string;
  detail?: string | undefined;
  value: Value;
  options: readonly { readonly value: Value; readonly label: string }[];
  onChange: (value: Value) => void;
}): React.JSX.Element {
  return (
    <SettingsRow density={SETTINGS_ROW_DENSITY.COMPACT} label={label} description={detail}>
      {() => (
        <ChoiceBar
          label={label}
          items={options}
          value={value}
          look={CHOICE_BAR_LOOK.SEGMENTED}
          onChange={onChange}
        />
      )}
    </SettingsRow>
  );
}
