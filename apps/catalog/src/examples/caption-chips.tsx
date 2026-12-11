import {
  CAPTION_CHIPS_PLACE,
  CaptionChips,
  CommentsIcon,
  DocumentIcon,
  GAP,
  INLINE_REF_LOOK,
  InboxIcon,
  InlineRef,
  Stack,
} from "@repo/ui";
import { CornerDownRightIcon, CornerUpLeftIcon } from "@repo/ui/icons";
import type { Example } from "../example";
import { CatalogSection } from "../section";

function press(): void {}

function CaptionChipsExample(): React.JSX.Element {
  return (
    <>
      <CatalogSection id="caption-chips-from" title="Heading a thread, where it came from">
        <CaptionChips
          place={CAPTION_CHIPS_PLACE.HEADS_THREAD}
          glyph={<CornerUpLeftIcon />}
          lead="From your message"
        >
          <InlineRef
            look={INLINE_REF_LOOK.PILL}
            glyph={<CommentsIcon />}
            label="Get the invitations work ready to ship this week…"
            onPress={press}
          />
        </CaptionChips>
      </CatalogSection>
      <CatalogSection id="caption-chips-made" title="What a message started, wrapping">
        <Stack gap={GAP.CONTROL}>
          <CaptionChips glyph={<CornerDownRightIcon />} lead="Started">
            <InlineRef
              look={INLINE_REF_LOOK.PILL}
              glyph={<DocumentIcon />}
              label="Teammate invitations"
              onPress={press}
            />
            <InlineRef look={INLINE_REF_LOOK.PILL} label="#128" onPress={press} />
            <InlineRef
              look={INLINE_REF_LOOK.PILL}
              glyph={<InboxIcon />}
              label="Who can withdraw an invite?"
              onPress={press}
            />
            <InlineRef
              look={INLINE_REF_LOOK.PILL}
              glyph={<InboxIcon />}
              label="Run the memberships migration on preview?"
              onPress={press}
            />
          </CaptionChips>
        </Stack>
      </CatalogSection>
    </>
  );
}

export const CAPTION_CHIPS_EXAMPLE: Example = {
  id: "caption-chips",
  title: "Caption chips",
  Render: CaptionChipsExample,
};
