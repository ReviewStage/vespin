import {
  ALIGN,
  BUTTON_VARIANT,
  BusyLabel,
  Button,
  GAP,
  Inline,
  Stack,
  TEXT_TONE,
  Text,
  WaitingLine,
  WORKING_LABEL_STATE,
  WorkingLabel,
  WorkingMark,
} from "@repo/ui";
import { useState } from "react";
import type { Example } from "../example";
import { CatalogSection } from "../section";

const PHASES = [
  "Thinking",
  "Searching the repository",
  "Reading sources",
  "Writing the change",
] as const;

const FINISHED = "Worked for 6s";

function WaitingPhases({ quiet }: { quiet: boolean }): React.JSX.Element {
  const [phase, setPhase] = useState(0);

  return (
    <Stack gap={GAP.CONTROL} align={ALIGN.START}>
      <WaitingLine quiet={quiet} done={phase === PHASES.length}>
        {PHASES[phase] ?? FINISHED}
      </WaitingLine>
      <Button
        variant={BUTTON_VARIANT.OUTLINE}
        onClick={() => setPhase((phase + 1) % (PHASES.length + 1))}
      >
        {quiet ? "Next pill phase" : "Next phase"}
      </Button>
    </Stack>
  );
}

function LoadingIndicators(): React.JSX.Element {
  return (
    <>
      <CatalogSection id="working-mark" title="Working mark">
        <Stack gap={GAP.CONTROL} align={ALIGN.START}>
          <Inline gap={GAP.FIELD}>
            <WorkingMark />
          </Inline>
          <Inline gap={GAP.FIELD}>
            <WorkingMark />
            <Text tone={TEXT_TONE.MUTED}>Sweeping flaky tests</Text>
          </Inline>
        </Stack>
      </CatalogSection>
      <CatalogSection id="working-label" title="Working words, and what stands after them">
        <Text tone={TEXT_TONE.MUTED}>
          <WorkingLabel end=" 1m 12s">Working…</WorkingLabel>
        </Text>
        <Text tone={TEXT_TONE.MUTED}>
          <WorkingLabel state={WORKING_LABEL_STATE.WAITING}>Waiting on your approval</WorkingLabel>
        </Text>
      </CatalogSection>
      <CatalogSection id="waiting-phases" title="A wait that walks through phases and settles">
        <Stack gap={GAP.FIELD} align={ALIGN.START}>
          <WaitingPhases quiet />
          <WaitingPhases quiet={false} />
          <WaitingLine quiet done>
            {FINISHED}
          </WaitingLine>
        </Stack>
      </CatalogSection>
      <CatalogSection id="delayed-busy" title="A busy control that waits a moment to show its ring">
        <Stack gap={GAP.CONTROL} align={ALIGN.START}>
          <Button variant={BUTTON_VARIANT.OUTLINE}>
            <BusyLabel busy delay label="Saving">
              Save
            </BusyLabel>
          </Button>
        </Stack>
      </CatalogSection>
    </>
  );
}

export const LOADING_INDICATORS_EXAMPLE: Example = {
  id: "loading-indicators",
  title: "Loading indicators",
  Render: LoadingIndicators,
};
