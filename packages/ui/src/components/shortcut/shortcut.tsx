import { cn } from "../../cn.js";
import { Kbd, KbdGroup } from "../../shadcn/kbd.js";
import type { ShownKeys } from "../../shortcut-keys.js";

const CHORD =
  "ui-shortcut flex-none gap-[0.04em] [font-family:inherit] text-shortcut font-caption leading-none text-shortcut-ink tabular-nums whitespace-nowrap data-words:gap-ui-4 data-value:[--ui-shortcut-ink:var(--ui-color-text-muted)] data-value:[--ui-shortcut-text:var(--ui-type-label-size)] finger:not-data-value:hidden";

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
    <KbdGroup
      className={cn(CHORD, className)}
      data-value={value ? "" : undefined}
      data-words={keys.worded ? "" : undefined}
      aria-hidden={spoken ? undefined : "true"}
    >
      {keys.glyphs.map((glyph) => (
        <Kbd key={glyph} className="ui-shortcut-glyph">
          {glyph}
        </Kbd>
      ))}
    </KbdGroup>
  );
}
