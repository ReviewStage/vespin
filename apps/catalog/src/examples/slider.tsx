import {
  GAP,
  SLIDER_LOOK,
  Slider,
  type SliderSegment,
  Stack,
  TEXT_TONE,
  TEXT_VARIANT,
  Text,
} from "@repo/ui";
import { useState } from "react";
import type { Example } from "../example";
import { CatalogSection } from "../section";

const CHAPTER_SEGMENTS: readonly SliderSegment[] = [
  { label: "Sign in", start: 0, end: 18, valueText: "0:00" },
  { label: "Create workspace", start: 18, end: 42, valueText: "0:18" },
  { label: "Verify invite", start: 42, end: 60, valueText: "0:42" },
];

function Sliders(): React.JSX.Element {
  const [amount, setAmount] = useState(50);
  const [step, setStep] = useState(2);
  const [chapterAt, setChapterAt] = useState(26);

  return (
    <>
      <CatalogSection id="slider-percent" title="Zero to a hundred">
        <Stack gap={GAP.ICON}>
          <Text variant={TEXT_VARIANT.CAPTION} tone={TEXT_TONE.MUTED}>
            {`Swipe position · ${String(amount)}%`}
          </Text>
          <Slider value={amount} onChange={setAmount} label="Swipe position" />
        </Stack>
      </CatalogSection>
      <CatalogSection id="slider-range" title="A short range">
        <Stack gap={GAP.ICON}>
          <Text variant={TEXT_VARIANT.CAPTION} tone={TEXT_TONE.MUTED}>
            {`Step · ${String(step)} of 5`}
          </Text>
          <Slider value={step} onChange={setStep} label="Step" min={1} max={5} />
        </Stack>
      </CatalogSection>
      <CatalogSection id="slider-segmented" title="Segmented chapters">
        <Stack gap={GAP.ICON}>
          <Text variant={TEXT_VARIANT.CAPTION} tone={TEXT_TONE.MUTED}>
            {`Playhead · 0:${String(chapterAt).padStart(2, "0")} / 1:00`}
          </Text>
          <Slider
            value={chapterAt}
            onChange={setChapterAt}
            label="Chapters"
            max={60}
            look={SLIDER_LOOK.SEGMENTED}
            segments={CHAPTER_SEGMENTS}
          />
        </Stack>
      </CatalogSection>
    </>
  );
}

export const SLIDER_EXAMPLE: Example = {
  id: "slider",
  title: "Slider",
  Render: Sliders,
};
