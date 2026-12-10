import { CHAT_EDIT_WORDS } from "@repo/features/manager-chat-view";
import { type ReactNode, useId, useRef, useState } from "react";
import { ReplayUnmask } from "../../session-replay-marks.js";
import { useClipped } from "../../use-clipped.js";
import {
  AnchoredPopover,
  POPOVER_ALIGN,
  POPOVER_WIDTH,
} from "../anchored-popover/anchored-popover.js";
import { PopoverPanel } from "../popover-panel/popover-panel.js";
import { TEXT_BUTTON_TONE, TextButton } from "../text-button/text-button.js";
import { TIME_LOOK, Time } from "../time/time.js";

export const EDIT_HISTORY_READ = {
  READING: "reading",
  FAILED: "failed",
  READ: "read",
} as const;

export interface EditVersion {
  readonly text: string;
  readonly writtenAt: number;
}

export type EditHistoryRead =
  | { readonly state: typeof EDIT_HISTORY_READ.READING }
  | { readonly state: typeof EDIT_HISTORY_READ.FAILED }
  | { readonly state: typeof EDIT_HISTORY_READ.READ; readonly versions: readonly EditVersion[] };

export interface EditHistory {
  readonly by: ReactNode;
  readonly read: EditHistoryRead;
  readonly onOpen: () => void;
}

const NOTE = "ui-edit-history-note m-0 text-muted-foreground";

const WORDS =
  "ui-edit-history-words m-0 shrink-0 whitespace-pre-wrap wrap-anywhere text-body text-foreground data-[folded=true]:line-clamp-4";

function Version({ by, version }: { by: ReactNode; version: EditVersion }): React.JSX.Element {
  const id = useId();
  const [folded, setFolded] = useState(true);
  const [measured, clipped] = useClipped(version.text);

  return (
    <li className="ui-edit-history-version flex min-w-0 shrink-0 flex-col items-start gap-ui-2">
      <span className="flex min-w-0 items-baseline gap-ui-6 text-muted-foreground">
        <span className="font-ui-semibold text-foreground">{by}</span>
        <Time at={version.writtenAt} look={TIME_LOOK.DAY} />
      </span>
      <p ref={measured} id={id} className={WORDS} data-folded={folded}>
        {version.text}
      </p>
      {folded && !clipped ? null : (
        <TextButton
          tone={TEXT_BUTTON_TONE.QUIET}
          aria-expanded={!folded}
          aria-controls={id}
          onClick={() => setFolded((was) => !was)}
        >
          <ReplayUnmask>
            {folded ? CHAT_EDIT_WORDS.HISTORY_MORE : CHAT_EDIT_WORDS.HISTORY_LESS}
          </ReplayUnmask>
        </TextButton>
      )}
    </li>
  );
}

function Versions({ by, read }: Pick<EditHistory, "by" | "read">): React.JSX.Element {
  switch (read.state) {
    case EDIT_HISTORY_READ.READING:
    case EDIT_HISTORY_READ.FAILED:
      return (
        <p className={NOTE}>
          <ReplayUnmask>{CHAT_EDIT_WORDS.HISTORY_FAILED}</ReplayUnmask>
        </p>
      );
    case EDIT_HISTORY_READ.READ:
      return read.versions.length === 0 ? (
        <p className={NOTE}>
          <ReplayUnmask>{CHAT_EDIT_WORDS.HISTORY_NONE}</ReplayUnmask>
        </p>
      ) : (
        <ol className="ui-edit-history-versions m-0 flex list-none flex-col gap-block-gap p-0">
          {read.versions.map((version, at) => (
            <Version key={at} by={by} version={version} />
          ))}
        </ol>
      );
  }
}

export function EditedMark({ history }: { history?: EditHistory | undefined }): React.JSX.Element {
  const [open, setOpen] = useState(false);
  const popoverId = useId();
  const box = useRef<HTMLSpanElement>(null);

  if (history === undefined) {
    return <ReplayUnmask>{CHAT_EDIT_WORDS.EDITED}</ReplayUnmask>;
  }

  const shown = open && history.read.state !== EDIT_HISTORY_READ.READING;
  const close = () => setOpen(false);

  const dismiss = () => {
    close();
    box.current?.querySelector("button")?.focus();
  };

  const left = (target: EventTarget | null) => {
    if (!(target instanceof Node && box.current?.contains(target))) close();
  };

  return (
    <span className="ui-edited-mark relative inline-flex" ref={box}>
      <TextButton
        aria-haspopup="dialog"
        aria-expanded={shown}
        aria-controls={shown ? popoverId : undefined}
        aria-label={CHAT_EDIT_WORDS.HISTORY_SHOW}
        onClick={() => {
          if (!open) history.onOpen();
          setOpen(!open);
        }}
        onBlur={() => {
          if (!shown) close();
        }}
      >
        <ReplayUnmask>{CHAT_EDIT_WORDS.EDITED}</ReplayUnmask>
      </TextButton>
      <AnchoredPopover
        open={shown}
        align={POPOVER_ALIGN.START}
        width={POPOVER_WIDTH.REGULAR}
        onPressAway={close}
      >
        <PopoverPanel
          open={shown}
          id={popoverId}
          title={CHAT_EDIT_WORDS.HISTORY}
          replayUnmasked
          onDismiss={dismiss}
          onLeave={left}
        >
          <Versions by={history.by} read={history.read} />
        </PopoverPanel>
      </AnchoredPopover>
    </span>
  );
}
