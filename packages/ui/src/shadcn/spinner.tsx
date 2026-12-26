import type { ComponentPropsWithRef } from "react";
import { cn } from "../cn.js";

export type ShadcnSpinnerProps = Omit<
  ComponentPropsWithRef<"svg">,
  "children" | "width" | "height" | "viewBox"
> & {
  label?: string | undefined;
};

export function ShadcnSpinner({ label, className, ...rest }: ShadcnSpinnerProps) {
  return (
    <svg
      {...rest}
      className={cn("ui-spinner", className)}
      viewBox="0 0 16 16"
      role={label ? "status" : undefined}
      aria-label={label || undefined}
      aria-hidden={label ? undefined : "true"}
    >
      <circle
        cx="8"
        cy="8"
        r="6"
        fill="none"
        stroke="currentColor"
        strokeOpacity="0.18"
        strokeWidth="1.8"
      />
      <path
        d="M8 2a6 6 0 0 1 6 6"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.8"
        strokeLinecap="round"
      />
    </svg>
  );
}
