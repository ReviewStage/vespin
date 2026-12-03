import type { ReactNode } from "react";
import { STATUS_TONE, type StatusTone } from "../../status-tone.js";
import { TEXT_ELEMENT, TEXT_TONE, TEXT_VARIANT, Text } from "../text/text.js";
import { BANNER_GLYPH, BANNER_LOOK, Banner, type BannerGlyph, type BannerLook } from "./banner.js";

/**
 * notice-card.tsx -- a banner's title and one muted line at the one scale every card notice
 * takes (a label over a caption), with its presses beside it and anything more beneath.
 */
export function NoticeCard({
  title,
  line,
  actions,
  tone = STATUS_TONE.NEUTRAL,
  glyph,
  glyphLook = BANNER_GLYPH.DISC,
  look = BANNER_LOOK.CARD,
  children,
}: {
  title: ReactNode;
  line?: ReactNode;
  actions?: ReactNode;
  tone?: StatusTone;
  glyph: ReactNode;
  glyphLook?: BannerGlyph;
  look?: BannerLook;
  children?: ReactNode;
}): React.JSX.Element {
  return (
    <Banner look={look} tone={tone} glyph={glyph} glyphLook={glyphLook} actions={actions}>
      <Text as={TEXT_ELEMENT.P} variant={TEXT_VARIANT.LABEL}>
        {title}
      </Text>
      {line === undefined ? null : (
        <Text as={TEXT_ELEMENT.P} variant={TEXT_VARIANT.CAPTION} tone={TEXT_TONE.MUTED}>
          {line}
        </Text>
      )}
      {children}
    </Banner>
  );
}
