import { STATUS_TONE } from "@repo/brand/status-tone";
import type { ReactNode } from "react";
import { useId, useState } from "react";
import { cssCustomProperties } from "../../css.js";
import { useClipped } from "../../use-clipped.js";
import { DisclosureChevron } from "../disclosure/disclosure.js";
import { INLINE_REF_LOOK, InlineRef } from "../inline-ref/inline-ref.js";
import { INLINE_REF_FIT } from "../inline-ref/inline-ref-fit.js";
import { LINE_BUTTON_LOOK, LineButton } from "../line-button/line-button.js";
import { MetaReason } from "../meta-reason/meta-reason.js";
import { OneLine } from "../one-line/one-line.js";
import { RESIZE_EDGE_SIDE, ResizeEdge, useResizeEdge } from "../resize-edge/resize-edge.js";
import { WordsFold } from "../show-more-row/words-fold.js";

export interface DockedTrayWords {
  readonly reason: string;
  readonly open: string;
  readonly close: string;
  readonly resize: string;
}

export interface DockedTrayPlace {
  readonly label: string;
  readonly glyph: ReactNode;
}

export const DOCKED_TRAY_HEIGHT = {
  MIN: 160,
  DEFAULT: 320,
} as const;

const PANE_KEPT_SHARE = 0.25;

function paneKept(pane: HTMLElement): number {
  return pane.getBoundingClientRect().height * PANE_KEPT_SHARE;
}

function TrayContext({ children }: { children: ReactNode }): React.JSX.Element {
  const id = useId();
  const [folded, setFolded] = useState(true);
  const [measured, clipped] = useClipped();

  return (
    <div className="ui-docked-tray-context flex min-w-0 flex-col items-start gap-tight-gap">
      <div
        ref={measured}
        id={id}
        className="ui-docked-tray-context-words self-stretch"
        data-folded={folded}
        data-cut={folded && clipped}
      >
        {children}
      </div>
      {folded && !clipped ? null : (
        <WordsFold folded={folded} controls={id} onToggle={() => setFolded((was) => !was)} />
      )}
    </div>
  );
}

export function DockedTray({
  label,
  words,
  place,
  summary,
  summaryWords,
  open,
  onOpenChange,
  height,
  onResize,
  context,
  children,
}: {
  label: string;
  words: DockedTrayWords;
  place: DockedTrayPlace;
  summary: ReactNode;
  summaryWords: string;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  height: number;
  onResize: (height: number) => void;
  context?: ReactNode;
  children: ReactNode;
}): React.JSX.Element {
  const body = useId();

  const edge = useResizeEdge({
    side: RESIZE_EDGE_SIDE.TOP,
    width: height,
    bounds: DOCKED_TRAY_HEIGHT,
    reserve: paneKept,
    label: words.resize,
    onResize,
  });

  return (
    <section
      className="ui-docked-tray relative flex min-h-0 flex-none flex-col"
      aria-label={label}
      data-open={open ? "" : undefined}
      style={open ? cssCustomProperties({ "--docked-tray-height": `${height}px` }) : undefined}
    >
      {open ? <ResizeEdge edge={edge} /> : null}
      <div className="ui-docked-tray-head flex-none">
        <LineButton
          look={LINE_BUTTON_LOOK.HEAD}
          aria-label={`${place.label} · ${summaryWords} · ${words.reason}, ${open ? words.close : words.open}`}
          aria-expanded={open}
          aria-controls={body}
          onClick={() => onOpenChange(!open)}
        >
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
          <DisclosureChevron open={open} />
        </LineButton>
      </div>
      <div
        id={body}
        className="ui-docked-tray-body flex [&[hidden]]:hidden min-h-0 flex-1 flex-col gap-block-gap overflow-y-auto px-card-head-inline pt-ui-12 pb-card-head-block"
        hidden={!open}
      >
        {open ? (
          <>
            {context === undefined ? null : <TrayContext>{context}</TrayContext>}
            {children}
          </>
        ) : null}
      </div>
    </section>
  );
}
