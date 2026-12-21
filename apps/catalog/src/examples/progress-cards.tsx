import { PROGRESS_STATE, type ProgressStep } from "@repo/features/agent-progress-model";
import { MODEL_PROVIDER } from "@repo/features/models-wire";
import { HarnessMark, ProgressCard, ProgressCards } from "@repo/ui";
import { useState } from "react";
import type { Example } from "../example";
import { CatalogSection } from "../section";

const NOW = Date.now();

const MINUTE = 60_000;

const RETRIED: readonly ProgressStep[] = [
  { state: PROGRESS_STATE.DONE, title: "Started", at: NOW - 40 * MINUTE },
  {
    state: PROGRESS_STATE.DONE,
    title: "Opened #128",
    detail: "+84 −12 · 4 files",
    at: NOW - 30 * MINUTE,
  },
  {
    state: PROGRESS_STATE.FAILED,
    title: "Checks failed: test",
    at: NOW - 20 * MINUTE,
    retry: {
      state: PROGRESS_STATE.WORKING,
      title: "Checks running",
      at: NOW - 5 * MINUTE,
      count: 2,
    },
  },
];

const FAILED: readonly ProgressStep[] = [
  { state: PROGRESS_STATE.DONE, title: "Started", at: NOW - 12 * MINUTE },
  { state: PROGRESS_STATE.FAILED, title: "Failed", at: NOW - 8 * MINUTE },
];

const STOPPED: readonly ProgressStep[] = [
  { state: PROGRESS_STATE.DONE, title: "Started", at: NOW - 9 * MINUTE },
  { state: PROGRESS_STATE.STOPPED, title: "Stopped", at: NOW - 3 * MINUTE },
];

function Card({
  name,
  steps,
  done,
  endedAt,
  shown = false,
}: {
  name: string;
  steps: readonly ProgressStep[];
  done: number;
  endedAt?: number;
  shown?: boolean;
}): React.JSX.Element {
  const [open, setOpen] = useState(shown);
  const mark = <HarnessMark provider={MODEL_PROVIDER.ANTHROPIC} />;

  return (
    <ProgressCard
      name={name}
      mark={mark}
      working={endedAt === undefined}
      steps={steps}
      done={done}
      run={{ startedAt: steps[0]?.at ?? NOW, endedAt }}
      models={mark}
      open={open}
      onOpenChange={setOpen}
      onOpen={() => undefined}
    />
  );
}

function ProgressCardsExample(): React.JSX.Element {
  return (
    <CatalogSection id="progress-cards" title="How far each agent is, its steps under a press">
      <ProgressCards label="Agents">
        <Card name="Add teammate invitations" steps={RETRIED} done={2} shown />
        <Card name="Rotate the vault" steps={FAILED} done={1} endedAt={NOW - 8 * MINUTE} />
        <Card
          name="Draft the changelog"
          steps={STOPPED}
          done={1}
          endedAt={NOW - 3 * MINUTE}
          shown
        />
      </ProgressCards>
    </CatalogSection>
  );
}

export const PROGRESS_CARDS_EXAMPLE: Example = {
  id: "progress-cards",
  title: "Progress cards",
  Render: ProgressCardsExample,
};
