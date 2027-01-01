import {
  BUTTON_SIZE,
  BUTTON_VARIANT,
  GLYPH_INK,
  GlyphSlot,
  IconButton,
  LIST_ROW_ACTIONS,
  LIST_ROW_TITLE_LINES,
  LIST_VARIANT,
  List,
  ListRow,
} from "@repo/ui";
import { GLYPH } from "@repo/ui/icons";
import type { ReactNode } from "react";

const SETUP_CARD_WORDS = {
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
  descriptionWraps = false,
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
  descriptionWraps?: boolean | undefined;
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
        titleLines={done ? LIST_ROW_TITLE_LINES.ONE : LIST_ROW_TITLE_LINES.TWO}
        descriptionWraps={descriptionWraps || !done}
        muted={muted}
        actionsAt={done ? LIST_ROW_ACTIONS.ALWAYS : LIST_ROW_ACTIONS.UNDER}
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
            {done ? (
              <span className="inline-flex size-6 flex-none items-center justify-center">
                <GlyphSlot ink={GLYPH_INK.COMPLETE} label={SETUP_CARD_WORDS.DONE}>
                  <GLYPH.DONE />
                </GlyphSlot>
              </span>
            ) : onDismiss === undefined ? null : (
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
