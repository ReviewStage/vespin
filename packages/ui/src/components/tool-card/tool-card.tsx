import { GLYPH_STATE, glyphStateWords } from "@repo/features/glyph-state";
import { TOOL_FAILED } from "@repo/features/tool-call-block";
import { type ReactNode, useState } from "react";
import { cn } from "../../cn.js";
import { GLYPH } from "../../icons/glyph-registry.js";
import { CallDoneIcon } from "../../icons/lucide-glyphs.js";
import { BUTTON_SIZE } from "../button/button.js";
import { CopyButton } from "../copy-button/copy-button.js";
import {
  DISCLOSURE_BODY,
  DISCLOSURE_TURN,
  DisclosureBody,
  DisclosureChevron,
} from "../disclosure/disclosure.js";
import { GLYPH_ARRIVAL, GLYPH_INK, GlyphSlot } from "../glyph-slot/glyph-slot.js";
import { SPINNER_SIZE, SpinnerRing } from "../spinner/spinner.js";

export const TOOL_CARD_STATUS = {
  RUNNING: "running",
  DONE: "done",
  FAILED: "failed",
} as const;

export type ToolCardStatusKind = (typeof TOOL_CARD_STATUS)[keyof typeof TOOL_CARD_STATUS];

const ERROR_WHAT = "error";

const TILE =
  "ui-tool-card-tile inline-flex flex-none items-center justify-center rounded-ui-8 border border-card-edge";

export function ToolCard({ children }: { children: ReactNode }): React.JSX.Element {
  return (
    <div className="ui-tool-card min-w-0 rounded-ui-12 border border-card-edge bg-card-surface text-caption shadow-card-soft">
      {children}
    </div>
  );
}

export function ToolCardTile({
  label,
  children,
}: {
  label?: string | undefined;
  children: ReactNode;
}): React.JSX.Element {
  return (
    <span className={cn(TILE, "size-6.5 bg-muted")}>
      <GlyphSlot ink={GLYPH_INK.TEXT} inset label={label}>
        {children}
      </GlyphSlot>
    </span>
  );
}

export function ToolCardStack({ tiles }: { tiles: readonly ReactNode[] }): React.JSX.Element {
  return (
    <span className="ui-tool-card-stack flex flex-none -space-x-1" aria-hidden="true">
      {tiles.map((tile, at) => (
        <span
          key={at}
          className={cn(TILE, "size-6 bg-card-surface ring-2 ring-(--ui-color-ground)")}
        >
          <GlyphSlot ink={GLYPH_INK.TEXT} inset>
            {tile}
          </GlyphSlot>
        </span>
      ))}
    </span>
  );
}

function StatusMark({ status }: { status: ToolCardStatusKind }): React.JSX.Element {
  const [first] = useState(status);

  switch (status) {
    case TOOL_CARD_STATUS.RUNNING:
      return (
        <span
          className="inline-flex"
          role="img"
          aria-label={glyphStateWords(GLYPH_STATE.WORKING, false)}
        >
          <SpinnerRing size={SPINNER_SIZE.SMALL} />
        </span>
      );
    case TOOL_CARD_STATUS.DONE:
      return (
        <GlyphSlot
          ink={GLYPH_INK.TEXT}
          inset
          arrival={first === status ? undefined : GLYPH_ARRIVAL.CHECK}
        >
          <CallDoneIcon />
        </GlyphSlot>
      );
    case TOOL_CARD_STATUS.FAILED:
      return (
        <GlyphSlot ink={GLYPH_INK.INHERIT} inset>
          <GLYPH.FAILED />
        </GlyphSlot>
      );
  }
}

export function ToolCardStatus({
  status,
  children,
}: {
  status: ToolCardStatusKind | undefined;
  children?: ReactNode;
}): React.JSX.Element {
  const failed = status === TOOL_CARD_STATUS.FAILED;

  return (
    <span
      className={cn(
        "ui-tool-card-status inline-flex flex-none items-center gap-ui-6 whitespace-nowrap tabular-nums",
        failed ? "text-danger" : "text-muted-foreground",
      )}
      data-status={status}
    >
      {status === undefined ? null : <StatusMark status={status} />}
      {children}
      {failed ? <span>{TOOL_FAILED}</span> : null}
    </span>
  );
}

export function ToolCardChevron(): React.JSX.Element {
  return <DisclosureChevron turn={DISCLOSURE_TURN.DOWN} />;
}

export function ToolCardBody({
  className,
  children,
}: {
  className?: string | undefined;
  children: ReactNode;
}): React.JSX.Element {
  return (
    <DisclosureBody inset={DISCLOSURE_BODY.NONE}>
      <div
        className={cn(
          "ui-tool-card-body flex min-w-0 flex-col gap-ui-12 border-t border-card-edge p-ui-12",
          className,
        )}
      >
        {children}
      </div>
    </DisclosureBody>
  );
}

export function ToolCardFoot({ children }: { children: ReactNode }): React.JSX.Element {
  return (
    <div className="ui-tool-card-foot min-w-0 border-t border-card-edge p-ui-12">{children}</div>
  );
}

export function ToolCardError({
  text,
  copy,
}: {
  text: string;
  copy: (text: string) => Promise<void>;
}): React.JSX.Element {
  return (
    <div
      className="ui-tool-card-error flex min-w-0 items-start gap-ui-8 rounded-ui-8 border border-danger/20 bg-danger/8 py-ui-4 ps-ui-12 pe-ui-4 text-danger"
      data-tool-error=""
    >
      <span className="flex h-control-compact flex-none items-center">
        <GlyphSlot ink={GLYPH_INK.INHERIT} inset>
          <GLYPH.FAILED />
        </GlyphSlot>
      </span>
      <p className="m-0 max-h-tool-card-error min-w-0 flex-1 overflow-y-auto overscroll-contain py-1.25 text-caption whitespace-pre-line wrap-anywhere select-text">
        {text}
      </p>
      <CopyButton text={text} what={ERROR_WHAT} size={BUTTON_SIZE.COMPACT} copy={copy} />
    </div>
  );
}
