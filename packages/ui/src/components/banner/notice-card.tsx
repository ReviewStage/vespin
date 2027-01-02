import { STATUS_TONE, type StatusTone } from "@repo/brand/status-tone";
import type { ReactNode } from "react";
import { TEXT_ELEMENT, TEXT_TONE, TEXT_VARIANT, Text } from "../text/text.js";
import { BANNER_GLYPH, BANNER_LOOK, Banner, type BannerGlyph, type BannerLook } from "./banner.js";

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
  glyph?: ReactNode;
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
