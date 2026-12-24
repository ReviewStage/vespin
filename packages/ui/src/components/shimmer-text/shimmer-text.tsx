import type { ReactNode } from "react";

export function ShimmerText({ children }: { children: ReactNode }): React.JSX.Element {
  return <span className="ui-shimmer-text">{children}</span>;
}
