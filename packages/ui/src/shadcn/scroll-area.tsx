import type * as React from "react";
import { cn } from "../cn.js";

function ScrollArea({ className, children, ...props }: React.ComponentProps<"div">) {
  return (
    <div data-slot="scroll-area" className={cn("box-border min-h-0 min-w-0", className)} {...props}>
      {children}
    </div>
  );
}

function ScrollBar({ className, ...props }: Omit<React.ComponentProps<"div">, "children">) {
  return (
    <div
      data-slot="scroll-bar"
      aria-hidden="true"
      className={cn("absolute touch-none select-none", className)}
      {...props}
    >
      <div data-slot="scroll-thumb" />
    </div>
  );
}

export { ScrollArea, ScrollBar };
