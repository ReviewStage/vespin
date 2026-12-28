import type { ReactNode } from "react";
import { CARD_PRESS_CORNER, CardPress } from "../card-press/card-press.js";
import { TEXT_ELEMENT, TEXT_TONE, TEXT_VARIANT, Text, type TextTone } from "../text/text.js";
import { SETTINGS_ROW_DENSITY, SettingsRow, SettingsRowValue } from "./settings-row.js";

export function SettingsActionRow({
  label,
  description,
  value,
  tone = TEXT_TONE.DEFAULT,
  disabled = false,
  onPress,
}: {
  label: string;
  description?: ReactNode;
  value?: ReactNode;
  tone?: TextTone | undefined;
  disabled?: boolean | undefined;
  onPress?: (() => void) | undefined;
}): React.JSX.Element {
  return (
    <SettingsRow
      density={SETTINGS_ROW_DENSITY.LIST}
      label={
        <Text
          as={TEXT_ELEMENT.SPAN}
          variant={TEXT_VARIANT.INHERIT}
          tone={disabled ? TEXT_TONE.MUTED : tone}
        >
          {label}
        </Text>
      }
      description={description}
      press={(ids) => (
        <CardPress
          labelledBy={ids.labelId}
          aria-describedby={ids["aria-describedby"]}
          corner={CARD_PRESS_CORNER.WITHIN}
          disabled={disabled}
          onPress={() => onPress?.()}
        >
          {null}
        </CardPress>
      )}
    >
      {value === undefined ? undefined : () => <SettingsRowValue>{value}</SettingsRowValue>}
    </SettingsRow>
  );
}
