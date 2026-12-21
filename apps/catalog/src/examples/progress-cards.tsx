import {
  PROGRESS_STATE,
  type ProgressState,
  type ProgressStep,
} from "@repo/features/agent-progress-model";
import { ProgressCard, ProgressCards } from "@repo/ui";
import { useState } from "react";
import type { Example } from "../example";
import { CatalogSection } from "../section";

const NOW = Date.now();

const MINUTE = 60_000;

function step(state: ProgressState, title: string, ago: number, retries = 0): ProgressStep {
  return { state, title, at: NOW - ago * MINUTE, retries };
}

const RETRIED: readonly ProgressStep[] = [
  step(PROGRESS_STATE.DONE, "Opened #128", 30),
  step(PROGRESS_STATE.WORKING, "Checks running", 5, 2),
];

const LONG: readonly ProgressStep[] = [
  step(PROGRESS_STATE.DONE, "Opened #131", 90),
  step(PROGRESS_STATE.DONE, "Changes requested by Sam", 60),
  step(PROGRESS_STATE.DONE, "Approved by Sam", 40),
  step(PROGRESS_STATE.DONE, "Checks passed", 30, 1),
  step(PROGRESS_STATE.DONE, "Merged #131", 20),
];

function Card({
  name,
  state,
  steps,
  shown = false,
}: {
  name: string;
  state: ProgressState;
  steps: readonly ProgressStep[];
  shown?: boolean;
}): React.JSX.Element {
  const [open, setOpen] = useState(shown);

  return (
    <ProgressCard
      name={name}
      state={state}
      steps={steps}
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
        <Card
          name="Add teammate invitations"
          state={PROGRESS_STATE.WORKING}
          steps={RETRIED}
          shown
        />
        <Card name="Rotate the vault" state={PROGRESS_STATE.DONE} steps={LONG} shown />
        <Card name="Read the audit log" state={PROGRESS_STATE.FAILED} steps={[]} />
        <Card name="Draft the changelog" state={PROGRESS_STATE.STOPPED} steps={[]} />
      </ProgressCards>
    </CatalogSection>
  );
}

export const PROGRESS_CARDS_EXAMPLE: Example = {
  id: "progress-cards",
  title: "Progress cards",
  Render: ProgressCardsExample,
};
