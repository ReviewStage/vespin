import { TextLink as SharedTextLink, TEXT_LINK_LOOK, type TextLinkLook, Tooltip } from "@repo/ui";
import { linkFace } from "@repo/ui/link-face";
import { cutText } from "@repo/wire";
import type { ReactNode } from "react";
import { LinkPreviewCard } from "./tasks/link-preview-card.js";
import { opensAsLink } from "./tasks/use-open-link.js";

const HINT_MAX_CHARS = 500;

function hintOf(href: string): string {
  return cutText(href, HINT_MAX_CHARS);
}

export function TextLink({
  href,
  words,
  children,
  onOpen,
  look = TEXT_LINK_LOOK.UNDERLINED,
  title,
}: {
  href: string;
  words: string | undefined;
  children: ReactNode;
  onOpen?: ((href: string) => void) | undefined;
  look?: TextLinkLook;
  title?: string | undefined;
}): React.JSX.Element {
  const face = words === undefined ? undefined : linkFace(href, words);
  const opens = onOpen !== undefined && opensAsLink(href);

  return (
    <Tooltip
      label={hintOf(href)}
      card={opens ? <LinkPreviewCard href={href} title={title} /> : undefined}
    >
      <SharedTextLink
        href={opens ? href : undefined}
        look={look}
        onClick={(event) => {
          event.preventDefault();
          event.stopPropagation();
          onOpen?.(href);
        }}
      >
        {face?.bare === true ? face.words : children}
      </SharedTextLink>
    </Tooltip>
  );
}
