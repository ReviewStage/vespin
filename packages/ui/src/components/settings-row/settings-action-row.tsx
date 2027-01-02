import type { ReactNode } from "react";
import { ICON_SIZE } from "../../icons/icon-size.js";
import { ExternalIcon } from "../../icons/lucide-glyphs.js";
import { CARD_PRESS_CORNER, CardPress } from "../card-press/card-press.js";
import { GlyphSlot } from "../glyph-slot/glyph-slot.js";
import { TEXT_ELEMENT, TEXT_TONE, TEXT_VARIANT, Text, type TextTone } from "../text/text.js";
import { SETTINGS_ROW_DENSITY, SettingsRow, SettingsRowValue } from "./settings-row.js";

function LeavesGlyph(): React.JSX.Element {
  return (
    <span className="ui-settings-link-row-glyph flex w-control flex-none justify-center">
      <GlyphSlot size={ICON_SIZE.MEDIUM}>
        <ExternalIcon />
      </GlyphSlot>
    </span>
  );
}

export function SettingsActionRow({
  leading,
  label,
  description,
  value,
  tone = TEXT_TONE.DEFAULT,
  busy = false,
  busyLabel,
  disabled = false,
  external = false,
  onPress,
}: {
  leading?: ReactNode;
  label: ReactNode;
  description?: ReactNode;
  value?: ReactNode;
  tone?: TextTone | undefined;
  busy?: boolean | undefined;
  busyLabel?: string | undefined;
  disabled?: boolean | undefined;
  external?: boolean | undefined;
  onPress?: (() => void) | undefined;
}): React.JSX.Element {
  return (
    <SettingsRow
      density={SETTINGS_ROW_DENSITY.LIST}
      leading={leading}
      label={
        <Text
          as={TEXT_ELEMENT.SPAN}
          variant={TEXT_VARIANT.INHERIT}
          tone={busy || disabled ? TEXT_TONE.MUTED : tone}
        >
          {label}
        </Text>
      }
      description={description}
      press={(ids) => (
        <CardPress
          label={busy ? busyLabel : undefined}
          labelledBy={busy && busyLabel !== undefined ? undefined : ids.labelId}
          aria-busy={busy || undefined}
          aria-disabled={busy || undefined}
          aria-describedby={ids["aria-describedby"]}
          corner={CARD_PRESS_CORNER.WITHIN}
          disabled={disabled}
          onPress={() => {
            if (!busy) onPress?.();
          }}
        >
          {null}
        </CardPress>
      )}
      end={external ? () => <LeavesGlyph /> : undefined}
    >
      {value === undefined ? undefined : () => <SettingsRowValue>{value}</SettingsRowValue>}
    </SettingsRow>
  );
}
