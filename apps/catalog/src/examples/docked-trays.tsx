import { BUTTON_VARIANT, Button, DockedTray, TerminalIcon, Text } from "@repo/ui";
import { useState } from "react";
import type { Example } from "../example";
import { CatalogSection } from "../section";

const WORDS = { reason: "Asked you", open: "Decide", close: "Hide" } as const;

const PLACE = { label: "Release manager", glyph: <TerminalIcon /> } as const;

const QUESTION = "Which header should ship with 0.63?";

function Tray({ startsOpen }: { startsOpen: boolean }): React.JSX.Element {
  const [open, setOpen] = useState(startsOpen);

  return (
    <DockedTray
      label="Ask on this page"
      words={WORDS}
      place={PLACE}
      summary={QUESTION}
      summaryWords={QUESTION}
      open={open}
      onOpenChange={setOpen}
    >
      <Text>Both versions are on the page above.</Text>
      <Button variant={BUTTON_VARIANT.OUTLINE}>Dense header</Button>
    </DockedTray>
  );
}

function DockedTrays(): React.JSX.Element {
  return (
    <>
      <CatalogSection id="docked-tray-folded" title="Folded to one quiet line under its pane">
        <Tray startsOpen={false} />
      </CatalogSection>
      <CatalogSection id="docked-tray-open" title="Opened into its tray, capped and scrolling">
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
