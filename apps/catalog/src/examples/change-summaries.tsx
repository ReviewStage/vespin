import { CHANGE_TONE, ChangeSummary, ChangeSummarySkeleton, type MetricChange } from "@repo/ui";
import { TREND_DIRECTION } from "@repo/ui/admin-format";
import type { Example } from "../example";
import { CatalogSection } from "../section";

const COMPARISON = "Against the 30 days before";

const CHANGES: readonly MetricChange[] = [
  {
    key: "tokens",
    label: "Tokens",
    prior: "67M",
    value: "80.3M",
    delta: { words: "+20%", direction: TREND_DIRECTION.UP, tone: CHANGE_TONE.NEUTRAL },
  },
  {
    key: "merged",
    label: "Pull requests merged",
    prior: "17",
    value: "20",
    delta: { words: "+18%", direction: TREND_DIRECTION.UP, tone: CHANGE_TONE.POSITIVE },
  },
  {
    key: "cache",
    label: "Cache hit rate",
    note: "62.9M of 78.7M input tokens",
    prior: "85%",
    value: "80%",
    delta: { words: "−5 pts", direction: TREND_DIRECTION.DOWN, tone: CHANGE_TONE.NEGATIVE },
  },
  {
    key: "agents",
    label: "Coding agents started",
    prior: "36",
    value: "36",
    delta: { words: "flat", direction: TREND_DIRECTION.FLAT, tone: CHANGE_TONE.NEUTRAL },
  },
  {
    key: "hours",
    label: "Cloud sandbox hours",
    note: "Couldn't load",
    value: "—",
    onRetry: () => undefined,
  },
];

const PENDING = CHANGES.map(({ key, label, note }) => ({ key, label, noted: note !== undefined }));

function ChangeSummaries(): React.JSX.Element {
  return (
    <>
      <CatalogSection id="change-summary" title="Neutral, better, worse, flat, and unread">
        <div className="catalog-column">
          <ChangeSummary comparison={COMPARISON} changes={CHANGES} />
        </div>
      </CatalogSection>
      <CatalogSection id="change-summary-skeleton" title="Loading">
        <div className="catalog-column">
          <ChangeSummarySkeleton comparison={COMPARISON} metrics={PENDING} />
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
