import type { ReactNode } from "react";
import { useId } from "react";
import { DockChevronIcon } from "../../icons/lucide-glyphs.js";
import { BUTTON_SIZE, BUTTON_VARIANT, Button } from "../button/button.js";
import { OneLine } from "../one-line/one-line.js";
import { TEXT_ELEMENT, TEXT_TONE, TEXT_VARIANT, Text } from "../text/text.js";

export interface DockedTrayWords {
  readonly lead: string;
  readonly open: string;
  readonly close: string;
}

export function DockedTray({
  label,
  words,
  summary,
  open,
  onOpenChange,
  children,
}: {
  label: string;
  words: DockedTrayWords;
  summary: ReactNode;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  children: ReactNode;
}): React.JSX.Element {
  const body = useId();

  return (
    <section
      className="ui-docked-tray flex min-h-0 flex-none flex-col border-t border-border"
      aria-label={label}
      data-open={open ? "" : undefined}
    >
      <div className="ui-docked-tray-bar flex min-w-0 flex-none items-center gap-control-gap px-list-inset py-tight-gap">
        <span className="ui-docked-tray-lead flex-none">
          <Text as={TEXT_ELEMENT.SPAN} variant={TEXT_VARIANT.LABEL} tone={TEXT_TONE.MUTED}>
            {words.lead}
          </Text>
        </span>
        <span className="ui-docked-tray-rule flex-none text-muted-foreground" aria-hidden="true">
          ·
        </span>
        <div className="ui-docked-tray-summary min-w-0 flex-1 text-label">
          <OneLine>{summary}</OneLine>
        </div>
        <Button
          variant={BUTTON_VARIANT.QUIET}
          size={BUTTON_SIZE.COMPACT}
          trailing={<DockChevronIcon aria-hidden="true" />}
          aria-expanded={open}
          aria-controls={body}
          onClick={() => onOpenChange(!open)}
        >
          {open ? words.close : words.open}
        </Button>
      </div>
      <div
        id={body}
        className="ui-docked-tray-body min-h-0 flex-1 overflow-y-auto px-list-inset pb-list-inset"
        hidden={!open}
      >
        {open ? children : null}
      </div>
    </section>
  );
}
