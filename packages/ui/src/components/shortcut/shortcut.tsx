import {
  COMMAND_KEY,
  commandKeyNow,
  type ShortcutChord,
  shortcutAccelerator,
  shortcutGlyphs,
  shortcutSpoken,
} from "@repo/settings/shortcuts";
import { cn } from "../../cn.js";
import { Kbd, KbdGroup } from "../../shadcn/kbd.js";

const CHORD =
  "ui-shortcut box-border h-shortcut-cap min-w-shortcut-cap flex-none justify-center gap-ui-2 rounded-shortcut-cap bg-shortcut-cap px-ui-4 pb-px shadow-shortcut-cap forced-colors:border [direction:ltr] [font-family:inherit] text-shortcut font-caption leading-none text-shortcut-ink tabular-nums whitespace-nowrap data-words:gap-ui-4 [.ui-shortcut+&]:ms-ui-2 data-value:px-ui-6 data-value:[--ui-shortcut-cap:var(--ui-type-label-leading)] data-value:[--ui-shortcut-ink:var(--ui-color-text-muted)] data-value:[--ui-shortcut-text:var(--ui-type-label-size)] finger:not-data-value:hidden";

type ShortcutOf =
  | { chord: ShortcutChord; accelerator?: never }
  | { accelerator: string; chord?: never };

export function Shortcut(
  props: ShortcutOf & {
    className?: string;
    spoken?: boolean;
    value?: boolean;
  },
): React.JSX.Element {
  const accelerator =
    props.accelerator === undefined ? shortcutAccelerator(props.chord) : props.accelerator;

  return (
    <KbdGroup
      className={cn(CHORD, props.className)}
      data-value={props.value === true ? "" : undefined}
      data-words={commandKeyNow() === COMMAND_KEY.CONTROL ? "" : undefined}
      {...(props.spoken === true
        ? { role: "img", "aria-label": shortcutSpoken(accelerator) }
        : { "aria-hidden": "true" })}
    >
      {shortcutGlyphs(accelerator).map((glyph) => (
        <Kbd key={glyph} className="ui-shortcut-glyph">
          {glyph}
        </Kbd>
      ))}
    </KbdGroup>
  );
}
