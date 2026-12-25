import { ChangeSummary, type MetricChange, RetryButton } from "@repo/ui";
import type { Example } from "../example";
import { CatalogSection } from "../section";

const PERIOD = "vs 30 days before";

const CHANGES: readonly MetricChange[] = [
  { label: "Tokens", change: "Up 20% to 80.3M from 67M", direction: "up" },
  { label: "Pull requests merged", change: "Up 18% to 20 from 17", tone: "good" },
  {
    label: "Cache hit rate",
    change: "Down 5 pts to 80% from 85%\n62.9M of 78.7M input tokens",
    tone: "bad",
  },
  { label: "Coding agents started", change: "Flat at 36" },
  {
    label: "Cloud sandbox hours",
    change: "—\nCouldn't load",
    action: <RetryButton name="Cloud sandbox hours" onRetry={() => undefined} />,
  },
];

const PENDING = CHANGES.map(({ label }) => ({ label, change: undefined }));

function ChangeSummaries(): React.JSX.Element {
  return (
    <>
      <CatalogSection id="change-summary" title="Neutral, better, worse, flat, and unread">
        <div className="catalog-column">
          <ChangeSummary period={PERIOD} changes={CHANGES} />
        </div>
      </CatalogSection>
      <CatalogSection id="change-summary-loading" title="Loading">
        <div className="catalog-column">
          <ChangeSummary period={PERIOD} changes={PENDING} />
        </div>
      </CatalogSection>
    </>
  );
}

export const CHANGE_SUMMARIES_EXAMPLE: Example = {
  id: "change-summaries",
  title: "Change summaries",
  Render: ChangeSummaries,
};
