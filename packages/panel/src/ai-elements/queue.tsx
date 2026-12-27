import {
  BUTTON_SIZE,
  type ButtonVariant,
  cn,
  DISCLOSURE_BODY,
  DISCLOSURE_LOOK,
  DISCLOSURE_SUMMARY,
  Disclosure,
  DisclosureBody,
  DisclosureChevron,
  DisclosureSummary,
  IconButton,
  SCROLL_SIZE,
  ScrollArea,
} from "@repo/ui";
import { GLYPH } from "@repo/ui/icons";
import { ReplayPrivate } from "@repo/ui/session-replay-marks";
import type { ComponentProps, ReactNode } from "react";

export type QueueProps = ComponentProps<"div">;

export function Queue({ className, ...props }: QueueProps): ReactNode {
  return <div className={cn("flex min-w-0 flex-col", className)} {...props} />;
}

export type QueueSectionProps = Omit<ComponentProps<typeof Disclosure>, "look">;

export function QueueSection({
  defaultOpen = true,
  children,
  ...props
}: QueueSectionProps): ReactNode {
  return (
    <Disclosure look={DISCLOSURE_LOOK.DOCK} defaultOpen={defaultOpen} {...props}>
      {children}
    </Disclosure>
  );
}

export type QueueSectionTriggerProps = Omit<ComponentProps<typeof DisclosureSummary>, "look">;

export function QueueSectionTrigger({ children, ...props }: QueueSectionTriggerProps): ReactNode {
  return (
    <DisclosureSummary look={DISCLOSURE_SUMMARY.HEAD} {...props}>
      <DisclosureChevron />
      {children}
    </DisclosureSummary>
  );
}

export interface QueueSectionLabelProps {
  count: number;
  label: string;
}

export function QueueSectionLabel({ count, label }: QueueSectionLabelProps): ReactNode {
  return (
    <span className="text-muted-foreground">
      {count} {label}
    </span>
  );
}

export function QueueSectionContent({ children }: { children: ReactNode }): ReactNode {
  return <DisclosureBody inset={DISCLOSURE_BODY.FLUSH}>{children}</DisclosureBody>;
}

export type QueueListProps = ComponentProps<"ul">;

export function QueueList({ className, ...props }: QueueListProps): ReactNode {
  return (
    <ScrollArea size={SCROLL_SIZE.ROWS}>
      <ul className={cn("m-0 flex list-none flex-col p-0", className)} {...props} />
    </ScrollArea>
  );
}

export type QueueItemProps = ComponentProps<"li">;

export function QueueItem({ className, ...props }: QueueItemProps): ReactNode {
  return (
    <li
      className={cn(
        "group/queue-item relative flex min-w-0 flex-col gap-ui-4 rounded-control px-ui-12 py-ui-4 font-sans text-body text-foreground [transition:transform_var(--ui-duration-fast)_var(--ui-spring-fast),background-color_var(--ui-duration-hover)_var(--ui-motion-exit)] hover:bg-muted data-[dragging=true]:opacity-40",
        className,
      )}
      {...props}
    />
  );
}

export function QueueItemRow({ children }: { children: ReactNode }): ReactNode {
  return (
    <div className="flex min-h-control-compact min-w-0 items-center gap-icon-gap pointer-coarse:min-h-touch">
      {children}
    </div>
  );
}

const GRIP_SHOWN =
  "group-hover/queue-item:inline-flex group-data-[dragging=true]/queue-item:inline-flex group-data-[lifted=true]/queue-item:inline-flex";

const DOT_HIDDEN =
  "group-hover/queue-item:hidden group-data-[dragging=true]/queue-item:hidden group-data-[lifted=true]/queue-item:hidden";

export const QUEUE_HANDLE = "[data-queue-handle]";

export function QueueItemIndicator({ movable = false }: { movable?: boolean }): ReactNode {
  return (
    <span
      className={cn(
        "inline-flex size-control-icon flex-none items-center justify-center text-muted-foreground",
        movable && "cursor-grab touch-none",
      )}
      {...(movable ? { "data-queue-handle": "" } : undefined)}
    >
      <span
        className={cn(
          "size-ui-10 rounded-ui-full border border-muted-foreground",
          movable && DOT_HIDDEN,
        )}
      />
      {movable ? (
        <span className={cn("hidden [&>svg]:size-control-icon", GRIP_SHOWN)}>
          <GLYPH.DRAG_HANDLE />
        </span>
      ) : null}
    </span>
  );
}

export function QueueItemContent({
  muted = false,
  children,
}: {
  muted?: boolean;
  children: ReactNode;
}): ReactNode {
  return (
    <span className={cn("flex min-w-0 flex-1", muted && "text-muted-foreground")}>
      <ReplayPrivate>{children}</ReplayPrivate>
    </span>
  );
}

const ACTIONS_ON_HOVER =
  "absolute opacity-0 group-hover/queue-item:static group-hover/queue-item:opacity-100 in-data-[keyboard=true]:focus-within:static in-data-[keyboard=true]:focus-within:opacity-100 no-hover:static no-hover:opacity-100";

export function QueueItemActions({
  always = false,
  children,
}: {
  always?: boolean;
  children: ReactNode;
}): ReactNode {
  return (
    <div className={cn("flex flex-none items-center gap-ui-4", !always && ACTIONS_ON_HOVER)}>
      {children}
    </div>
  );
}

export interface QueueItemActionProps {
  label: string;
  icon: ReactNode;
  variant?: ButtonVariant;
  onClick: () => void;
}

export function QueueItemAction(props: QueueItemActionProps): ReactNode {
  return <IconButton {...props} size={BUTTON_SIZE.COMPACT} />;
}

export function QueueItemAttachment({ children }: { children: ReactNode }): ReactNode {
  return (
    <div className="ms-ui-24 flex min-w-0 flex-wrap gap-ui-8 pb-ui-4">
      <ReplayPrivate>{children}</ReplayPrivate>
    </div>
  );
}
