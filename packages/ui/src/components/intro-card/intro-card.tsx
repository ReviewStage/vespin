import type { ReactNode } from "react";
import { ReplayUnmask } from "../../session-replay-marks.js";
import { BANNER_LOOK, Banner } from "../banner/banner.js";
import { BUTTON_VARIANT, Button } from "../button/button.js";
import { Reveal } from "../reveal/reveal.js";
import { Text } from "../text/text.js";

const INTRO_CARD_COPY = {
  GOT_IT: "Got it",
} as const;

export function IntroCard({
  shown,
  glyph,
  onDismiss,
  children,
}: {
  shown: boolean;
  glyph: ReactNode;
  onDismiss: () => void;
  children: ReactNode;
}): React.JSX.Element {
  return (
    <Reveal shown={shown}>
      <ReplayUnmask>
        <Banner
          look={BANNER_LOOK.CARD}
          glyph={glyph}
          actions={
            <Button variant={BUTTON_VARIANT.OUTLINE} onClick={onDismiss}>
              {INTRO_CARD_COPY.GOT_IT}
            </Button>
          }
        >
          <Text>{children}</Text>
        </Banner>
      </ReplayUnmask>
    </Reveal>
  );
}
