import { CARD_FLING, CardStack, FeedCard, QuietWords, Text } from "@repo/ui";
import { GLYPH } from "@repo/ui/icons";
import { useState } from "react";
import type { Example } from "../example";
import { CatalogSection } from "../section";

const ASKS = [
  { place: "Release manager", title: "Cut the release tonight?", body: "Every check is green." },
  { place: "Billing fix", title: "Which plan keeps the trial?", body: "Two plans still match." },
  { place: "Docs sweep", title: "Merge the rewrite?", body: "Review left no comments." },
] as const;

function Stack(): React.JSX.Element {
  const [left, setLeft] = useState<readonly number[]>([0, 1, 2]);
  const [at, setAt] = useState(0);
  const shown = Math.min(at, left.length - 1);
  const card = ASKS[left[shown] ?? 0] ?? ASKS[0];

  const done = () =>
    setLeft((was) => (was.length > 1 ? was.filter((_, i) => i !== shown) : [0, 1, 2]));

  const skip = () => setAt((shown + 1) % left.length);

  return (
    <CardStack
      label="Inbox cards"
      cardKey={String(left[shown])}
      place={{ at: shown + 1, total: left.length, settled: 3 - left.length, whole: 3 }}
      previous={{ label: "Previous card", onStep: shown > 0 ? () => setAt(shown - 1) : undefined }}
      next={{ label: "Next card", onStep: left.length > 1 ? skip : undefined }}
      acts={[
        { label: "Skip", icon: <GLYPH.CARRY_ON />, fling: CARD_FLING.BACK, onAct: skip },
        { label: "Done", icon: <GLYPH.DONE />, primary: true, fling: CARD_FLING.ON, onAct: done },
      ]}
      flings={{
        [CARD_FLING.BACK]: { label: "Skip", onFling: skip },
        [CARD_FLING.ON]: { label: "Done", onFling: done },
      }}
      holdsKeys={() => false}
      lead={<QuietWords>Ranked by Chief of Staff</QuietWords>}
    >
      <FeedCard place={card.place} title={card.title} unread>
        <Text>{card.body}</Text>
      </FeedCard>
    </CardStack>
  );
}

function CardStacks(): React.JSX.Element {
  return (
    <CatalogSection id="card-stack-inbox" title="One card at a time, the rest peeking behind">
      <Stack />
    </CatalogSection>
  );
}

export const CARD_STACKS_EXAMPLE: Example = {
  id: "card-stacks",
  title: "Card stacks",
  Render: CardStacks,
};
