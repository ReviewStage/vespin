import { BUTTON_VARIANT, Button, cn, TEXT_VARIANT, Text, Tooltip } from "@repo/ui";
import type { HTMLAttributes, ReactNode } from "react";

export type SuggestionsProps = HTMLAttributes<HTMLDivElement>;

export function Suggestions({ className, ...props }: SuggestionsProps): ReactNode {
  return (
    <div
      className={cn(
        "suggestions scroll-fade-x -m-(--ui-focus-ring-reach) flex gap-item-gap overflow-x-auto overscroll-x-contain p-(--ui-focus-ring-reach) [scrollbar-width:none] *:max-w-none",
        className,
      )}
      {...props}
    />
  );
}

export interface SuggestionProps {
  icon?: ReactNode;
  description: string;
  needs?: string | undefined;
  disabled?: boolean | undefined;
  onClick: () => void;
  children: string;
}

export function Suggestion({
  icon,
  description,
  needs,
  disabled,
  onClick,
  children,
}: SuggestionProps): ReactNode {
  return (
    <Tooltip
      label={description}
      fixedCopy
      card={<Text variant={TEXT_VARIANT.CAPTION}>{description}</Text>}
    >
      <Button
        variant={BUTTON_VARIANT.OUTLINE}
        icon={icon}
        trailing={needs}
        disabled={disabled}
        focusableWhenDisabled
        onClick={onClick}
      >
        {children}
      </Button>
    </Tooltip>
  );
}
