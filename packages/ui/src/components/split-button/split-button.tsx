import type { MouseEvent, ReactNode, Ref } from "react";
import { cn } from "../../cn.js";
import { ChevronDownIcon } from "../../icons/lucide-glyphs.js";
import {
  BUTTON_VARIANT,
  type BusyProps,
  Button,
  type ButtonVariant,
  IconButton,
} from "../button/button.js";
import { Tooltip } from "../tooltip/hint.js";

export const SPLIT_BUTTON_WIDTH = {
  HUG: "hug",
  FULL: "full",
} as const;

export type SplitButtonWidth = (typeof SPLIT_BUTTON_WIDTH)[keyof typeof SPLIT_BUTTON_WIDTH];

export interface SplitButtonMenu {
  label: string;
  "aria-haspopup": "menu" | "listbox" | "dialog";
  "aria-expanded": boolean;
  "aria-controls"?: string | undefined;
  onClick: (event: MouseEvent<HTMLElement>) => void;
  ref?: Ref<HTMLButtonElement> | undefined;
}

const SPLIT_BOX = cn(
  "ui-split-button inline-flex flex-none items-center min-w-0 max-w-full",
  "[&>.ui-button:first-child]:border-e-0 [&>.ui-button:first-child]:rounded-e-none",
  "[&>.ui-button:last-child]:rounded-s-none",
  "fold-folded:[&>.ui-button:first-child]:w-control",
  "fold-folded:[&>.ui-button:first-child]:p-0",
  "fold-folded:[&>.ui-button:first-child_.ui-button-words]:sr-only",
  "fold-bare:[&>.ui-button:first-child]:w-control",
  "fold-bare:[&>.ui-button:first-child]:p-0",
  "fold-bare:[&>.ui-button:first-child_.ui-button-words]:sr-only",
  "fold-bare:[&>.ui-button:first-child]:border-e",
  "fold-bare:[&>.ui-button:first-child]:rounded-control",
  "fold-bare:[&>.ui-button:last-child]:hidden",
);

const SPLIT_FULL = "flex w-full [&>.ui-button:first-child]:flex-1";

const SPLIT_FILLED_RULE =
  "[&>.ui-button:last-child]:border-s-[color-mix(in_srgb,var(--ui-button-ink)_30%,transparent)]";

const FILLED: ReadonlySet<ButtonVariant> = new Set([
  BUTTON_VARIANT.PRIMARY,
  BUTTON_VARIANT.DANGER,
  BUTTON_VARIANT.INK,
]);

export function SplitButton({
  variant = BUTTON_VARIANT.QUIET,
  icon,
  label,
  children,
  onClick,
  disabled,
  width = SPLIT_BUTTON_WIDTH.HUG,
  busy,
  busyLabel,
  succeeded,
  hintLabel,
  menu,
}: BusyProps & {
  variant?: ButtonVariant | undefined;
  icon?: ReactNode;
  label?: string | undefined;
  children: ReactNode;
  onClick?: ((event: MouseEvent<HTMLButtonElement>) => void) | undefined;
  disabled?: boolean | undefined;
  width?: SplitButtonWidth | undefined;
  succeeded?: boolean | undefined;
  hintLabel?: string | undefined;
  menu: SplitButtonMenu;
}): React.JSX.Element {
  const { label: menuLabel, ...trigger } = menu;
  const busyProps = { busy: busy === true, busyLabel: busyLabel ?? "", succeeded };

  const main = (
    <Button
      variant={variant}
      icon={icon}
      label={label}
      disabled={disabled}
      focusableWhenDisabled
      onClick={onClick}
      {...busyProps}
    >
      {children}
    </Button>
  );

  return (
    <span
      className={cn(
        SPLIT_BOX,
        width === SPLIT_BUTTON_WIDTH.FULL && SPLIT_FULL,
        FILLED.has(variant) && SPLIT_FILLED_RULE,
      )}
      data-variant={variant}
    >
      <Tooltip label={hintLabel}>{main}</Tooltip>
      <IconButton
        variant={variant}
        icon={<ChevronDownIcon />}
        label={menuLabel}
        disabled={disabled}
        focusableWhenDisabled
        {...trigger}
      />
    </span>
  );
}
