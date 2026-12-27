import {
  linkChoice,
  markChoices,
  WRITING_BLOCK,
  WRITING_MARK,
  writingChoice,
} from "@repo/settings/shortcuts";
import { FormatToolbar, LinkField, POPOVER_SIDE, RectFloat } from "@repo/ui";
import { useRef } from "react";
import type { Example } from "../example";
import { CatalogSection } from "../section";

const ignore = () => undefined;

function FloatsByWords(): React.JSX.Element {
  const words = useRef<HTMLElement>(null);
  const box = () => words.current?.getBoundingClientRect();

  return (
    <div className="catalog-anchor catalog-popover-stage">
      <p>
        An admin invites a teammate by email, and the invite lands as a{" "}
        <mark ref={words}>single-use link</mark> that expires after a week.
      </p>
      <RectFloat open anchor={box}>
        <FormatToolbar
          choices={markChoices()}
          link={linkChoice()}
          marks={[WRITING_MARK.BOLD]}
          onMark={ignore}
          quote={{ choice: writingChoice(WRITING_BLOCK.QUOTE), pressed: false, onToggle: ignore }}
        />
      </RectFloat>
      <RectFloat open anchor={box} side={POPOVER_SIDE.BELOW}>
        <LinkField onApply={ignore} onCancel={ignore} />
      </RectFloat>
    </div>
  );
}

function RectFloatExample(): React.JSX.Element {
  return (
    <CatalogSection id="rect-float" title="Over and under selected words">
      <FloatsByWords />
    </CatalogSection>
  );
}

export const RECT_FLOAT_EXAMPLE: Example = {
  id: "rect-float",
  title: "Rect float",
  Render: RectFloatExample,
};
