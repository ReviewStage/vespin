import type { ReactNode } from "react";
import { useId } from "react";
import { STATUS_TONE } from "../../status-tone.js";
import { BUTTON_SIZE, IconButton } from "../button/button.js";
import { DisclosureChevron } from "../disclosure/disclosure.js";
import { INLINE_REF_LOOK, InlineRef } from "../inline-ref/inline-ref.js";
import { INLINE_REF_FIT } from "../inline-ref/inline-ref-fit.js";
import { MetaReason } from "../meta-reason/meta-reason.js";
import { OneLine } from "../one-line/one-line.js";
import { Tooltip } from "../tooltip/hint.js";

export interface DockedTrayWords {
  readonly reason: string;
  readonly open: string;
  readonly close: string;
}

export interface DockedTrayPlace {
  readonly label: string;
  readonly glyph: ReactNode;
}

export function DockedTray({
  label,
  words,
  place,
  summary,
  summaryWords,
  open,
  onOpenChange,
  children,
}: {
  label: string;
  words: DockedTrayWords;
  place: DockedTrayPlace;
  summary: ReactNode;
  summaryWords: string;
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
      <div className="ui-docked-tray-head flex min-w-0 flex-none items-center gap-ui-8 bg-muted px-card-head-inline py-ui-6">
        <span className="ui-docked-tray-line flex min-w-0 flex-1 items-center gap-icon-gap-compact text-caption">
          <span className="ui-docked-tray-place flex min-w-0 max-w-1/2 flex-none items-center">
            <InlineRef
              look={INLINE_REF_LOOK.WASH}
              fit={INLINE_REF_FIT.LINE}
              glyph={place.glyph}
              label={place.label}
              hint={false}
            />
          </span>
          <span className="text-muted-foreground" aria-hidden="true">
            ·
          </span>
          <OneLine className="ui-docked-tray-summary text-foreground" words={summaryWords}>
            {summary}
          </OneLine>
          <MetaReason reason={{ words: words.reason, tone: STATUS_TONE.ATTENTION }} />
        </span>
        <Tooltip label={open ? words.close : words.open}>
          <IconButton
            icon={<DisclosureChevron open={open} />}
            label={open ? words.close : words.open}
            size={BUTTON_SIZE.COMPACT}
            aria-expanded={open}
            aria-controls={body}
            onClick={() => onOpenChange(!open)}
          />
        </Tooltip>
      </div>
      <div
        id={body}
        className="ui-docked-tray-body min-h-0 flex-1 overflow-y-auto border-t border-card-edge px-card-head-inline pt-ui-8 pb-card-head-block"
        hidden={!open}
      >
        {open ? children : null}
      </div>
    </section>
  );
}
