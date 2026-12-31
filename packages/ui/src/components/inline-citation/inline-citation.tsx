import { MOTION_DELAY_MS } from "@repo/brand";
import type { MouseEvent, ReactNode } from "react";
import { HoverCard, HoverCardContent, HoverCardTrigger } from "../../shadcn/hover-card.js";
import { BUTTON_SIZE, BUTTON_VARIANT, ButtonLink } from "../button/button.js";

export function InlineCitation({
  href,
  onClick,
  card,
  children,
}: {
  href: string;
  onClick?: ((event: MouseEvent<HTMLAnchorElement>) => void) | undefined;
  card: ReactNode;
  children: ReactNode;
}): React.JSX.Element {
  return (
    <HoverCard>
      <HoverCardTrigger
        delay={MOTION_DELAY_MS.HINT}
        closeDelay={MOTION_DELAY_MS.SETTLE}
        render={
          <ButtonLink
            href={href}
            variant={BUTTON_VARIANT.SECONDARY}
            size={BUTTON_SIZE.COMPACT}
            onClick={onClick}
          >
            {children}
          </ButtonLink>
        }
      />
      <HoverCardContent>{card}</HoverCardContent>
    </HoverCard>
  );
}
