import type { ReactNode } from "react";
import { GLYPH } from "../../icons/icons.js";
import { ReplayPrivate } from "../../session-replay-marks.js";
import { BUTTON_SIZE, BUTTON_VARIANT, IconButton } from "../button/button.js";
import {
  DISCLOSURE_BODY,
  DISCLOSURE_SUMMARY,
  Disclosure,
  DisclosureBody,
  DisclosureChevron,
  DisclosureSummary,
} from "../disclosure/disclosure.js";
import { FILE_TEXT_FRAME, FileText } from "../file-text/file-text.js";
import { GLYPH_INK, GlyphSlot } from "../glyph-slot/glyph-slot.js";
import { LIST_VARIANT, List, ListRow } from "../list-row/list-row.js";

export const SETUP_CARD_WORDS = {
  SETTINGS: "Open in Settings",
  DISMISS: "Not now",
  DONE: "Done",
} as const;

export interface SetupCardFile {
  readonly name: string;
  readonly text: string;
}

function SetupCardFilePreview({ file }: { file: SetupCardFile }): React.JSX.Element {
  return (
    <li className="min-w-0 border-t border-border">
      <Disclosure>
        <DisclosureSummary look={DISCLOSURE_SUMMARY.HEAD}>
          <span className="inline-flex items-center gap-icon-gap ps-ui-4">
            <DisclosureChevron />
            {file.name}
          </span>
        </DisclosureSummary>
        <DisclosureBody inset={DISCLOSURE_BODY.NONE}>
          <div className="border-t border-border">
            <ReplayPrivate>
              <FileText text={file.text} label={file.name} frame={FILE_TEXT_FRAME.CARD_BODY} />
            </ReplayPrivate>
          </div>
        </DisclosureBody>
      </Disclosure>
    </li>
  );
}

export function SetupCard({
  label,
  leading,
  title,
  titleReplayMasked = false,
  description,
  descriptionWraps = false,
  file,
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
  file?: SetupCardFile | undefined;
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
      {file === undefined ? null : <SetupCardFilePreview file={file} />}
    </List>
  );
}
