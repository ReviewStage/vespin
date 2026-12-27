import {
  CHOICE_SELECT,
  ChoiceList,
  DOCKED_TRAY_HEIGHT,
  DockedTray,
  PictureSet,
  PictureSetTile,
  TEXT_TONE,
  TEXT_VARIANT,
  TerminalIcon,
  Text,
} from "@repo/ui";
import { PICTURE_STATE, type PictureState } from "@repo/ui/picture-read";
import { useState } from "react";
import type { Example } from "../example";
import { CatalogSection } from "../section";
import { screenshot } from "./fixture-pictures";

const WORDS = {
  reason: "Needs you",
  open: "Decide",
  close: "Hide",
  resize: "Resize ask",
} as const;

const PLACE = { label: "Release manager", glyph: <TerminalIcon /> } as const;

const QUESTION = "Which header should ship with 0.63?";

const CONTEXT = [
  "Updated to v3 on the header audit page above.",
  "The dense header drops the empty row under the title and moves Copy and Refresh into the ⋯ menu.",
  "The roomy header keeps every action in the bar and adds a second line for the branch.",
  "Both versions are on the page, before and after, at 400px and at full width.",
] as const;

const SHOT = { width: 1200, height: 720 } as const;

const SHOT_WORDS = "Both headers at full width";

const SHOT_STATE: PictureState = {
  kind: PICTURE_STATE.READY,
  url: screenshot(SHOT.width, SHOT.height, "#7aa7f4", "#3d5ac8"),
};

const OPTIONS = [
  { value: "dense", label: "Dense header", detail: "One line, actions in ⋯" },
  { value: "roomy", label: "Roomy header", detail: "Every action in the bar" },
] as const;

function Tray({ startsOpen }: { startsOpen: boolean }): React.JSX.Element {
  const [open, setOpen] = useState(startsOpen);
  const [height, setHeight] = useState<number>(DOCKED_TRAY_HEIGHT.DEFAULT);
  const [picked, setPicked] = useState<readonly string[]>([]);

  return (
    <div className="catalog-docked-pane">
      <div className="catalog-docked-page">
        <Text variant={TEXT_VARIANT.CAPTION} tone={TEXT_TONE.MUTED}>
          The page the ask names
        </Text>
      </div>
      <DockedTray
        label="Ask on this page"
        words={WORDS}
        place={PLACE}
        summary={QUESTION}
        summaryWords={QUESTION}
        open={open}
        onOpenChange={setOpen}
        height={height}
        onResize={setHeight}
        context={
          <>
            <PictureSet label="Pictures the agent showed" count={1}>
              <PictureSetTile
                state={SHOT_STATE}
                width={SHOT.width}
                height={SHOT.height}
                words={SHOT_WORDS}
                onOpen={() => undefined}
              />
            </PictureSet>
            {CONTEXT.map((line) => (
              <Text key={line}>{line}</Text>
            ))}
          </>
        }
      >
        <ChoiceList
          legend={QUESTION}
          select={CHOICE_SELECT.MANY}
          options={OPTIONS}
          value={picked}
          onChange={setPicked}
        />
      </DockedTray>
    </div>
  );
}

function DockedTrays(): React.JSX.Element {
  return (
    <>
      <CatalogSection id="docked-tray-folded" title="Folded to one line the whole head opens">
        <Tray startsOpen={false} />
      </CatalogSection>
      <CatalogSection
        id="docked-tray-open"
        title="Opened: its context folded above the ask, its top edge resizing"
      >
        <Tray startsOpen />
      </CatalogSection>
    </>
  );
}

export const DOCKED_TRAYS_EXAMPLE: Example = {
  id: "docked-trays",
  title: "Docked trays",
  Render: DockedTrays,
};
