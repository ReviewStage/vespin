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
      className="ui-struck-words"
      data-struck={struck ? "true" : undefined}
      {...arrivalProps(struck && arrived ? GLYPH_ARRIVAL.CHECK : undefined)}
    >
      {children}
    </span>
  );
}
