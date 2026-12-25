import type { PopoverRoot } from "@base-ui/react/popover";
import { type ReactNode, type RefObject, useRef } from "react";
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

export interface PopoverOpenerProps {
  ref: RefObject<HTMLButtonElement | null>;
  label: string;
  "aria-haspopup": "dialog";
  "aria-expanded": boolean;
  onClick: () => void;
}

export function PopoverIconButton({
  icon,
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
  drawOpener,
  children,
}: {
  icon: ReactNode;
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
  drawOpener?: ((props: PopoverOpenerProps) => ReactNode) | undefined;
  children: ReactNode;
}): React.JSX.Element {
  const own = useRef<HTMLButtonElement | null>(null);
  const button = ref ?? own;

  const opens: PopoverOpenerProps = {
    ref: button,
    label,
    "aria-haspopup": "dialog",
    "aria-expanded": open,
    onClick: () => onOpenChange(!open, false),
  };

  const opener = (
    <IconButton
      {...opens}
      icon={icon}
      {...(size === undefined ? undefined : { size })}
      {...(variant === undefined ? undefined : { variant })}
      disabled={disabled}
      focusableWhenDisabled={hint !== undefined && disabled === true ? true : undefined}
    />
  );

  return (
    <>
      {drawOpener !== undefined ? (
        drawOpener(opens)
      ) : hint === undefined ? (
        opener
      ) : (
        <Tooltip label={hint}>{opener}</Tooltip>
      )}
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
