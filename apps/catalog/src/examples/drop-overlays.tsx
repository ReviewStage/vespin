import { DROP_PAYLOAD, DropOverlay, type Dropped, Text, useDropTarget } from "@repo/ui";
import { useState } from "react";
import type { Example } from "../example";
import { CatalogSection } from "../section";

const TAKES = [DROP_PAYLOAD.FILES, DROP_PAYLOAD.LINK, DROP_PAYLOAD.TEXT];

function said(dropped: Dropped | undefined): string {
  if (dropped === undefined) return "Drag a file, a link, or some text here.";

  if (dropped.kind === DROP_PAYLOAD.FILES) {
    return `Took ${dropped.files.map((file) => file.name).join(", ")}`;
  }

  return dropped.kind === DROP_PAYLOAD.LINK ? `Took ${dropped.link}` : `Took “${dropped.text}”`;
}

function LiveDropPane(): React.JSX.Element {
  const [dropped, setDropped] = useState<Dropped>();
  const drop = useDropTarget(setDropped, { takes: TAKES });

  return (
    <div className="catalog-drop-pane" {...drop.target}>
      <Text>{said(dropped)}</Text>
      <DropOverlay over={drop.over} title="Drop to upload" detail="Adds to your message to Ada" />
    </div>
  );
}

function DropOverlays(): React.JSX.Element {
  return (
    <>
      <CatalogSection id="drop-overlay" title="A file carried over a pane">
        <div className="catalog-drop-pane">
          <Text>The conversation stays under the overlay.</Text>
          <DropOverlay over title="Drop to upload" detail="Adds to your message to Ada" />
        </div>
      </CatalogSection>
      <CatalogSection id="drop-overlay-title-only" title="Without a detail line">
        <div className="catalog-drop-pane">
          <DropOverlay over title="Drop to upload" />
        </div>
      </CatalogSection>
      <CatalogSection id="drop-overlay-live" title="Live">
        <LiveDropPane />
      </CatalogSection>
    </>
  );
}

export const DROP_OVERLAYS_EXAMPLE: Example = {
  id: "drop-overlays",
  title: "Drop overlays",
  Render: DropOverlays,
};
