import type { MouseEvent, ReactNode } from "react";
import { ReplayUnmask } from "../../session-replay-marks.js";
import { BANNER_LOOK, Banner } from "../banner/banner.js";
import { BUTTON_VARIANT, Button, ButtonLink } from "../button/button.js";
import { Reveal } from "../reveal/reveal.js";
import { Text } from "../text/text.js";

const INTRO_CARD_COPY = {
  LEARN_MORE: "Learn more",
  GOT_IT: "Got it",
} as const;

export function IntroCard({
  shown,
  glyph,
  learnMore,
  open,
  onDismiss,
  children,
}: {
  shown: boolean;
  glyph: ReactNode;
  learnMore?: string | undefined;
  open: (href: string) => void;
  onDismiss: () => void;
  children: ReactNode;
}): React.JSX.Element {
  const learn = (event: MouseEvent<HTMLAnchorElement>) => {
    event.preventDefault();

    if (learnMore !== undefined) open(learnMore);
  };

  return (
    <Reveal shown={shown}>
      <ReplayUnmask>
        <Banner
          look={BANNER_LOOK.CARD}
          glyph={glyph}
          actions={
            <>
              {learnMore === undefined ? null : (
                <ButtonLink
                  variant={BUTTON_VARIANT.OUTLINE}
                  href={learnMore}
                  external
                  onClick={learn}
                >
                  {INTRO_CARD_COPY.LEARN_MORE}
                </ButtonLink>
              )}
              <Button variant={BUTTON_VARIANT.OUTLINE} onClick={onDismiss}>
                {INTRO_CARD_COPY.GOT_IT}
              </Button>
            </>
          }
        >
          <Text>{children}</Text>
        </Banner>
      </ReplayUnmask>
    </Reveal>
  );
}
