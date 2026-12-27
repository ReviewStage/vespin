import { siteName } from "@repo/features/turn-rows";
import type { WebSource } from "@repo/features/web-sources";
import { Badge } from "@repo/ui";
import { FIND_SKIP_ATTRIBUTE } from "@repo/ui/find-skip";
import type { ReactNode } from "react";
import { TextLink } from "../text-link.js";

export function InlineCitation({
  source,
  href,
  onOpen,
  children,
}: {
  source: WebSource;
  href: string;
  onOpen: (href: string) => void;
  children: ReactNode;
}): ReactNode {
  return (
    <TextLink href={href} words={undefined} title={source.title} onOpen={onOpen}>
      {children}
    </TextLink>
  );
}

export function InlineCitationText({ children }: { children: ReactNode }): ReactNode {
  return <span className="inline-citation-text">{children}</span>;
}

export function InlineCitationSite({ href }: { href: string }): ReactNode {
  return (
    <span
      className="inline-citation-site ml-icon-gap-compact inline-flex max-w-full select-none align-baseline"
      {...{ [FIND_SKIP_ATTRIBUTE]: "" }}
    >
      <Badge replayMasked>{siteName(href)}</Badge>
    </span>
  );
}
