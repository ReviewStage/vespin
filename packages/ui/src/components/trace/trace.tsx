import type { ComponentProps, HTMLAttributes, ReactNode } from "react";
import { cn } from "../../cn.js";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "../../shadcn/collapsible.js";
import {
  DisclosureScope,
  useDisclosureBodyDrawn,
  useDisclosureFinding,
  useDisclosureFold,
} from "../disclosure/disclosure-state.js";
import type { HintProps } from "../tooltip/hint.js";

export const TRACE_SLOT = {
  FOLD: "trace-collapsible",
  TRIGGER: "trace-collapsible-trigger",
  CONTENT: "trace-collapsible-content",
} as const;

export const TRACE_FOLD = `[data-slot="${TRACE_SLOT.FOLD}"]`;

export const TRACE_TRIGGER = `[data-slot="${TRACE_SLOT.TRIGGER}"]`;

type DataMarks = { [mark: `data-${string}`]: string | undefined };

export function Trace({ className, ...props }: ComponentProps<"div">): React.JSX.Element {
  return (
    <div data-slot="trace" className={cn("flex w-full min-w-0 flex-col", className)} {...props} />
  );
}

export function TraceLine({
  children,
  ...props
}: DataMarks & { children: ReactNode }): React.JSX.Element {
  return (
    <span
      data-slot="trace-line"
      className="flex min-h-[28px] w-full min-w-0 items-center gap-icon-gap rounded-ui-6 px-1 py-0.5 text-caption text-muted-foreground in-data-[slot=trace-collapsible-trigger]:text-inherit [&>svg]:flex-none"
      {...props}
    >
      {children}
    </span>
  );
}

export function TraceTitle({ className, ...props }: ComponentProps<"span">): React.JSX.Element {
  return <span data-slot="trace-title" className={cn("min-w-0 flex-1", className)} {...props} />;
}

export function TraceDescription({
  className,
  ...props
}: ComponentProps<"span">): React.JSX.Element {
  return (
    <span
      data-slot="trace-description"
      className={cn("flex-none whitespace-nowrap text-muted-foreground", className)}
      {...props}
    />
  );
}

export type TraceCollapsibleProps = Omit<
  ComponentProps<typeof Collapsible>,
  "className" | "open" | "onOpenChange" | "render" | "style" | "disabled"
> &
  DataMarks & {
    className?: string | undefined;
    open?: boolean | undefined;
    onOpenChange?: ((open: boolean) => void) | undefined;
  };

export function TraceCollapsible({
  className,
  defaultOpen = false,
  open,
  onOpenChange = () => undefined,
  ...props
}: TraceCollapsibleProps): React.JSX.Element {
  const state = useDisclosureFold(
    defaultOpen,
    open === undefined ? undefined : { open, onOpenChange },
  );

  return (
    <DisclosureScope state={state}>
      <Collapsible
        role="group"
        {...props}
        data-slot={TRACE_SLOT.FOLD}
        className={cn("min-w-0", className)}
        open={state.open}
        onOpenChange={(next) => {
          if (next !== state.open) state.toggle();
        }}
      />
    </DisclosureScope>
  );
}

export function TraceCollapsibleTrigger({
  brightens = false,
  children,
  ...props
}: HintProps<HTMLAttributes<HTMLElement>> &
  DataMarks & {
    brightens?: boolean | undefined;
    children: ReactNode;
  }): React.JSX.Element {
  return (
    <CollapsibleTrigger
      {...props}
      data-slot={TRACE_SLOT.TRIGGER}
      className={cn(
        "flex w-full min-w-0 cursor-press items-center rounded-ui-6 text-start text-muted-foreground transition-[color,background-color,opacity] duration-(--ui-duration-hover) ease-motion-exit select-none hover:not-active:bg-fill-strong active:bg-fill-pressed pointer-coarse:min-h-touch",
        brightens && "hover:text-foreground",
      )}
    >
      {children}
    </CollapsibleTrigger>
  );
}

export function TraceCollapsibleContent({
  className,
  glides = false,
  children,
  ...props
}: ComponentProps<"div"> & DataMarks & { glides?: boolean | undefined }): React.JSX.Element | null {
  const finding = useDisclosureFinding();
  const drawn = useDisclosureBodyDrawn();

  if (!drawn && !glides) return null;

  return (
    <CollapsibleContent
      data-slot={TRACE_SLOT.CONTENT}
      hiddenUntilFound={finding}
      className={
        glides
          ? "h-(--collapsible-panel-height) overflow-hidden transition-[height] duration-(--ui-duration-pane) ease-(--ui-motion-pane) data-starting-style:h-0 data-ending-style:h-0"
          : undefined
      }
    >
      <div className={cn("ui-disclosure-body", className)} {...props}>
        {children}
      </div>
    </CollapsibleContent>
  );
}
