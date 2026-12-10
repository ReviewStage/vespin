import { CHAT_EDIT_WORDS } from "@repo/features/manager-chat-view";
import { type ReactNode, useId, useRef, useState } from "react";
import { ReplayUnmask } from "../../session-replay-marks.js";
import {
  AnchoredPopover,
  POPOVER_ALIGN,
  POPOVER_WIDTH,
} from "../anchored-popover/anchored-popover.js";
import { PopoverPanel } from "../popover-panel/popover-panel.js";
import { TextButton } from "../text-button/text-button.js";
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
            <li key={at} className="ui-edit-history-version flex min-w-0 flex-col gap-ui-2">
              <span className="flex min-w-0 items-baseline gap-ui-6 text-muted-foreground">
                <span className="font-ui-semibold text-foreground">{by}</span>
                <Time at={version.writtenAt} look={TIME_LOOK.DAY} />
              </span>
              <p className="ui-edit-history-words m-0 whitespace-pre-wrap wrap-anywhere text-body text-foreground">
                {version.text}
              </p>
            </li>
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
