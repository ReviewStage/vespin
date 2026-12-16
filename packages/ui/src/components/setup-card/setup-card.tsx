import type { ReactNode } from "react";
import { GLYPH } from "../../icons/icons.js";
import { ReplayMask } from "../../session-replay-marks.js";
import { BUTTON_SIZE, BUTTON_VARIANT, IconButton } from "../button/button.js";
import { Fact, Facts } from "../facts/facts.js";
import { GLYPH_INK, GlyphSlot } from "../glyph-slot/glyph-slot.js";
import { LIST_VARIANT, List, ListRow } from "../list-row/list-row.js";

export const SETUP_CARD_WORDS = {
  SETTINGS: "Open in Settings",
  DISMISS: "Not now",
  DONE: "Done",
} as const;

export interface SetupCardFact {
  readonly label: string;
  readonly words: string;
}

export function SetupCard({
  label,
  leading,
  title,
  titleReplayMasked = false,
  description,
  descriptionWraps = false,
  facts,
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
  facts?: readonly SetupCardFact[] | undefined;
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
        descriptionWraps={descriptionWraps}
        foot={
          facts === undefined || facts.length === 0 ? undefined : (
            <span className="block pt-ui-4 pb-ui-2">
              <ReplayMask>
                <Facts columns>
                  {facts.map((fact) => (
                    <Fact key={fact.label} label={fact.label}>
                      {fact.words}
                    </Fact>
                  ))}
                </Facts>
              </ReplayMask>
            </span>
          )
        }
        muted={muted}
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
