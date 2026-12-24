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
  "ui-shortcut box-border h-keycap min-w-keycap flex-none justify-center gap-keycap-gap rounded-keycap bg-keycap-fill px-keycap-inset shadow-keycap forced-colors:border [direction:ltr] [font-family:inherit] text-keycap font-ui-medium leading-none tracking-keycap text-shortcut-ink tabular-nums whitespace-nowrap select-none data-words:gap-keycap-words-gap [.ui-shortcut+&]:ms-ui-2 data-value:h-keycap-large data-value:min-w-keycap-large data-value:rounded-keycap-large data-value:px-keycap-large-inset data-value:text-keycap-large data-value:[--ui-shortcut-ink:var(--ui-color-text-muted)] finger:not-data-value:hidden";

const KEY = "ui-shortcut-glyph translate-y-keycap-lift data-symbol:text-keycap-glyph";

const KEY_SYMBOL = /^[\u2190-\u21ff\u2300-\u23ff]$/u;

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
        <Kbd key={glyph} className={KEY} data-symbol={KEY_SYMBOL.test(glyph) ? "" : undefined}>
          {glyph}
        </Kbd>
      ))}
    </KbdGroup>
  );
}
