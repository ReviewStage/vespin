import {
  ALIGN,
  BUTTON_VARIANT,
  BusyLabel,
  Button,
  GAP,
  Inline,
  LiveStatus,
  Stack,
  TEXT_TONE,
  Text,
  WorkingMark,
} from "@repo/ui";
import { useEffect, useState } from "react";
import type { Example } from "../example";
import { CatalogSection } from "../section";

const ACTIVITIES = [
  "Planning the next steps…",
  "Checking what the release still needs…",
  "Running the release tests…",
] as const;

const FLIP_MS = 2000;

function FlippingStatus(): React.JSX.Element {
  const [at, setAt] = useState(0);

  useEffect(() => {
    const flip = setInterval(() => setAt((current) => (current + 1) % ACTIVITIES.length), FLIP_MS);

    return () => clearInterval(flip);
  }, []);

  return <LiveStatus words={ACTIVITIES[at] ?? ACTIVITIES[0]} />;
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
      <CatalogSection id="live-status" title="What running work is doing now">
        <FlippingStatus />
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
