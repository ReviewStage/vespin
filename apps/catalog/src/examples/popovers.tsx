import {
  BUTTON_VARIANT,
  Button,
  GAP,
  Inline,
  JUSTIFY,
  MenuCardFrame,
  Popover,
  type PopoverProps,
  SearchField,
  Text,
} from "@repo/ui";
import { type ReactNode, useId, useState } from "react";
import type { Example } from "../example";
import { CatalogSection } from "../section";

const SIDES = ["right", "top", "bottom", "left"] as const;

function Hung({
  label,
  children,
  ...props
}: Omit<PopoverProps, "open" | "onClose"> & {
  label: string;
  children: ReactNode;
}): React.JSX.Element {
  const [open, setOpen] = useState(false);
  const id = useId();

  return (
    <div className="catalog-anchor">
      <Button
        variant={BUTTON_VARIANT.OUTLINE}
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-controls={open ? id : undefined}
        onClick={() => setOpen(!open)}
      >
        {label}
      </Button>
      <Popover {...props} open={open} id={id} replayUnmasked onClose={() => setOpen(false)}>
        {children}
      </Popover>
    </div>
  );
}

function ServerSearch(): React.JSX.Element {
  const [query, setQuery] = useState("");

  return (
    <SearchField
      label="Search servers"
      placeholder="Search servers"
      value={query}
      onChange={setQuery}
    />
  );
}

function PopoversExample(): React.JSX.Element {
  return (
    <>
      <CatalogSection id="popover-card" title="A card and a frame of its own">
        <div className="catalog-popover-stage">
          <Inline gap={GAP.CONTROL} justify={JUSTIFY.BETWEEN}>
            <Hung
              label="Context usage"
              title="Context usage"
              description="As of the agent's last step."
            >
              <Text>62% of the context window is in use.</Text>
            </Hung>
            <Hung label="MCP servers" align="end" unstyled aria-label="MCP servers">
              <MenuCardFrame>
                <ServerSearch />
              </MenuCardFrame>
            </Hung>
          </Inline>
        </div>
      </CatalogSection>
      <CatalogSection id="popover-sides" title="From each side">
        <div className="catalog-popover-stage">
          <Inline gap={GAP.CONTROL} justify={JUSTIFY.BETWEEN}>
            {SIDES.map((side) => (
              <Hung key={side} label={side} side={side} align="center" title={side}>
                <Text>Hung from the button.</Text>
              </Hung>
            ))}
          </Inline>
        </div>
      </CatalogSection>
    </>
  );
}

export const POPOVERS_EXAMPLE: Example = {
  id: "popovers",
  title: "Popovers",
  Render: PopoversExample,
};
