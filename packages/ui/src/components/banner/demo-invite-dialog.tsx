import { DESKTOP_DOWNLOAD_URL } from "@repo/features/desktop-download";
import { PRODUCT_NAME } from "@repo/features/product-name";
import { useId } from "react";
import { GLYPH } from "../../icons/glyph-registry.js";
import { DownloadIcon } from "../../icons/lucide-glyphs.js";
import { ProductMark } from "../../marks/product-mark.js";
import { BUTTON_VARIANT, ButtonLink, IconButton } from "../button/button.js";
import { DIALOG_SIZE, Dialog } from "../dialog/dialog.js";
import { TEXT_ELEMENT, TEXT_TONE, TEXT_VARIANT, Text } from "../text/text.js";

const INVITE = {
  TITLE: `Download ${PRODUCT_NAME} to get started`,
  WORDS: `This is a live preview. In ${PRODUCT_NAME}, your Chief of Staff and Managers work on your own repositories.`,
  CLOSE: "Close",
  WEB: "Continue in web",
  DOWNLOAD: "Download for Mac",
} as const;

export function DemoInviteDialog({
  open,
  webHref,
  onDismiss,
}: {
  open: boolean;
  webHref: string;
  onDismiss: () => void;
}): React.JSX.Element | null {
  const titleId = useId();
  const wordsId = useId();

  return (
    <Dialog
      open={open}
      size={DIALOG_SIZE.CONFIRM}
      labelledBy={titleId}
      describedBy={wordsId}
      replayUnmasked
      onDismiss={onDismiss}
      actions={
        <>
          <ButtonLink variant={BUTTON_VARIANT.OUTLINE} href={webHref}>
            {INVITE.WEB}
          </ButtonLink>
          <ButtonLink
            variant={BUTTON_VARIANT.PRIMARY}
            icon={<DownloadIcon />}
            href={DESKTOP_DOWNLOAD_URL}
          >
            {INVITE.DOWNLOAD}
          </ButtonLink>
        </>
      }
    >
      <div className="flex flex-col gap-ui-12">
        <div className="flex items-start justify-between gap-control-gap">
          <span className="inline-flex size-icon-40 flex-none text-foreground">
            <ProductMark fill inherit />
          </span>
          <IconButton icon={<GLYPH.CLOSE />} label={INVITE.CLOSE} onClick={onDismiss} />
        </div>
        <div className="flex flex-col gap-tight-gap">
          <Text variant={TEXT_VARIANT.DIALOG} as={TEXT_ELEMENT.H2} id={titleId}>
            {INVITE.TITLE}
          </Text>
          <Text id={wordsId} tone={TEXT_TONE.MUTED}>
            {INVITE.WORDS}
          </Text>
        </div>
      </div>
    </Dialog>
  );
}
