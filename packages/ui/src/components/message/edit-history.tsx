import type { WordChange } from "@repo/features/description-diff";
import {
  CHAT_EDIT_WORDS,
  EDIT_HISTORY_READ,
  type EditHistoryRead,
  type EditVersion,
  editHistoryVersions,
  editVersionChanges,
} from "@repo/features/manager-chat-view";
import { callHeading } from "@repo/features/time-format";
import { useId, useRef, useState } from "react";
import { ReplayUnmask } from "../../session-replay-marks.js";
import {
  AnchoredPopover,
  POPOVER_ALIGN,
  POPOVER_WIDTH,
} from "../anchored-popover/anchored-popover.js";
import { DIALOG_SIZE, Dialog } from "../dialog/dialog.js";
import { LINE_BUTTON_LOOK, LineButton } from "../line-button/line-button.js";
import { PopoverPanel } from "../popover-panel/popover-panel.js";
import { TextButton } from "../text-button/text-button.js";
import { TIME_LOOK, Time } from "../time/time.js";

export interface EditHistory {
  readonly by: string;
  readonly current: EditVersion;
  readonly read: EditHistoryRead;
  readonly onOpen: () => void;
}

const NOTE = "ui-edit-history-note m-0 text-muted-foreground";

const DIFF = "ui-edit-history-diff m-0 whitespace-pre-wrap wrap-anywhere text-body text-foreground";

const ADDED = "ui-edit-history-added bg-code-added text-complete no-underline";

const REMOVED =
  "ui-edit-history-removed bg-code-removed text-muted-foreground line-through decoration-quote-strike";

function VersionRow({
  by,
  version,
  original,
  onPick,
}: {
  by: string;
  version: EditVersion;
  original: boolean;
  onPick: () => void;
}): React.JSX.Element {
  return (
    <li className="ui-edit-history-version flex min-w-0">
      <LineButton look={LINE_BUTTON_LOOK.ROW} brightens onClick={onPick}>
        <span className="flex min-w-0 flex-1 flex-col">
          <span className="flex min-w-0 items-baseline gap-ui-6">
            <span className="font-ui-semibold text-foreground">{by}</span>
            <Time at={version.writtenAt} look={TIME_LOOK.DAY} />
            {original ? <ReplayUnmask>{CHAT_EDIT_WORDS.HISTORY_ORIGINAL}</ReplayUnmask> : null}
          </span>
          <span className="ui-edit-history-preview overflow-hidden whitespace-nowrap text-foreground [mask-image:linear-gradient(to_left,transparent,#000_var(--ui-label-fade))]">
            {version.text}
          </span>
        </span>
      </LineButton>
    </li>
  );
}

function Versions({
  by,
  read,
  versions,
  onPick,
}: {
  by: string;
  read: EditHistoryRead;
  versions: readonly EditVersion[];
  onPick: (at: number) => void;
}): React.JSX.Element {
  if (read.state !== EDIT_HISTORY_READ.READ) {
    return (
      <p className={NOTE}>
        <ReplayUnmask>{CHAT_EDIT_WORDS.HISTORY_FAILED}</ReplayUnmask>
      </p>
    );
  }

  if (versions.length === 0) {
    return (
      <p className={NOTE}>
        <ReplayUnmask>{CHAT_EDIT_WORDS.HISTORY_NONE}</ReplayUnmask>
      </p>
    );
  }

  return (
    <ol className="ui-edit-history-versions m-0 -mx-1 flex list-none flex-col p-0">
      {versions.map((version, at) => (
        <VersionRow
          key={at}
          by={by}
          version={version}
          original={at === versions.length - 1}
          onPick={() => onPick(at)}
        />
      ))}
    </ol>
  );
}

function ChangedWords({
  text,
  changes,
}: {
  text: string;
  changes: readonly WordChange[] | undefined;
}): React.JSX.Element {
  if (changes === undefined) return <p className={DIFF}>{text}</p>;

  return (
    <p className={DIFF}>
      {changes.map((change, at) =>
        change.added ? (
          <ins key={at} className={ADDED}>
            {change.words}
          </ins>
        ) : change.removed ? (
          <del key={at} className={REMOVED}>
            {change.words}
          </del>
        ) : (
          <span key={at}>{change.words}</span>
        ),
      )}
    </p>
  );
}

function versionSubtitle(by: string, version: EditVersion, original: boolean): string {
  const when = `${by}, ${callHeading(version.writtenAt, Date.now())}`;

  return original ? `${CHAT_EDIT_WORDS.HISTORY_ORIGINAL} · ${when}` : when;
}

export function EditedMark({ history }: { history?: EditHistory | undefined }): React.JSX.Element {
  const [open, setOpen] = useState(false);
  const [picked, setPicked] = useState<number | undefined>(undefined);
  const popoverId = useId();
  const box = useRef<HTMLSpanElement>(null);

  if (history === undefined) {
    return <ReplayUnmask>{CHAT_EDIT_WORDS.EDITED}</ReplayUnmask>;
  }

  const { by, current, read } = history;

  const versions =
    read.state === EDIT_HISTORY_READ.READ ? editHistoryVersions(current, read.versions) : [];

  const shown = open && read.state !== EDIT_HISTORY_READ.READING;
  const viewed = picked === undefined ? undefined : versions[picked];
  const mark = () => box.current?.querySelector("button") ?? undefined;
  const close = () => setOpen(false);

  const dismiss = () => {
    close();
    mark()?.focus();
  };

  const left = (target: EventTarget | null) => {
    if (!(target instanceof Node && box.current?.contains(target))) close();
  };

  const pick = (at: number) => {
    close();
    setPicked(at);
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
          <Versions by={by} read={read} versions={versions} onPick={pick} />
        </PopoverPanel>
      </AnchoredPopover>
      {viewed === undefined || picked === undefined ? null : (
        <Dialog
          open
          size={DIALOG_SIZE.WIDE}
          title={CHAT_EDIT_WORDS.HISTORY}
          subtitle={versionSubtitle(by, viewed, picked === versions.length - 1)}
          closeLabel={CHAT_EDIT_WORDS.HISTORY_CLOSE}
          invoker={mark()}
          onDismiss={() => setPicked(undefined)}
        >
          <ChangedWords text={viewed.text} changes={editVersionChanges(versions, picked)} />
        </Dialog>
      )}
    </span>
  );
}
