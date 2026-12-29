import { PRODUCT_NAME } from "@repo/features/product-name";
import { type ResourceGroup, ResourcesPopover } from "@repo/ui";
import { useState } from "react";
import type { Example } from "../example";
import { CatalogSection } from "../section";

const GROUPS: readonly ResourceGroup[] = [
  {
    name: PRODUCT_NAME,
    cpu: "11.7%",
    memory: "632 MB",
    rows: [
      { key: "window", name: "Window", cpu: "6.4%", memory: "336 MB" },
      { key: "background", name: "Background", cpu: "3.2%", memory: "204 MB" },
      { key: "graphics", name: "Graphics", cpu: "2.1%", memory: "55 MB" },
      { key: "helpers", name: "Helpers", cpu: "0.0%", memory: "37 MB" },
    ],
  },
  {
    name: "Agent commands",
    cpu: "212.7%",
    memory: "92 MB",
    rows: [
      { key: "1", name: "ffmpeg", cpu: "101.5%", memory: "18 MB" },
      { key: "2", name: "ffmpeg", cpu: "98.2%", memory: "18 MB" },
      { key: "3", name: "node", cpu: "12.6%", memory: "44 MB" },
      { key: "4", name: "python3", cpu: "0.4%", memory: "8 MB" },
      { key: "5", name: "zsh", cpu: "0.0%", memory: "2 MB" },
      { key: "6", name: "zsh", cpu: "0.0%", memory: "2 MB" },
    ],
  },
];

function OpenResources(): React.JSX.Element {
  const [open, setOpen] = useState(true);

  return (
    <ResourcesPopover
      label="Resources"
      open={open}
      onOpenChange={setOpen}
      headings={{ name: "Name", cpu: "CPU", memory: "Memory" }}
      groups={GROUPS}
      empty="Loading this Mac's processes"
      copy={{ text: `${PRODUCT_NAME} 11.7% 632 MB`, what: "processes", run: async () => undefined }}
    />
  );
}

function ResourcesPopovers(): React.JSX.Element {
  return (
    <CatalogSection id="resources-popover-open" title="Open over the app's processes">
      <div className="catalog-glyph-line">
        <OpenResources />
      </div>
    </CatalogSection>
  );
}

export const RESOURCES_POPOVERS_EXAMPLE: Example = {
  id: "resources-popovers",
  title: "Resources popovers",
  Render: ResourcesPopovers,
};
