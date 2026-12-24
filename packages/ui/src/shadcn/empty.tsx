import type * as React from "react";
import { cn } from "../cn.js";

function Empty({ className, ...props }: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="empty"
      className={cn(
        "ui-empty-state-body m-auto box-border flex max-w-empty-state flex-col items-center gap-ui-16 p-ui-24 text-center text-balance",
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
      className={cn("ui-empty-state-words flex flex-col gap-ui-4", className)}
      {...props}
    />
  );
}

function EmptyMedia({ className, ...props }: React.ComponentProps<"span">) {
  return (
    <span
      data-slot="empty-icon"
      className={cn(
        "ui-empty-state-icon box-border flex size-ui-40 flex-none items-center justify-center rounded-ui-10 border border-border-strong bg-muted text-muted-foreground [&_svg]:size-ui-20",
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
        "ui-empty-state-actions flex max-w-full flex-wrap items-center justify-center gap-control-gap empty:hidden",
        className,
      )}
      {...props}
    />
  );
}

export { Empty, EmptyContent, EmptyHeader, EmptyMedia };
