import { PRODUCT_NAME } from "@repo/features/product-name";
import { GAP, PROGRESS_TONE, Progress, Stack, TEXT_TONE, TEXT_VARIANT, Text } from "@repo/ui";
import type { Example } from "../example";
import { CatalogSection } from "../section";

const SHARES = [0, 42, 100] as const;

function ProgressBars(): React.JSX.Element {
  return (
    <>
      <CatalogSection id="progress-beside-words" title="Under the words that say it">
        <Stack gap={GAP.FIELD}>
          {SHARES.map((share) => (
            <Stack key={share} gap={GAP.ICON}>
              <Text variant={TEXT_VARIANT.CAPTION} tone={TEXT_TONE.MUTED}>
                {`Downloading ${PRODUCT_NAME} 4.2 · ${String(share)}%`}
              </Text>
              <Progress value={share} />
            </Stack>
          ))}
        </Stack>
      </CatalogSection>
      <CatalogSection id="progress-attention" title="Needing a person">
        <Stack gap={GAP.ICON}>
          <Text variant={TEXT_VARIANT.CAPTION} tone={TEXT_TONE.MUTED}>
            At its limit · back at 3:40 PM
          </Text>
          <Progress value={100} tone={PROGRESS_TONE.ATTENTION} />
        </Stack>
      </CatalogSection>
      <CatalogSection id="progress-context" title="A share with no words of its own">
        <Stack gap={GAP.FIELD}>
          <Progress value={42} tone={PROGRESS_TONE.MUTED} label="Context used" />
          <Progress value={92} tone={PROGRESS_TONE.DANGER} label="Context used" />
        </Stack>
      </CatalogSection>
      <CatalogSection id="progress-mark" title="Marked where it stops">
        <Stack gap={GAP.FIELD}>
          <Stack gap={GAP.ICON}>
            <Text variant={TEXT_VARIANT.CAPTION} tone={TEXT_TONE.MUTED}>
              Stops at 80%
            </Text>
            <Progress value={38} mark={80} />
          </Stack>
          <Stack gap={GAP.ICON}>
            <Text variant={TEXT_VARIANT.CAPTION} tone={TEXT_TONE.MUTED}>
              Stopped at 80%
            </Text>
            <Progress value={86} mark={80} tone={PROGRESS_TONE.ATTENTION} />
          </Stack>
        </Stack>
      </CatalogSection>
    </>
  );
}

export const PROGRESS_EXAMPLE: Example = {
  id: "progress",
  title: "Progress",
  Render: ProgressBars,
};
