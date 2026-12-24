import type * as React from "react";
import { cn } from "../cn.js";

function Empty({ className, ...props }: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="empty"
      className={cn(
        "ui-empty-state-body m-auto box-border flex max-w-full flex-col items-center text-center tracking-title",
        className,
      )}
      {...props}
    />
  );
}

function EmptyHeader({ className, ...props }: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="empty-header"
      className={cn(
        "ui-empty-state-words flex max-w-full flex-col items-center gap-ui-4",
        className,
      )}
      {...props}
    />
  );
}

function EmptyMedia({ className, ...props }: React.ComponentProps<"span">) {
  return (
    <span
      data-slot="empty-icon"
      className={cn(
        "ui-empty-state-icon mb-ui-16 box-border flex size-empty-tile flex-none items-center justify-center rounded-empty-tile border border-solid border-empty-line bg-empty-tile text-soft-foreground shadow-card-soft [&_svg]:size-ui-20 [&_svg]:stroke-[1.75]",
        className,
      )}
      {...props}
    />
  );
}

function EmptyContent({ className, ...props }: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="empty-content"
      className={cn(
        "ui-empty-state-actions mt-ui-20 flex max-w-full flex-wrap items-center justify-center gap-ui-8 empty:hidden",
        className,
      )}
      {...props}
    />
  );
}

export { Empty, EmptyContent, EmptyHeader, EmptyMedia };
