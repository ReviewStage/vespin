import { Button as ButtonPrimitive } from "@base-ui/react/button";
import type { ButtonHTMLAttributes, MouseEvent, ReactNode } from "react";
import { cn } from "../../cn.js";
import type { HintProps } from "../tooltip/hint.js";

export const LINE_BUTTON_LOOK = {
  ROW: "row",
  QUOTE: "quote",
  BAND: "band",
  REPLIES: "replies",
  HEAD: "head",
} as const;

export type LineButtonLook = (typeof LINE_BUTTON_LOOK)[keyof typeof LINE_BUTTON_LOOK];

const LINE_LAYOUT = "flex w-full min-w-0 items-center gap-icon-gap [&>svg]:flex-none";

const LINE = `ui-line-button ${LINE_LAYOUT} m-0 p-0 [border:0] bg-transparent bg-none text-inherit [font:inherit] text-start select-none cursor-press transition-[color,background-color,opacity] duration-(--ui-duration-hover) ease-motion-exit`;

const ROW_BOX = "min-h-[28px] py-0.5 px-1 rounded-ui-6 text-muted-foreground";

const LINE_LOOK = {
  row: `${ROW_BOX} pointer-coarse:min-h-touch data-[look=row]:text-caption hover:not-active:bg-fill-strong active:bg-fill-pressed data-[brightens=true]:hover:text-foreground`,
  quote: "wrap-anywhere hover:text-foreground active:opacity-70",
  replies:
    "-mx-ui-8 w-auto px-ui-8 py-ui-4 rounded-ui-6 data-[look=replies]:text-caption data-[look=replies]:font-label text-accent-ink hover:bg-muted focus-visible:bg-muted active:bg-fill-pressed",
  head: "gap-ui-8 px-card-head-inline py-ui-6 text-foreground [--ui-focus-ring-offset:var(--ui-focus-ring-inset)] hover:bg-fill-strong active:bg-fill-pressed",
  band: "decoration-1 underline-offset-[0.24em] hover:bg-muted hover:text-foreground hover:underline focus-visible:text-foreground focus-visible:underline active:bg-fill-pressed",
} as const satisfies Record<LineButtonLook, string>;

type DataMarks = { [mark: `data-${string}`]: string | undefined };

type LineBase = HintProps<ButtonHTMLAttributes<HTMLElement>> &
  DataMarks & {
    brightens?: boolean | undefined;
    children: ReactNode;
  };

export function LineButton({
  look = LINE_BUTTON_LOOK.ROW,
  brightens,
  onClick,
  id,
  children,
  ...props
}: LineBase & {
  look?: LineButtonLook;
  onClick: (event: MouseEvent<HTMLButtonElement>) => void;
  id?: string | undefined;
  "aria-label"?: string | undefined;
  "aria-expanded"?: boolean | undefined;
  "aria-controls"?: string | undefined;
}): React.JSX.Element {
  return (
    <ButtonPrimitive
      type="button"
      className={cn(LINE, LINE_LOOK[look])}
      data-look={look}
      data-brightens={brightens === true ? true : undefined}
      id={id}
      onClick={onClick}
      {...props}
    >
      {children}
    </ButtonPrimitive>
  );
}
