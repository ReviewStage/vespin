import type { ReactNode } from "react";
import { MESSAGE_LINE_INSET, type MessageLineInset, OPENING_INSET } from "./message-line.js";

export function MessageHead({
  sender,
  inset = MESSAGE_LINE_INSET.BUBBLE,
  children,
}: {
  sender: ReactNode;
  inset?: MessageLineInset;
  children?: ReactNode;
}): React.JSX.Element {
  return (
    <div
      className={`ui-message-head flex min-w-0 max-w-full flex-wrap items-baseline gap-x-ui-4 gap-y-ui-2 ${OPENING_INSET[inset]} text-caption-inline text-muted-foreground`}
    >
      <span className="ui-message-head-sender flex min-w-0 max-w-full items-center">{sender}</span>
      {children == null ? null : (
        <span className="flex min-w-0 max-w-full items-center">{children}</span>
      )}
    </div>
  );
}
