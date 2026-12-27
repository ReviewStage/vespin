import { Disclosure, DisclosureBody, DisclosureSummary, DotIcon, GlyphSlot } from "@repo/ui";
import type { ComponentProps, ReactNode } from "react";
import { FIND_DETAIL, FindDetailFolds } from "../find-in-tab.js";

export type ChainOfThoughtProps = Omit<
  ComponentProps<typeof Disclosure>,
  "look" | "lead" | "actions" | "fill"
>;

export function ChainOfThought({ children, ...props }: ChainOfThoughtProps): ReactNode {
  return (
    <FindDetailFolds>
      <Disclosure {...FIND_DETAIL} {...props}>
        {children}
      </Disclosure>
    </FindDetailFolds>
  );
}

export function ChainOfThoughtHeader({ children }: { children: ReactNode }): ReactNode {
  return <DisclosureSummary>{children}</DisclosureSummary>;
}

export function ChainOfThoughtContent({ children }: { children: ReactNode }): ReactNode {
  return <DisclosureBody>{children}</DisclosureBody>;
}

export interface ChainOfThoughtStepProps {
  dot?: boolean;
  children: ReactNode;
}

export function ChainOfThoughtStep({ dot = false, children }: ChainOfThoughtStepProps): ReactNode {
  if (!dot) return <div className="chain-of-thought-step">{children}</div>;

  return (
    <div className="chain-of-thought-step" data-dot="">
      <GlyphSlot line>
        <DotIcon />
      </GlyphSlot>
      <div className="min-w-0 flex-1">{children}</div>
    </div>
  );
}
