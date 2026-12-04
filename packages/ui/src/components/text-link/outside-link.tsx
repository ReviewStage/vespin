import type { ReactNode } from "react";
import { TEXT_LINK_LOOK, TextLink } from "./text-link.js";

export function OutsideLink({
  href,
  open,
  onOpened,
  children,
}: {
  href: string;
  open: (href: string) => void;
  onOpened?: (() => void) | undefined;
  children: ReactNode;
}): React.JSX.Element {
  return (
    <TextLink
      look={TEXT_LINK_LOOK.UNDERLINED}
      href={href}
      external
      onClick={(event) => {
        event.preventDefault();
        open(href);
        onOpened?.();
      }}
    >
      {children}
    </TextLink>
  );
}
