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
  ThinkingLoader,
  type ThinkingLoaderProps,
  WorkingMark,
} from "@repo/ui";
import { useState } from "react";
import type { Example } from "../example";
import { CatalogSection } from "../section";

const FINISHED = "Worked for 6s";

function LoaderRuns({
  variant,
}: Required<Pick<ThinkingLoaderProps, "variant">>): React.JSX.Element {
  const [done, setDone] = useState(false);

  return (
    <Stack gap={GAP.CONTROL} align={ALIGN.START}>
      <ThinkingLoader variant={variant} done={done} />
      <Button variant={BUTTON_VARIANT.OUTLINE} onClick={() => setDone(!done)}>
        {done ? `Restart ${variant}` : `Finish ${variant}`}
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
      <CatalogSection id="thinking-loader" title="A wait that walks through phases and settles">
        <Stack gap={GAP.FIELD} align={ALIGN.START}>
          <LoaderRuns variant="pill" />
          <LoaderRuns variant="plain" />
          <ThinkingLoader size="sm" />
          <ThinkingLoader done doneLabel={FINISHED} />
          <ThinkingLoader size="sm" variant="plain" phases={["Working…"]} end="1m 12s" />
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
