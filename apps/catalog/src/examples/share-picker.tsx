import { BUTTON_VARIANT, Button, SharePicker } from "@repo/ui";
import { useState } from "react";
import type { Example } from "../example";
import { CatalogSection } from "../section";
import { SHARE_SOURCES } from "./share-fixtures";

const AGENT_NAME = "Redesign the call card";

function SharePickers(): React.JSX.Element {
  const [open, setOpen] = useState(false);

  return (
    <CatalogSection id="share-picker-states" title="The window picker: windows and displays">
      <Button variant={BUTTON_VARIANT.OUTLINE} aria-haspopup="dialog" onClick={() => setOpen(true)}>
        Share a window…
      </Button>
      <SharePicker
        open={open}
        agentName={AGENT_NAME}
        sources={SHARE_SOURCES}
        onShare={() => setOpen(false)}
        onCancel={() => setOpen(false)}
      />
    </CatalogSection>
  );
}

export const SHARE_PICKER_EXAMPLE: Example = {
  id: "share-picker",
  title: "Window picker",
  Render: SharePickers,
};
