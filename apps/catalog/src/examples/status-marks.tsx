import { AttentionMark, FailedMark, GAP, GeminiSpark, Inline, TEXT_VARIANT, Text } from "@repo/ui";
import type { Example } from "../example";
import { CatalogSection } from "../section";

function StatusMarks(): React.JSX.Element {
  return (
    <>
      <CatalogSection id="status-marks" title="Something wanting your hand, and a failure">
        <Inline gap={GAP.SECTION}>
          <Inline gap={GAP.CONTROL}>
            <AttentionMark />
            <Text variant={TEXT_VARIANT.CAPTION}>attention</Text>
          </Inline>
          <Inline gap={GAP.CONTROL}>
            <FailedMark />
            <Text variant={TEXT_VARIANT.CAPTION}>failed</Text>
          </Inline>
        </Inline>
      </CatalogSection>
      <CatalogSection id="gemini-spark" title="Gemini's spark, in its gradient">
        <GeminiSpark className="size-icon-40" />
      </CatalogSection>
    </>
  );
}

export const STATUS_MARKS_EXAMPLE: Example = {
  id: "status-marks",
  title: "Status marks",
  Render: StatusMarks,
};
