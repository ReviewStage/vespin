import { TIME_LOOK } from "@repo/features/time-look";
import { AskDeadline } from "@repo/ui";
import { useState } from "react";
import type { Example } from "../example";
import { CatalogSection } from "../section";
import { Time } from "./time";

const ASK_LEFT_MS = 252_000;

function AskDeadlines(): React.JSX.Element {
  const [expiresAt] = useState(() => Date.now() + ASK_LEFT_MS);

  return (
    <CatalogSection id="ask-deadline-counting" title="Counting down">
      <AskDeadline left={<Time at={expiresAt} look={TIME_LOOK.LEFT} />} />
    </CatalogSection>
  );
}

export const ASK_DEADLINE_EXAMPLE: Example = {
  id: "ask-deadline",
  title: "Ask deadline",
  Render: AskDeadlines,
};
