import { cn } from "../../cn.js";
import type { ShownKeys } from "../../shortcut-keys.js";
import { Kbd } from "../kbd/kbd.js";

export function Shortcut({
  keys,
  className,
  spoken = false,
  value = false,
}: {
  keys: ShownKeys;
  className?: string;
  spoken?: boolean;
  value?: boolean;
}): React.JSX.Element {
  return (
    <Kbd
      keys={keys.glyphs}
      size={value ? "md" : "sm"}
      platform={keys.worded ? "other" : "mac"}
      className={cn("[.ui-kbd+&]:ms-ui-2", !value && "finger:hidden", className)}
      aria-hidden={spoken ? undefined : "true"}
    />
  );
}
