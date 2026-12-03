import type { ReactNode } from "react";

export function SearchLine({ children }: { children: ReactNode }): React.JSX.Element {
  return (
    <div className="ui-search-line flex items-center gap-control-gap [&>:first-child]:min-w-0 [&>:first-child]:flex-1">
      {children}
    </div>
  );
}
