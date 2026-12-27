import type { ReactNode } from "react";

export interface InlineCodeProps {
  children?: ReactNode;
}

export function InlineCode({ children }: InlineCodeProps): ReactNode {
  return <code className="ui-inline-code">{children}</code>;
}
