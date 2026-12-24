import type { HTMLAttributes } from "react";
import { cn } from "../../cn.js";
import { REPLAY_PRIVATE } from "../../session-replay-marks.js";
import { CARD_ELEMENT, MenuCardFrame } from "../card/card.js";

const MENU_SURFACE =
  "flex flex-col p-menu-inset text-foreground animate-menu-in data-[leaving=true]:pointer-events-none data-[leaving=true]:animate-menu-leave data-[leaving=true]:transition-none data-[placed=false]:invisible";

export const MENU_SURFACE_INSET = {
  MENU: "menu",
  NONE: "none",
} as const;

export type MenuSurfaceInset = (typeof MENU_SURFACE_INSET)[keyof typeof MENU_SURFACE_INSET];

export const MENU_SURFACE_FLOW = {
  COLUMN: "column",
  ROW: "row",
  TOOLBAR: "toolbar",
} as const;

export type MenuSurfaceFlow = (typeof MENU_SURFACE_FLOW)[keyof typeof MENU_SURFACE_FLOW];

export const MENU_SURFACE_ELEMENT = {
  DIV: "div",
  SPAN: "span",
} as const;

export type MenuSurfaceElement = (typeof MENU_SURFACE_ELEMENT)[keyof typeof MENU_SURFACE_ELEMENT];

export function MenuSurface({
  as: Element = MENU_SURFACE_ELEMENT.DIV,
  className,
  inset = MENU_SURFACE_INSET.MENU,
  flow = MENU_SURFACE_FLOW.COLUMN,
  placed,
  leaving = false,
  children,
  ...rest
}: Omit<React.ComponentPropsWithRef<"div">, "className" | "inert"> & {
  as?: MenuSurfaceElement | undefined;
  className?: string | undefined;
  inset?: MenuSurfaceInset | undefined;
  flow?: MenuSurfaceFlow | undefined;
  placed?: boolean | undefined;
  leaving?: boolean | undefined;
}): React.JSX.Element {
  // SAFETY: the rest props are a div's, which the span form shares, and the frame takes them as an element's.
  return (
    <MenuCardFrame
      {...(rest as HTMLAttributes<HTMLElement>)}
      as={Element === MENU_SURFACE_ELEMENT.SPAN ? CARD_ELEMENT.SPAN : CARD_ELEMENT.DIV}
      className={cn(
        "ui-menu-surface",
        MENU_SURFACE,
        inset === MENU_SURFACE_INSET.NONE && "p-[0]",
        flow !== MENU_SURFACE_FLOW.COLUMN && "flex-row items-center gap-ui-2",
        flow === MENU_SURFACE_FLOW.TOOLBAR && "w-max rounded-menu-toolbar p-ui-2 whitespace-nowrap",
        flow === MENU_SURFACE_FLOW.TOOLBAR && !leaving && "animate-none",
        className,
      )}
      data-inset={inset}
      data-flow={flow === MENU_SURFACE_FLOW.COLUMN ? undefined : flow}
      data-placed={placed === undefined ? undefined : String(placed)}
      data-leaving={leaving ? "true" : undefined}
      inert={leaving}
    >
      {children}
    </MenuCardFrame>
  );
}

export function MenuGlyph({
  masked = false,
  onFirstLine = false,
  children,
}: {
  masked?: boolean | undefined;
  onFirstLine?: boolean | undefined;
  children: React.ReactNode;
}): React.JSX.Element {
  return (
    <span
      className={cn(
        "ui-menu-item-glyph size-menu-glyph flex-none items-center justify-center text-muted-foreground transition-colors duration-(--ui-duration-quick) [&_svg]:size-menu-glyph [&_svg]:flex-none [&>img]:size-menu-glyph [&>img]:flex-none",
        onFirstLine && "h-lh self-start",
        masked && REPLAY_PRIVATE,
      )}
    >
      {children}
    </span>
  );
}
