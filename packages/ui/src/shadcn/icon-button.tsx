import type { ComponentPropsWithRef, ReactNode } from "react";
import { cn } from "../cn.js";

export interface IconButtonLook {
  variant?: "ghost" | "secondary" | "primary" | undefined;
  size?: "compact" | "sm" | "md" | "picker" | undefined;
  tone?: "danger" | "media" | undefined;
  corners?: "square" | "round" | undefined;
}

function lookProps({ variant = "ghost", size = "md", tone, corners = "square" }: IconButtonLook) {
  return {
    "data-variant": variant,
    "data-size": size,
    "data-tone": tone,
    "data-corners": corners,
  };
}

type IconContent = {
  icon: ReactNode;
  label: string;
};

function IconButton({
  icon,
  label,
  variant,
  size,
  tone,
  corners,
  pressed,
  className,
  type = "button",
  children,
  ...rest
}: ComponentPropsWithRef<"button"> &
  IconContent &
  IconButtonLook & { pressed?: boolean | undefined }) {
  return (
    <button
      type={type}
      className={cn("ui-icb", className)}
      {...lookProps({ variant, size, tone, corners })}
      aria-label={label}
      aria-pressed={pressed}
      {...rest}
    >
      <span className="ui-icb__icon" aria-hidden="true">
        {icon}
      </span>
      {children}
    </button>
  );
}

function IconButtonAnchor({
  href,
  icon,
  label,
  variant,
  size,
  tone,
  corners,
  className,
  ...rest
}: Omit<ComponentPropsWithRef<"a">, "children"> & IconContent & IconButtonLook) {
  return (
    <a
      href={href}
      className={cn("ui-icb", className)}
      {...lookProps({ variant, size, tone, corners })}
      aria-label={label}
      {...rest}
    >
      <span className="ui-icb__icon" aria-hidden="true">
        {icon}
      </span>
    </a>
  );
}

export { IconButton, IconButtonAnchor };
