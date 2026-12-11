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
  TEXT_ELEMENT,
  TEXT_TONE,
  TEXT_VARIANT,
  Text,
  TextButton,
} from "@repo/ui";
import { CornerDownRightIcon, CornerUpLeftIcon } from "@repo/ui/icons";
import { useState } from "react";
import type { Example } from "../example";
import { CatalogSection } from "../section";

function press(): void {}

const MORE_LABELS = [
  "Teammate invitations",
  "#128",
  "Who can withdraw an invite?",
  "Run the memberships migration on preview?",
  "Seat billing",
  "#131",
] as const;

const SHOWN_BEFORE_MORE = 3;

function MoreChips(): React.JSX.Element {
  const [open, setOpen] = useState(false);
  const shown = open ? MORE_LABELS : MORE_LABELS.slice(0, SHOWN_BEFORE_MORE);

  return (
    <CaptionChips glyph={<CornerDownRightIcon />} lead="Started">
      {shown.map((label) => (
        <InlineRef key={label} look={INLINE_REF_LOOK.PILL} label={label} onPress={press} />
      ))}
      <Text as={TEXT_ELEMENT.SPAN} variant={TEXT_VARIANT.CAPTION} tone={TEXT_TONE.MUTED}>
        <TextButton aria-expanded={open} onClick={() => setOpen(!open)}>
          {open ? "Show less" : `+${MORE_LABELS.length - SHOWN_BEFORE_MORE} more`}
        </TextButton>
      </Text>
    </CaptionChips>
  );
}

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
      <CatalogSection id="caption-chips-more" title="Folded behind more">
        <MoreChips />
      </CatalogSection>
    </>
  );
}

export const CAPTION_CHIPS_EXAMPLE: Example = {
  id: "caption-chips",
  title: "Caption chips",
  Render: CaptionChipsExample,
};
