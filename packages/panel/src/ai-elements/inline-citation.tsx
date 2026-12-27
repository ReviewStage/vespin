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

const SITE_CLASS = "inline-citation-site inline-flex max-w-full align-baseline";

export function InlineCitationSite({
  href,
  authored,
}: {
  href: string;
  authored: boolean;
}): ReactNode {
  const badge = <Badge replayMasked>{siteName(href)}</Badge>;

  if (authored) return <span className={SITE_CLASS}>{badge}</span>;

  return (
    <span
      className={`${SITE_CLASS} ml-icon-gap-compact select-none`}
      {...{ [FIND_SKIP_ATTRIBUTE]: "" }}
    >
      {badge}
    </span>
  );
}
