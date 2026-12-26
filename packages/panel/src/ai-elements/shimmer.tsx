import { cssCustomProperties } from "@repo/ui";
import type { ReactNode } from "react";

const SPREAD_PER_CHARACTER = 2;

export function Shimmer({ children }: { children: string }): ReactNode {
  return (
    <span
      className="ui-shimmer"
      style={cssCustomProperties({
        "--shimmer-spread": `${children.length * SPREAD_PER_CHARACTER}px`,
      })}
    >
      {children}
    </span>
  );
}
