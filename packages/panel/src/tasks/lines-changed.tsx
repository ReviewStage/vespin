import { CountParts, linesCount } from "@repo/ui";

export const PUBLISHED_META_CLASS = "agent-published-meta inline-flex items-center gap-icon-gap";

export function LinesChanged({
  additions,
  deletions,
}: {
  additions: number;
  deletions: number;
}): React.JSX.Element {
  return (
    <span className="agent-published-lines whitespace-nowrap">
      <CountParts parts={linesCount(additions, deletions)} />
    </span>
  );
}
