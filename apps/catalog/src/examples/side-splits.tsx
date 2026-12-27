import { APP_COMMAND, commandKeys } from "@repo/settings/shortcuts";
import {
  BACK_BUTTON_LOOK,
  BackButton,
  IconButton,
  PaneBar,
  SIDE_SPLIT_AT,
  SideSplit,
  type SideSplitAt,
  TEXT_TONE,
  TEXT_VARIANT,
  Text,
  useSideSplit,
} from "@repo/ui";
import { GLYPH } from "@repo/ui/icons";
import { useState } from "react";
import type { Example } from "../example";
import { CatalogSection } from "../section";

const BOUNDS = { MIN: 160, MAX: 320, DEFAULT: 200 } as const;

const MAIN_MIN = 200;

function SplitBox({
  narrow,
  at = SIDE_SPLIT_AT.END,
}: {
  narrow: boolean;
  at?: SideSplitAt;
}): React.JSX.Element {
  const [open, setOpen] = useState(true);
  const [width, setWidth] = useState<number | undefined>(undefined);

  const split = useSideSplit({
    at,
    open,
    width,
    bounds: BOUNDS,
    mainMin: MAIN_MIN,
    label: "Resize pane",
    onResize: setWidth,
  });

  const close = () => setOpen(false);

  return (
    <div className={narrow ? "catalog-side-split catalog-side-split-narrow" : "catalog-side-split"}>
      <SideSplit
        split={split}
        main={
          <div className="catalog-side-split-view">
            <Text variant={TEXT_VARIANT.CAPTION} tone={TEXT_TONE.MUTED}>
              The view
            </Text>
            {open ? null : (
              <IconButton icon={<GLYPH.THREAD />} label="Open pane" onClick={() => setOpen(true)} />
            )}
          </div>
        }
        side={
          <>
            <PaneBar
              start={
                split.alone ? (
                  <BackButton
                    look={BACK_BUTTON_LOOK.GLYPH}
                    label="View"
                    place="the view"
                    onBack={close}
                    keys={commandKeys(APP_COMMAND.BACK)}
                  />
                ) : undefined
              }
              title="Pane"
              end={<IconButton icon={<GLYPH.CLOSE />} label="Close pane" onClick={close} />}
            />
            <div className="catalog-side-split-view">
              <Text variant={TEXT_VARIANT.CAPTION} tone={TEXT_TONE.MUTED}>
                {split.alone
                  ? "Alone, the view hidden"
                  : `Drag the edge · ${String(split.drawn)}px`}
              </Text>
            </div>
          </>
        }
      />
    </div>
  );
}

function SideSplits(): React.JSX.Element {
  return (
    <>
      <CatalogSection id="side-split-both" title="A pane beside the view">
        <SplitBox narrow={false} />
      </CatalogSection>
      <CatalogSection id="side-split-alone" title="Too narrow for both: the pane alone">
        <SplitBox narrow />
      </CatalogSection>
      <CatalogSection id="side-split-start" title="A pane before the view">
        <SplitBox narrow={false} at={SIDE_SPLIT_AT.START} />
      </CatalogSection>
    </>
  );
}

export const SIDE_SPLITS_EXAMPLE: Example = {
  id: "side-splits",
  title: "Side splits",
  Render: SideSplits,
};
