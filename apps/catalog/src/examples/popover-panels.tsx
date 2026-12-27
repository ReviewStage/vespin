import {
  AnchoredPopover,
  BUTTON_VARIANT,
  Button,
  COPY_LOOK,
  CopyButton,
  GAP,
  HoverPopover,
  HoverPopoverContent,
  HoverPopoverTrigger,
  Inline,
  JUSTIFY,
  POPOVER_ALIGN,
  POPOVER_PANEL_LOOK,
  PopoverCardHead,
  PopoverPanel,
  type PopoverPanelLook,
  SearchField,
  TEXT_TONE,
  Text,
} from "@repo/ui";
import { useId, useRef, useState } from "react";
import type { Example } from "../example";
import { CatalogSection } from "../section";

function Hung({ look, label }: { look: PopoverPanelLook; label: string }): React.JSX.Element {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const panelId = useId();
  const root = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const field = useRef<HTMLInputElement>(null);

  const close = () => {
    setOpen(false);
    trigger.current?.focus();
  };

  const menu = look === POPOVER_PANEL_LOOK.MENU;

  return (
    <div className="catalog-anchor" ref={root}>
      <Button
        ref={trigger}
        variant={BUTTON_VARIANT.OUTLINE}
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-controls={open ? panelId : undefined}
        onClick={() => setOpen(!open)}
      >
        {label}
      </Button>
      <AnchoredPopover open={open} align={menu ? POPOVER_ALIGN.END : POPOVER_ALIGN.START}>
        <PopoverPanel
          open={open}
          id={panelId}
          title={label}
          look={look}
          closeLabel={menu ? undefined : "Close"}
          initialFocus={menu ? field : undefined}
          onDismiss={close}
          onLeave={(left) => {
            if (!(left instanceof Node && root.current?.contains(left))) setOpen(false);
          }}
        >
          {menu ? (
            <SearchField
              ref={field}
              label="Search servers"
              placeholder="Search servers"
              value={query}
              onChange={setQuery}
            />
          ) : (
            <>
              <Text>62% of the context window is in use.</Text>
              <Text tone={TEXT_TONE.MUTED}>As of the agent's last step.</Text>
            </>
          )}
        </PopoverPanel>
      </AnchoredPopover>
    </div>
  );
}

function Hovered(): React.JSX.Element {
  const [open, setOpen] = useState(false);
  const trigger = useRef<HTMLButtonElement>(null);

  return (
    <HoverPopover open={open} onOpenChange={setOpen}>
      <HoverPopoverTrigger
        ref={trigger}
        render={<Button variant={BUTTON_VARIANT.OUTLINE}>Context usage</Button>}
      />
      <HoverPopoverContent label="Context usage" anchor={trigger}>
        <div className="p-card-inset-snug">
          <Text>62% of the context window is in use.</Text>
        </div>
      </HoverPopoverContent>
    </HoverPopover>
  );
}

function PopoverPanelsExample(): React.JSX.Element {
  return (
    <>
      <CatalogSection id="popover-panel-looks" title="A card and a menu">
        <div className="catalog-popover-stage">
          <Inline gap={GAP.CONTROL} justify={JUSTIFY.BETWEEN}>
            <Hung look={POPOVER_PANEL_LOOK.CARD} label="Context usage" />
            <Hung look={POPOVER_PANEL_LOOK.MENU} label="MCP servers" />
          </Inline>
        </div>
      </CatalogSection>
      <CatalogSection id="hover-popover" title="Opens on hover, focus stays where it was">
        <Hovered />
      </CatalogSection>
      <CatalogSection id="popover-card-head" title="A card's head with a control of its own">
        <div className="catalog-popover">
          <PopoverCardHead
            title="Resources"
            actions={
              <CopyButton
                look={COPY_LOOK.ICON}
                text="CPU 12.0% Memory 1.1 GB"
                what="processes"
                copy={async () => undefined}
              />
            }
          />
        </div>
      </CatalogSection>
    </>
  );
}

export const POPOVER_PANELS_EXAMPLE: Example = {
  id: "popover-panels",
  title: "Popover panels",
  Render: PopoverPanelsExample,
};
