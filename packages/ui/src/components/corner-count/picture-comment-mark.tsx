import { CommentsIcon } from "../../icons/lucide-glyphs.js";
import { cappedCount } from "../count-figure/count-figure.js";

export function openCommentsLabel(count: number): string {
  return count === 1 ? "1 open comment" : `${count} open comments`;
}

export function PictureCommentMark({ count }: { count: number }): React.JSX.Element | null {
  if (count <= 0) return null;

  return (
    <span className="ui-picture-comment-mark pointer-events-none absolute top-ui-6 right-ui-6 inline-flex items-center gap-ui-4 rounded-ui-full border border-border-strong bg-ground px-ui-6 font-emphasis text-caption-inline text-foreground tabular-nums [&>svg]:size-ui-12">
      <CommentsIcon aria-hidden="true" />
      <span aria-hidden="true">{cappedCount(count)}</span>
      <span className="sr-only">{openCommentsLabel(count)}</span>
    </span>
  );
}
