import type { ReactNode } from "react";
import { ICON_SIZE } from "../../icons/icon-size.js";
import { ForwardIcon } from "../../icons/lucide-glyphs.js";
import type { ShownError } from "../../reported-failure.js";
import { CARD_PRESS_CORNER, CardPress } from "../card-press/card-press.js";
import { GlyphSlot } from "../glyph-slot/glyph-slot.js";
import {
  SETTINGS_ROW_CONTROLS,
  SettingsRow,
  type SettingsRowControl,
  type SettingsRowDensity,
  type SettingsRowIndent,
  type SettingsRowLead,
} from "./settings-row.js";

function OpenGlyph(): React.JSX.Element {
  return (
    <span className="ui-settings-link-row-glyph flex w-control flex-none justify-center">
      <GlyphSlot size={ICON_SIZE.MEDIUM}>
        <ForwardIcon />
      </GlyphSlot>
    </span>
  );
}

export function SettingsLinkRow({
  label,
  description,
  leading,
  adornment,
  error,
  density,
  indent,
  lead,
  landed,
  onOpen,
  control,
}: {
  label: ReactNode;
  description?: ReactNode;
  leading?: ReactNode;
  adornment?: ReactNode;
  error?: ShownError | undefined;
  density?: SettingsRowDensity | undefined;
  indent?: SettingsRowIndent | undefined;
  lead?: SettingsRowLead | undefined;
  landed?: boolean | undefined;
  onOpen: () => void;
  control?: ((control: SettingsRowControl) => ReactNode) | undefined;
}): React.JSX.Element {
  return (
    <SettingsRow
      label={label}
      description={description}
      leading={leading}
      adornment={adornment}
      error={error}
      density={density}
      indent={indent}
      lead={lead}
      landed={landed}
      controls={SETTINGS_ROW_CONTROLS.BESIDE_UNTIL_NARROW}
      press={(ids) => (
        <CardPress
          labelledBy={ids.labelId}
          aria-describedby={ids["aria-describedby"]}
          corner={CARD_PRESS_CORNER.WITHIN}
          onPress={() => onOpen()}
        >
          {null}
        </CardPress>
      )}
      end={() => <OpenGlyph />}
    >
      {control}
    </SettingsRow>
  );
}
