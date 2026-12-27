import { siteName } from "@repo/features/turn-rows";
import type { WebSource } from "@repo/features/web-sources";
import { countWords, TERM } from "@repo/features/words";
import { GLYPH_INK, GlyphSlot, LineSummary, OneLine, TEXT_LINK_LOOK } from "@repo/ui";
import { FIND_SKIP_ATTRIBUTE } from "@repo/ui/find-skip";
import { BookIcon, GLYPH } from "@repo/ui/icons";
import { REPLAY_PRIVATE } from "@repo/ui/session-replay-marks";
import type { ReactNode } from "react";
import { TextLink } from "../text-link.js";
import { Fold, FoldBody, type FoldProps } from "./fold.js";

export type SourcesProps = Omit<FoldProps, "className">;

export function Sources({ children, ...props }: SourcesProps): ReactNode {
  return (
    <Fold className="sources text-caption-inline" {...{ [FIND_SKIP_ATTRIBUTE]: "" }} {...props}>
      {children}
    </Fold>
  );
}

export function SourcesTrigger({ count }: { count: number }): ReactNode {
  return (
    <LineSummary brightens>
      <GlyphSlot ink={GLYPH_INK.INHERIT}>
        <BookIcon />
      </GlyphSlot>
      <span>{`Used ${countWords(count, TERM.SOURCE)}`}</span>
    </LineSummary>
  );
}

export function SourcesContent({ children }: { children: ReactNode }): ReactNode {
  return <FoldBody className="mt-tight-gap ml-transcript-gutter">{children}</FoldBody>;
}

export function SourceList({ children }: { children: ReactNode }): ReactNode {
  return (
    <ul
      className={`source-list ${REPLAY_PRIVATE} m-0 flex list-none flex-col gap-tight-gap p-0`}
      {...{ [FIND_SKIP_ATTRIBUTE]: "" }}
    >
      {children}
    </ul>
  );
}

export function Source({
  source,
  onOpen,
}: {
  source: WebSource;
  onOpen: (href: string) => void;
}): ReactNode {
  return (
    <li className="flex min-w-0 items-center gap-icon-gap">
      <GlyphSlot>
        <GLYPH.WEBSITE />
      </GlyphSlot>
      <OneLine className="min-w-0 overflow-hidden whitespace-nowrap">
        <TextLink
          href={source.url}
          words={undefined}
          title={source.title}
          look={TEXT_LINK_LOOK.HEADING}
          onOpen={onOpen}
        >
          {source.title}
        </TextLink>
      </OneLine>
      <span className="flex-none text-muted-foreground">{siteName(source.url)}</span>
    </li>
  );
}
