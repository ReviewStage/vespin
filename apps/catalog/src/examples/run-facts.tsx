import { MODEL_PROVIDER } from "@repo/features/models-wire";
import {
  AVATAR_SIZE,
  Avatar,
  HarnessMark,
  HOVER_CARD_ROW_LOOK,
  HoverCard,
  HoverCardHead,
  HoverCardNote,
  HoverCardRow,
  NOTE_LINE_LOOK,
  NoteLine,
  RUN_FACT,
  RUN_FACTS_LOOK,
  type RunFact,
  RunFacts,
} from "@repo/ui";
import { GLYPH, KeyRoundIcon } from "@repo/ui/icons";
import type { Example } from "../example";
import { CatalogSection } from "../section";

const CHARLES: RunFact = {
  kind: RUN_FACT.ASKER,
  glyph: <Avatar name="Charles Park" size={AVATAR_SIZE.MARK} />,
  words: [{ name: "Charles Park" }],
};

const MANAGER: RunFact = {
  kind: RUN_FACT.ASKER,
  glyph: <Avatar name="Dean's assistant" size={AVATAR_SIZE.MARK} />,
  words: [{ name: "Dean's assistant" }],
};

const RELAYED: RunFact = {
  kind: RUN_FACT.ASKER,
  glyph: <Avatar name="Dean Rivera" size={AVATAR_SIZE.MARK} />,
  words: [{ name: "Dean Rivera" }, { said: ", via " }, { name: "Dean's assistant" }],
};

const YOU: RunFact = { kind: RUN_FACT.ASKER, glyph: <GLYPH.PERSON />, words: [{ said: "You" }] };

const DEANS_MAC: RunFact = {
  kind: RUN_FACT.PLACE,
  glyph: <GLYPH.DESKTOP />,
  words: [{ said: "on " }, { name: "Dean’s" }, { said: " " }, { name: "MacBook Pro" }],
};

const CLOUD: RunFact = {
  kind: RUN_FACT.PLACE,
  glyph: <GLYPH.CLOUD />,
  words: [{ said: "in the cloud" }],
};

const DEANS_PLAN: RunFact = {
  kind: RUN_FACT.PAYER,
  glyph: <HarnessMark provider={MODEL_PROVIDER.ANTHROPIC} />,
  words: [{ said: "on " }, { name: "Dean’s" }, { said: " Claude plan" }],
};

const CHARLES_KEY: RunFact = {
  kind: RUN_FACT.PAYER,
  glyph: <KeyRoundIcon />,
  words: [{ said: "on " }, { name: "Charles’s" }, { said: " OpenAI API key · $0.42 so far" }],
};

function RunFactsExamples(): React.JSX.Element {
  return (
    <>
      <CatalogSection id="run-facts-working" title="Under a running turn">
        <div className="catalog-transcript">
          <NoteLine look={NOTE_LINE_LOOK.INSET} selectable>
            Working… 2m 14s
          </NoteLine>
          <RunFacts facts={[DEANS_PLAN, DEANS_MAC, CHARLES]} />
        </div>
      </CatalogSection>
      <CatalogSection id="run-facts-cloud" title="In the cloud, on a teammate's key">
        <div className="catalog-transcript">
          <NoteLine look={NOTE_LINE_LOOK.INSET} selectable>
            Working… 41s
          </NoteLine>
          <RunFacts facts={[YOU, CLOUD, CHARLES_KEY]} />
        </div>
      </CatalogSection>
      <CatalogSection id="run-facts-command" title="A command on a teammate's Mac">
        <div className="catalog-transcript">
          <RunFacts facts={[MANAGER, DEANS_MAC]} />
        </div>
      </CatalogSection>
      <CatalogSection id="run-facts-relayed" title="Asked through a Manager">
        <div className="catalog-transcript">
          <NoteLine look={NOTE_LINE_LOOK.INSET} selectable>
            Working… 12s
          </NoteLine>
          <RunFacts facts={[RELAYED, DEANS_MAC, DEANS_PLAN]} />
        </div>
      </CatalogSection>
      <CatalogSection id="run-facts-turn" title="In a settled turn's card">
        <div className="catalog-frame">
          <HoverCard>
            <HoverCardHead
              glyph={<HarnessMark provider={MODEL_PROVIDER.ANTHROPIC} />}
              name="Opus 5.5 · High"
              sub="Today, 3:42 PM, for 1m 18s"
            />
            <RunFacts facts={[CHARLES, DEANS_PLAN]} look={RUN_FACTS_LOOK.CARD} />
          </HoverCard>
        </div>
      </CatalogSection>
      <CatalogSection id="run-facts-run-row" title="Inline, in an automation run's row">
        <div className="catalog-frame">
          <span className="text-caption text-muted-foreground">
            <RunFacts facts={[CHARLES]} look={RUN_FACTS_LOOK.INLINE} /> · Started an agent ·
            Completed
          </span>
        </div>
      </CatalogSection>
      <CatalogSection id="run-facts-card" title="In an agent's hover card">
        <div className="catalog-frame">
          <HoverCard>
            <HoverCardHead
              mark={<Avatar name="Prorate seat changes" size={AVATAR_SIZE.CARD} />}
              name="Prorate seat changes"
              sub="Opus 5.5"
              corner="3m"
            />
            <HoverCardRow
              look={HOVER_CARD_ROW_LOOK.DETAIL}
              glyph={<Avatar name="Charles Park" size={AVATAR_SIZE.MARK} />}
              label="Started by Charles Park · 2h ago"
            />
            <RunFacts facts={[DEANS_MAC, DEANS_PLAN]} look={RUN_FACTS_LOOK.CARD} />
            <HoverCardNote>Reading packages/billing/src/seats.ts</HoverCardNote>
          </HoverCard>
        </div>
      </CatalogSection>
    </>
  );
}

export const RUN_FACTS_EXAMPLE: Example = {
  id: "run-facts",
  title: "Run facts",
  Render: RunFactsExamples,
};
