import type { ReactNode } from "react";
import { GLYPH } from "../../icons/icons.js";
import { BUTTON_SIZE, BUTTON_VARIANT, IconButton } from "../button/button.js";
import { GLYPH_INK, GlyphSlot } from "../glyph-slot/glyph-slot.js";
import { LIST_ROW_META, LIST_VARIANT, List, ListRow } from "../list-row/list-row.js";

export const SETUP_CARD_WORDS = {
  SETTINGS: "Open in Settings",
  DISMISS: "Not now",
  DONE: "Done",
} as const;

export function SetupCard({
  label,
  leading,
  title,
  titleReplayMasked = false,
  description,
  actions,
  muted = false,
  done = false,
  onSettings,
  onDismiss,
}: {
  label: string;
  leading: ReactNode;
  title: ReactNode;
  titleReplayMasked?: boolean | undefined;
  description?: ReactNode;
  actions?: ReactNode;
  muted?: boolean | undefined;
  done?: boolean | undefined;
  onSettings?: (() => void) | undefined;
  onDismiss?: (() => void) | undefined;
}): React.JSX.Element {
  return (
    <List label={label} variant={LIST_VARIANT.CARD} fingerTall>
      <ListRow
        leading={leading}
        title={title}
        titleReplayMasked={titleReplayMasked}
        description={description}
        muted={muted}
        meta={
          done ? (
            <GlyphSlot ink={GLYPH_INK.COMPLETE} label={SETUP_CARD_WORDS.DONE}>
              <GLYPH.DONE />
            </GlyphSlot>
          ) : undefined
        }
        metaAt={LIST_ROW_META.TITLE}
        actions={
          <>
            {actions}
            {onSettings === undefined ? null : (
              <IconButton
                variant={BUTTON_VARIANT.QUIET}
                size={BUTTON_SIZE.COMPACT}
                icon={<GLYPH.SETTINGS />}
                label={SETUP_CARD_WORDS.SETTINGS}
                onClick={onSettings}
              />
            )}
            {onDismiss === undefined ? null : (
              <IconButton
                variant={BUTTON_VARIANT.QUIET}
                size={BUTTON_SIZE.COMPACT}
                icon={<GLYPH.CLOSE />}
                label={SETUP_CARD_WORDS.DISMISS}
                onClick={onDismiss}
              />
            )}
          </>
        }
      />
    </List>
  );
}
