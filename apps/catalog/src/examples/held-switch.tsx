import { SettingsRow, type SettingsRowControl, type SettingsRowDensity, Switch } from "@repo/ui";
import { useState } from "react";

export function HeldSwitch({
  label,
  control,
  on: initial = true,
}: {
  label: string;
  control: SettingsRowControl;
  on?: boolean | undefined;
}): React.JSX.Element {
  const [on, setOn] = useState(initial);

  return (
    <Switch
      checked={on}
      label={label}
      describedBy={control["aria-describedby"]}
      aria-invalid={control["aria-invalid"]}
      onChange={setOn}
    />
  );
}

export function SwitchRow({
  label,
  description,
  density,
  on,
}: {
  label: string;
  description?: string;
  density?: SettingsRowDensity;
  on?: boolean;
}): React.JSX.Element {
  return (
    <SettingsRow label={label} description={description} density={density}>
      {(control) => <HeldSwitch label={label} control={control} on={on} />}
    </SettingsRow>
  );
}
