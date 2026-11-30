import type { ReactNode } from "react";

/**
 * labeled-rule.tsx -- a hairline across its column with a few words at its middle, parting two ways of doing one thing, as a sign-in form's "or" parts a provider from an address.
 *
 * It takes no class or style: the room above and below it is its column's,
 * which spaces it as any other block. Its two lines are drawn in the
 * border's ink, one pixel high, and its words in the caption's muted ink,
 * so it reads as a pause between the parts rather than a heading of its
 * own. Its words are read as they stand; the lines say nothing to a reader.
 */

/** A hairline with its words at its middle, between two ways of doing one thing. */
export function LabeledRule({ children }: { children: ReactNode }): React.JSX.Element {
  return (
    <div className="labeled-rule flex items-center gap-ui-8 text-caption font-caption text-muted-foreground">
      <span aria-hidden className="h-px flex-1 bg-border" />
      <span className="flex-none">{children}</span>
      <span aria-hidden className="h-px flex-1 bg-border" />
    </div>
  );
}
