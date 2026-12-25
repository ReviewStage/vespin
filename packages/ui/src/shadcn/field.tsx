import type * as React from "react";
import { cn } from "../cn.js";

export function FieldError({ className, ...props }: React.ComponentProps<"p">) {
  return (
    <p
      data-slot="field-error"
      className={cn(
        "m-0 font-body text-caption font-text text-danger wrap-anywhere not-empty:animate-drop-in data-[leaving=true]:animate-leave empty:absolute",
        className,
      )}
      {...props}
    />
  );
}
