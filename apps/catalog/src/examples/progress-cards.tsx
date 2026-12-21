import { CHECK_STATE, PULL_REQUEST_STATE } from "@repo/features/agent-wire";
import { MODEL_PROVIDER } from "@repo/features/models-wire";
import {
  CheckGlyph,
  FailedMark,
  HarnessMark,
  ProgressCard,
  type ProgressCardStep,
  ProgressCards,
  PULL_REQUEST_GLYPH,
  WorkingMark,
} from "@repo/ui";
import { type ReactNode, useState } from "react";
import type { Example } from "../example";
import { CatalogSection } from "../section";

const NOW = Date.now();

const MINUTE = 60_000;

const OpenGlyph = PULL_REQUEST_GLYPH[PULL_REQUEST_STATE.OPEN];

const MergedGlyph = PULL_REQUEST_GLYPH[PULL_REQUEST_STATE.MERGED];

const RESTING = <HarnessMark provider={MODEL_PROVIDER.ANTHROPIC} />;

function step(mark: ReactNode, title: string, ago: number, retries = 0): ProgressCardStep {
  return { mark, title, at: NOW - ago * MINUTE, retries };
}

const RETRIED: readonly ProgressCardStep[] = [
  step(<OpenGlyph />, "Opened #128", 30),
  step(<CheckGlyph state={CHECK_STATE.PENDING} />, "Checks running", 5, 2),
];

const LONG: readonly ProgressCardStep[] = [
  step(<OpenGlyph />, "Opened #131", 90),
  step(null, "Continued", 60, 1),
  step(<CheckGlyph state={CHECK_STATE.FAILED} />, "Checks failed: test", 40),
  step(<CheckGlyph state={CHECK_STATE.PASSED} />, "Checks passed", 30, 1),
  step(<MergedGlyph />, "Merged #131", 20),
];

function Card({
  name,
  mark,
  steps,
  facts,
  shown = false,
}: {
  name: string;
  mark: ReactNode;
  steps: readonly ProgressCardStep[];
  facts?: ReactNode;
  shown?: boolean;
}): React.JSX.Element {
  const [open, setOpen] = useState(shown);

  return (
    <ProgressCard
      name={name}
      mark={mark}
      steps={steps}
      facts={facts}
      at={steps.at(-1)?.at ?? NOW}
      open={open}
      onOpenChange={setOpen}
      onOpen={() => undefined}
    />
  );
}

function ProgressCardsExample(): React.JSX.Element {
  return (
    <CatalogSection id="progress-cards" title="Where each agent stands, its steps under a press">
      <ProgressCards label="Agents">
        <Card name="Add teammate invitations" mark={<WorkingMark />} steps={RETRIED} shown />
        <Card name="Rotate the vault" mark={RESTING} steps={LONG} shown />
        <Card name="Read the audit log" mark={RESTING} steps={[]} facts={<FailedMark />} />
      </ProgressCards>
    </CatalogSection>
  );
}

export const PROGRESS_CARDS_EXAMPLE: Example = {
  id: "progress-cards",
  title: "Progress cards",
  Render: ProgressCardsExample,
};
