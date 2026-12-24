import {
  COMMAND_KEY,
  commandKeyNow,
  type ShortcutChord,
  shortcutAccelerator,
  shortcutGlyphs,
} from "@repo/settings/shortcuts";
import { cn } from "../../cn.js";
import { Kbd } from "../kbd/kbd.js";

type ShortcutOf =
  | { chord: ShortcutChord; accelerator?: never }
  | { accelerator: string; chord?: never };

export function Shortcut({
  className,
  spoken = false,
  value = false,
  ...shown
}: ShortcutOf & {
  className?: string;
  spoken?: boolean;
  value?: boolean;
}): React.JSX.Element {
  const accelerator =
    shown.accelerator === undefined ? shortcutAccelerator(shown.chord) : shown.accelerator;

  return (
    <Kbd
      keys={shortcutGlyphs(accelerator)}
      size={value ? "md" : "sm"}
      platform={commandKeyNow() === COMMAND_KEY.CONTROL ? "other" : "mac"}
      className={cn("[.ui-kbd+&]:ms-ui-2", !value && "finger:hidden", className)}
      aria-hidden={spoken ? undefined : "true"}
    />
  );
}
