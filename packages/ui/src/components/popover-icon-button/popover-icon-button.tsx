import type { PopoverRoot } from "@base-ui/react/popover";
import { type ReactNode, type RefObject, useRef } from "react";
import { GLYPH } from "../../icons/glyph-registry.js";
import { Popover, PopoverContent } from "../../shadcn/popover.js";
import { type ButtonSize, type ButtonVariant, IconButton } from "../button/button.js";
import { Tooltip } from "../tooltip/hint.js";

const POPOVER_LAYER = {
  WINDOW: "window",
  DIALOG: "dialog",
} as const;

type PopoverLayer = (typeof POPOVER_LAYER)[keyof typeof POPOVER_LAYER];

function layerOf(button: HTMLElement | null): PopoverLayer {
  return button?.closest('[aria-modal="true"]') == null
    ? POPOVER_LAYER.WINDOW
    : POPOVER_LAYER.DIALOG;
}

export const POPOVER_ICON_BUTTON_LOOK = {
  BUTTON: "button",
  PORTRAIT: "portrait",
} as const;

export type PopoverIconButtonLook =
  (typeof POPOVER_ICON_BUTTON_LOOK)[keyof typeof POPOVER_ICON_BUTTON_LOOK];

const PORTRAIT =
  "group/portrait relative m-0 inline-flex flex-none rounded-disc border-0 bg-transparent p-ui-8 cursor-press transition-colors duration-(--ui-duration-hover) ease-motion-exit hover:bg-muted aria-expanded:bg-muted disabled:cursor-default disabled:opacity-disabled";

const PORTRAIT_MARK =
  "absolute end-ui-4 bottom-ui-4 flex size-portrait-mark items-center justify-center rounded-disc border border-solid border-border-strong bg-popover text-muted-foreground group-hover/portrait:text-foreground group-focus-visible/portrait:text-foreground group-aria-expanded/portrait:text-foreground [&_svg]:size-control-icon";

const OUTSIDE_PRESS = "outside-press" satisfies PopoverRoot.ChangeEventReason;

const PRESS_END = "click";

function afterPress(landed: () => void): void {
  const end = () => {
    document.removeEventListener(PRESS_END, heard, true);
    document.removeEventListener("pointercancel", end, true);
  };

  const heard = () => {
    end();
    landed();
  };

  document.addEventListener(PRESS_END, heard, true);
  document.addEventListener("pointercancel", end, true);
}

function pressOnButton(
  details: PopoverRoot.ChangeEventDetails,
  button: HTMLElement | null,
): boolean {
  const target = details.event?.target;

  return (
    details.reason === OUTSIDE_PRESS && target instanceof Node && button?.contains(target) === true
  );
}

export function PopoverIconButton({
  icon,
  look = POPOVER_ICON_BUTTON_LOOK.BUTTON,
  label,
  title,
  open,
  onOpenChange,
  size,
  variant,
  disabled,
  hint,
  initialFocus,
  finalFocus,
  ref,
  children,
}: {
  icon: ReactNode;
  look?: PopoverIconButtonLook | undefined;
  label: string;
  title: string;
  open: boolean;
  onOpenChange: (open: boolean, away: boolean) => void;
  size?: ButtonSize | undefined;
  variant?: ButtonVariant | undefined;
  disabled?: boolean | undefined;
  hint?: string | undefined;
  initialFocus?: RefObject<HTMLElement | null> | undefined;
  finalFocus?: (() => HTMLElement | null | undefined) | undefined;
  ref?: RefObject<HTMLButtonElement | null> | undefined;
  children: ReactNode;
}): React.JSX.Element {
  const own = useRef<HTMLButtonElement | null>(null);
  const button = ref ?? own;

  const portrait = look === POPOVER_ICON_BUTTON_LOOK.PORTRAIT;

  const opener = portrait ? (
    <button
      ref={button}
      type="button"
      className={PORTRAIT}
      aria-label={label}
      aria-haspopup="dialog"
      aria-expanded={open}
      disabled={disabled}
      onClick={() => onOpenChange(!open, false)}
    >
      {icon}
      <span className={PORTRAIT_MARK} aria-hidden="true">
        <GLYPH.RENAME />
      </span>
    </button>
  ) : (
    <IconButton
      ref={button}
      icon={icon}
      label={label}
      {...(size === undefined ? undefined : { size })}
      {...(variant === undefined ? undefined : { variant })}
      disabled={disabled}
      focusableWhenDisabled={hint !== undefined && disabled === true ? true : undefined}
      aria-haspopup="dialog"
      aria-expanded={open}
      onClick={() => onOpenChange(!open, false)}
    />
  );

  return (
    <>
      {hint === undefined ? opener : <Tooltip label={hint}>{opener}</Tooltip>}
      <Popover
        open={open}
        onOpenChange={(next, details) => {
          if (!next && pressOnButton(details, button.current)) return;
          const away = !next && details.reason === OUTSIDE_PRESS;

          if (away && details.event?.type !== PRESS_END) {
            onOpenChange(false, false);
            afterPress(() => onOpenChange(false, true));

            return;
          }

          onOpenChange(next, away);
        }}
      >
        <PopoverContent
          anchor={button}
          align={portrait ? "center" : "start"}
          layer={layerOf(button.current)}
          aria-label={title}
          initialFocus={initialFocus ?? true}
          finalFocus={finalFocus === undefined ? button : () => finalFocus() ?? button.current}
        >
          {children}
        </PopoverContent>
      </Popover>
    </>
  );
}
