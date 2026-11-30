/**
 * picture-row.tsx -- the pictures a message carries apart from its words, side by side over them, as every thread draws a message's files: the Inbox's (`inbox-message.tsx`) and a Manager's chat (`agent-pictures.tsx`).
 *
 * Side by side, sharing the column's width, wrapping where more would leave
 * each too narrow; each hugs its own picture and none grows past its own
 * size (tasks.css, `.transcript-pictures`).
 */

import type { ReactNode } from "react";

/** A message's pictures in one row over its words. */
export function PictureRow({ children }: { children: ReactNode }): React.JSX.Element {
  return (
    <div
      className="transcript-pictures grid grid-cols-picture-row items-start gap-block-gap"
      data-inbox-file-pictures=""
    >
      {children}
    </div>
  );
}
