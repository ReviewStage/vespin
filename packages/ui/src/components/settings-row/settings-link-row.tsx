import { type ComponentProps, type ReactNode, useId } from "react";
import { ICON_SIZE } from "../../icons/icon-size.js";
import { ForwardIcon } from "../../icons/lucide-glyphs.js";
import type { ShownError } from "../../reported-failure.js";
import { CARD_PRESS_CORNER, CardPress } from "../card-press/card-press.js";
import { GlyphSlot } from "../glyph-slot/glyph-slot.js";
import {
  SETTINGS_ROW_CONTROLS,
  SettingsAttentionMark,
  SettingsRow,
  type SettingsRowControl,
  type SettingsRowControls,
  type SettingsRowDensity,
  type SettingsRowIndent,
  type SettingsRowLead,
} from "./settings-row.js";

type SettingsLinkRowPress = Pick<
  ComponentProps<typeof CardPress>,
  | "aria-controls"
  | "aria-expanded"
  | "aria-haspopup"
  | "contextMenu"
  | "onClick"
  | "onOpenInTab"
  | "onPointerEnter"
  | "roving"
>;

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
  warning,
  error,
  indent,
  density,
  lead,
  onOpen,
  press,
  controls = SETTINGS_ROW_CONTROLS.BESIDE_UNTIL_NARROW,
  control,
}: {
  label: ReactNode;
  description?: ReactNode;
  leading?: ReactNode;
  adornment?: ReactNode;
  warning?: string | undefined;
  error?: ShownError | undefined;
  indent?: SettingsRowIndent | undefined;
  density?: SettingsRowDensity | undefined;
  lead?: SettingsRowLead | undefined;
  onOpen?: (() => void) | undefined;
  press?: SettingsLinkRowPress | undefined;
  controls?: SettingsRowControls | undefined;
  control?: ((control: SettingsRowControl) => ReactNode) | undefined;
}): React.JSX.Element {
  const warningId = useId();

  return (
    <SettingsRow
      label={label}
      description={description}
      leading={leading}
      adornment={adornment}
      error={error}
      indent={indent}
      density={density}
      lead={lead}
      controls={controls}
      press={(ids) => (
        <CardPress
          {...press}
          labelledBy={ids.labelId}
          aria-describedby={
            warning === undefined
              ? ids["aria-describedby"]
              : [warningId, ids["aria-describedby"]].filter(Boolean).join(" ")
          }
          corner={CARD_PRESS_CORNER.WITHIN}
          onPress={() => onOpen?.()}
        >
          {null}
        </CardPress>
      )}
      end={() => (
        <>
          {warning === undefined ? null : (
            <span id={warningId} className="flex flex-none">
              <SettingsAttentionMark note={warning} />
            </span>
          )}
          <OpenGlyph />
        </>
      )}
    >
      {control}
    </SettingsRow>
  );
}
