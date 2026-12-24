import type { ReactNode } from "react";
import { arrivalProps, GLYPH_ARRIVAL } from "../glyph-slot/glyph-slot.js";

export function StruckWords({
  struck,
  arrived,
  children,
}: {
  struck: boolean;
  arrived: boolean;
  children: ReactNode;
}): React.JSX.Element {
  return (
    <span
      className={`ui-struck-words transition-[color] duration-(--ui-duration-pane) ease-motion-exit${struck ? " text-muted-foreground" : ""}`}
      data-struck={struck ? "true" : undefined}
      {...arrivalProps(struck && arrived ? GLYPH_ARRIVAL.CHECK : undefined)}
    >
      {children}
    </span>
  );
}
