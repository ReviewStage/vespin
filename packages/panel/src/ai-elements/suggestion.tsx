import {
  BUTTON_CORNERS,
  BUTTON_VARIANT,
  Button,
  SCROLL_AXIS,
  SCROLL_SIZE,
  ScrollArea,
  type ScrollAreaProps,
} from "@repo/ui";
import type { ComponentProps, ReactNode } from "react";

export type SuggestionsProps = Omit<ScrollAreaProps, "axis" | "size">;

export function Suggestions({ children, ...props }: SuggestionsProps): ReactNode {
  return (
    <div className="-m-ring-reach flex min-w-0">
      <ScrollArea axis={SCROLL_AXIS.HORIZONTAL} size={SCROLL_SIZE.CONTENT} {...props}>
        <div className="flex w-max flex-nowrap items-center gap-control-gap p-ring-reach">
          {children}
        </div>
      </ScrollArea>
    </div>
  );
}

export type SuggestionProps = Omit<
  ComponentProps<typeof Button>,
  "onClick" | "children" | "busy" | "busyLabel" | "succeeded"
> & {
  suggestion: string;
  onClick?: ((suggestion: string) => void) | undefined;
  children?: ReactNode;
};

export function Suggestion({
  suggestion,
  onClick,
  variant = BUTTON_VARIANT.OUTLINE,
  corners = BUTTON_CORNERS.ROUND,
  children,
  ...props
}: SuggestionProps): ReactNode {
  return (
    <Button variant={variant} corners={corners} onClick={() => onClick?.(suggestion)} {...props}>
      {children ?? suggestion}
    </Button>
  );
}
