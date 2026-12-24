import { RECOMMENDATION_SIGNAL, type Recommendation, SmartRecommendation } from "@repo/ui";
import { useState } from "react";
import type { Example } from "../example";
import { CatalogSection } from "../section";

const OPTIONS: readonly Recommendation[] = [
  {
    id: "memory-digest",
    label: "Memory digest",
    reason: "Every Monday, posts the memories agents kept that week.",
    signal: RECOMMENDATION_SIGNAL.STRONG,
    signalText: "Ready to add",
    acceptText: "Add",
  },
  {
    id: "weekly-summary",
    label: "Weekly summary",
    reason: "Every Friday, sums up what the week's tasks shipped.",
    signal: RECOMMENDATION_SIGNAL.GOOD,
    signalText: "Needs a repository",
    acceptText: "Set up",
  },
  {
    id: "sentry-alerts",
    label: "Investigate Sentry alerts",
    reason: "When a Sentry alert fires, reads the issue and posts what it found.",
    signal: RECOMMENDATION_SIGNAL.WEAK,
    signalText: "Ask an owner or admin to connect Sentry",
    acceptText: "Set up",
    disabled: true,
  },
];

function SmartRecommendationExample(): React.JSX.Element {
  const [accepted, setAccepted] = useState<string | undefined>(undefined);

  return (
    <CatalogSection id="smart-recommendation" title="Smart recommendation">
      <SmartRecommendation
        title="Suggested automation"
        options={OPTIONS}
        accepted={accepted}
        onAccept={({ id }) => setAccepted(id)}
        onUndo={() => setAccepted(undefined)}
      />
      <SmartRecommendation
        title="Suggested automation"
        options={OPTIONS.slice(1)}
        accepting="weekly-summary"
        onAccept={() => undefined}
        onUndo={() => undefined}
      />
      <SmartRecommendation
        title="Suggested automation"
        options={OPTIONS.slice(2)}
        defaultOpen={false}
        onAccept={() => undefined}
        onUndo={() => undefined}
      />
    </CatalogSection>
  );
}

export const SMART_RECOMMENDATION_EXAMPLE: Example = {
  id: "smart-recommendation",
  title: "Smart recommendation",
  Render: SmartRecommendationExample,
};
