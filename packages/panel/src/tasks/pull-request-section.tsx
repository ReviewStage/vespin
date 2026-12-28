import {
  DISCLOSURE_SUMMARY,
  DisclosureChevron,
  DisclosureFrame,
  DisclosureSummary,
  OneLine,
  TEXT_ELEMENT,
  TEXT_VARIANT,
  Text,
  TraceCollapsible,
  TraceCollapsibleContent,
} from "@repo/ui";
import type { ReactNode } from "react";

export interface SectionFold {
  readonly open: boolean;
  readonly onOpenChange: (open: boolean) => void;
}

export function Section({
  title,
  count,
  fold,
  end,
  children,
}: {
  title: string;
  count?: ReactNode;
  fold?: SectionFold | undefined;
  end?: ReactNode;
  children: ReactNode;
}): React.JSX.Element {
  const heading = (
    <Text
      as={TEXT_ELEMENT.H3}
      variant={TEXT_VARIANT.GROUP}
      truncate
      className="pull-request-heading mx-0 mt-0 mb-item-gap flex items-baseline gap-item-gap px-row-inset"
    >
      <OneLine className="flex-initial">{title}</OneLine>
      {count === undefined ? null : (
        <span className="pull-request-count flex-none font-ui-regular text-muted-foreground tabular-nums">
          {count}
        </span>
      )}
    </Text>
  );

  if (fold === undefined) {
    return (
      <section className="pull-request-section" aria-label={title}>
        {heading}
        {children}
      </section>
    );
  }

  return (
    <section className="pull-request-section" aria-label={title}>
      <DisclosureFrame
        actions={
          end === undefined ? undefined : (
            <span className="pull-request-section-end flex flex-none items-center gap-control-gap">
              {end}
            </span>
          )
        }
      >
        <TraceCollapsible
          className="pull-request-section-fold"
          open={fold.open}
          onOpenChange={fold.onOpenChange}
        >
          <DisclosureSummary look={DISCLOSURE_SUMMARY.TRANSCRIPT}>
            <DisclosureChevron />
            {heading}
          </DisclosureSummary>
          <TraceCollapsibleContent className="pull-request-section-body pt-tight-gap">
            {children}
          </TraceCollapsibleContent>
        </TraceCollapsible>
      </DisclosureFrame>
    </section>
  );
}
