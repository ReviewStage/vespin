import { BUTTON_VARIANT, Button, IconButton, PopoverCard, Text } from "@repo/ui";
import { RefreshCwIcon } from "@repo/ui/icons";
import { useRef, useState } from "react";
import type { Example } from "../example";
import { CatalogSection } from "../section";

function PopoverCardsExample(): React.JSX.Element {
  const [open, setOpen] = useState(false);
  const anchor = useRef<HTMLButtonElement>(null);

  return (
    <CatalogSection id="popover-cards" title="Above what opened it, with an action in its head">
      <Button
        ref={anchor}
        variant={BUTTON_VARIANT.OUTLINE}
        aria-haspopup="dialog"
        aria-expanded={open}
        onClick={() => setOpen(!open)}
      >
        Usage
      </Button>
      <PopoverCard
        title="Usage"
        anchor={anchor}
        open={open}
        onOpenChange={setOpen}
        actions={<IconButton icon={<RefreshCwIcon />} label="Refresh usage" />}
      >
        <Text>5-hour limit, 38% used</Text>
      </PopoverCard>
    </CatalogSection>
  );
}

export const POPOVER_CARDS_EXAMPLE: Example = {
  id: "popover-cards",
  title: "Popover cards",
  Render: PopoverCardsExample,
};
