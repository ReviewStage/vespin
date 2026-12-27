import { CountTiles } from "@repo/ui";
import { GLYPH } from "@repo/ui/icons";
import { useState } from "react";
import type { Example } from "../example";
import { CatalogSection } from "../section";

function Tiles(): React.JSX.Element {
  const [waiting, setWaiting] = useState(3);

  return (
    <div style={{ maxWidth: 360 }}>
      <CountTiles
        label="Places"
        tiles={[
          {
            key: "catch-up",
            icon: <GLYPH.CATCH_UP />,
            label: "Catch up",
            count: waiting,
            accent: waiting > 0,
            onPress: () => setWaiting(Math.max(0, waiting - 1)),
          },
          {
            key: "drafts",
            icon: <GLYPH.DRAFTS_AND_SENT />,
            label: "Drafts & sent",
            count: 0,
            onPress: () => setWaiting(3),
          },
          {
            key: "search",
            icon: <GLYPH.SEARCH />,
            label: "Search",
            count: undefined,
            onPress: () => setWaiting(3),
          },
        ]}
      />
    </div>
  );
}

function CountTilesExample(): React.JSX.Element {
  return (
    <CatalogSection
      id="count-tiles"
      title="Places in a row that scrolls sideways: one tinted while it waits, one at 0, one not yet counted"
    >
      <Tiles />
    </CatalogSection>
  );
}

export const COUNT_TILES_EXAMPLE: Example = {
  id: "count-tiles",
  title: "Count tiles",
  Render: CountTilesExample,
};
