import type * as React from "react";
import { cn } from "../cn.js";
import { TEXT_AREA_SURFACE } from "../text-area-surface.js";

export const TEXTAREA_WELL = `${TEXT_AREA_SURFACE} px-control-inset py-ui-8 resize-y enabled:not-aria-busy:read-only:border-text-area-edge enabled:not-aria-busy:read-only:bg-well enabled:not-aria-busy:read-only:shadow-none aria-invalid:border-text-area-edge-invalid aria-invalid:bg-text-area-invalid aria-invalid:focus:border-destructive`;

const TEXTAREA_FIELD =
  "m-0 box-border block h-auto w-full min-w-0 font-body text-body font-text text-foreground placeholder:text-soft-foreground aria-invalid:animate-field-shake disabled:cursor-default disabled:opacity-disabled";

export function ShadcnTextarea({ className, ...props }: React.ComponentProps<"textarea">) {
  return <textarea data-slot="textarea" className={cn(TEXTAREA_FIELD, className)} {...props} />;
}
