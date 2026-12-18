import { BUTTON_VARIANT, Button, Inline, SharePicker, type ShareSource } from "@repo/ui";
import { useState } from "react";
import type { Example } from "../example";
import { CatalogSection } from "../section";
import { SHARE_SOURCES } from "./share-fixtures";

const AGENT_NAME = "Redesign the call card";

function Opener({
  label,
  sources,
}: {
  label: string;
  sources: readonly ShareSource[] | undefined;
}): React.JSX.Element {
  const [open, setOpen] = useState(false);
  const [openings, setOpenings] = useState(0);

  const show = () => {
    setOpen(true);
    setOpenings((count) => count + 1);
  };

  return (
    <>
      <Button variant={BUTTON_VARIANT.OUTLINE} aria-haspopup="dialog" onClick={show}>
        {label}
      </Button>
      <SharePicker
        key={openings}
        open={open}
        agentName={AGENT_NAME}
        sources={sources}
        onShare={() => setOpen(false)}
        onCancel={() => setOpen(false)}
      />
    </>
  );
}

function SharePickers(): React.JSX.Element {
  return (
    <CatalogSection
      id="share-picker-states"
      title="The window picker: windows and displays, still finding them, and none to share"
    >
      <Inline>
        <Opener label="Share a window…" sources={SHARE_SOURCES} />
        <Opener label="Share while finding windows…" sources={undefined} />
        <Opener label="Share with no windows…" sources={[]} />
      </Inline>
    </CatalogSection>
  );
}

export const SHARE_PICKER_EXAMPLE: Example = {
  id: "share-picker",
  title: "Window picker",
  Render: SharePickers,
};
