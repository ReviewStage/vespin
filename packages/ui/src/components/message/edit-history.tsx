import type { WordChange } from "@repo/features/description-diff";
import {
  CHAT_EDIT_WORDS,
  EDIT_HISTORY_READ,
  type EditHistoryRead,
  type EditVersion,
  editHistoryVersions,
  editVersionChanges,
  editVersionDeletedWords,
} from "@repo/features/manager-chat-view";
import { callHeading } from "@repo/features/time-format";
import { useId, useRef, useState } from "react";
import { GLYPH } from "../../icons/glyph-registry.js";
import { ReplayPrivate, ReplayUnmask } from "../../session-replay-marks.js";
import { IconButton } from "../button/button.js";
import { DIALOG_SIZE, Dialog, type DialogHandle } from "../dialog/dialog.js";
import { NAV_CURRENT, NAV_ITEM_VARIANT, NavItem } from "../nav-item/nav-item.js";
import { ClippedLine, ONE_LINE_ELEMENT, ONE_LINE_END } from "../one-line/clipped-line.js";
import { useRovingKeys } from "../roving-keys/roving-keys.js";
import { ScrollArea } from "../scroll-area/scroll-area.js";
import { TEXT_ELEMENT, TEXT_TONE, TEXT_VARIANT, Text } from "../text/text.js";
import { TextButton } from "../text-button/text-button.js";
import { TIME_LOOK, Time } from "../time/time.js";

export interface EditHistory {
  readonly by: string;
  readonly current: EditVersion;
  readonly read: EditHistoryRead;
  readonly onOpen: () => void;
}

const NOTE = "ui-edit-history-note m-0 text-muted-foreground";

const GRID =
  "ui-edit-history grid min-h-0 min-w-0 flex-1 grid-cols-dialog-sections room-narrow:grid-cols-1 room-narrow:grid-rows-2";

const LIST =
  "ui-edit-history-list flex min-h-0 min-w-0 flex-col gap-tight-gap border-e border-border bg-sidebar px-column-inset pt-dialog-inset pb-column-inset room-narrow:border-e-0 room-narrow:border-b";

const LIST_ROOM = "-m-ring-reach flex min-h-0 flex-1 flex-col";

const LABEL = "flex min-w-0 items-center px-row-inset";

const PAGE = "ui-edit-history-page flex min-h-0 min-w-0 flex-col";

const PAGE_BAR =
  "flex min-w-0 items-center justify-between gap-icon-gap ps-dialog-inset pe-column-inset pt-column-inset";

const PAGE_WORDS = "p-dialog-inset pt-tight-gap";

const DIFF = "ui-edit-history-diff m-0 whitespace-pre-wrap wrap-anywhere text-body text-foreground";

const ADDED = "ui-edit-history-added bg-code-added text-complete no-underline";

const REMOVED =
  "ui-edit-history-removed bg-code-removed text-muted-foreground line-through decoration-quote-strike";

function chooseItem(item: HTMLElement): void {
  item.focus();
  item.click();
}

function VersionRow({
  version,
  original,
  picked,
  landing,
  onPick,
}: {
  version: EditVersion;
  original: boolean;
  picked: boolean;
  landing: React.RefObject<HTMLButtonElement | null> | undefined;
  onPick: () => void;
}): React.JSX.Element {
  return (
    <li className="ui-edit-history-version flex min-w-0">
      <NavItem
        variant={NAV_ITEM_VARIANT.STEP}
        current={picked ? NAV_CURRENT.PAGE : undefined}
        roving
        ref={landing}
        mark={original ? <ReplayUnmask>{CHAT_EDIT_WORDS.HISTORY_ORIGINAL}</ReplayUnmask> : null}
        detail={
          <ClippedLine
            className="ui-edit-history-preview text-muted-foreground"
            as={ONE_LINE_ELEMENT.SPAN}
            end={ONE_LINE_END.FADE}
          >
            {version.deleted === undefined ? (
              <ReplayPrivate>{version.text}</ReplayPrivate>
            ) : (
              CHAT_EDIT_WORDS.HISTORY_DELETED
            )}
          </ClippedLine>
        }
        onClick={onPick}
      >
        <Time at={version.writtenAt} look={TIME_LOOK.DAY} />
      </NavItem>
    </li>
  );
}

function Versions({
  versions,
  picked,
  titleId,
  landing,
  onPick,
}: {
  versions: readonly EditVersion[];
  picked: number;
  titleId: string;
  landing: React.RefObject<HTMLButtonElement | null>;
  onPick: (at: number) => void;
}): React.JSX.Element {
  const roving = useRovingKeys<HTMLDivElement>({ moveTo: chooseItem });

  return (
    <ScrollArea>
      <div {...roving} className="p-ring-reach">
        <ol
          className="ui-edit-history-versions m-0 flex list-none flex-col gap-tight-gap p-0"
          aria-labelledby={titleId}
        >
          {versions.map((version, at) => (
            <VersionRow
              key={at}
              version={version}
              original={at === versions.length - 1}
              picked={at === picked}
              landing={at === picked ? landing : undefined}
              onPick={() => onPick(at)}
            />
          ))}
        </ol>
      </div>
    </ScrollArea>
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

function versionHeading(by: string, version: EditVersion, original: boolean): string {
  const when = `${version.by ?? by}, ${callHeading(version.writtenAt, Date.now())}`;

  return original ? `${CHAT_EDIT_WORDS.HISTORY_ORIGINAL} · ${when}` : when;
}

function Note({ words }: { words: string }): React.JSX.Element {
  return (
    <p className={NOTE}>
      <ReplayUnmask>{words}</ReplayUnmask>
    </p>
  );
}

function Shown({
  read,
  versions,
  picked,
}: {
  read: EditHistoryRead;
  versions: readonly EditVersion[];
  picked: number;
}): React.JSX.Element {
  const version = versions[picked];

  if (read.state !== EDIT_HISTORY_READ.READ) return <Note words={CHAT_EDIT_WORDS.HISTORY_FAILED} />;

  if (version === undefined) return <Note words={CHAT_EDIT_WORDS.HISTORY_NONE} />;

  if (version.deleted !== undefined)
    return <Note words={editVersionDeletedWords(version.deleted.by)} />;

  return (
    <ReplayPrivate>
      <ChangedWords text={version.text} changes={editVersionChanges(versions, picked)} />
    </ReplayPrivate>
  );
}

function HistoryDialog({
  history,
  versions,
  invoker,
  onDismiss,
}: {
  history: EditHistory;
  versions: readonly EditVersion[];
  invoker: HTMLElement | undefined;
  onDismiss: () => void;
}): React.JSX.Element {
  const [picked, setPicked] = useState(0);
  const dialog = useRef<DialogHandle>(null);
  const landing = useRef<HTMLButtonElement>(null);
  const titleId = useId();
  const shown = versions[picked];

  return (
    <Dialog
      ref={dialog}
      open
      size={DIALOG_SIZE.SECTIONS}
      labelledBy={titleId}
      replayUnmasked
      invoker={invoker}
      initialFocus={versions.length === 0 ? undefined : landing}
      onDismiss={onDismiss}
    >
      <div className={GRID}>
        <div className={LIST}>
          <div className={LABEL}>
            <Text variant={TEXT_VARIANT.GROUP} as={TEXT_ELEMENT.H2} id={titleId}>
              <ReplayUnmask>{CHAT_EDIT_WORDS.HISTORY}</ReplayUnmask>
            </Text>
          </div>
          <div className={LIST_ROOM}>
            <Versions
              versions={versions}
              picked={picked}
              titleId={titleId}
              landing={landing}
              onPick={setPicked}
            />
          </div>
        </div>
        <section className={PAGE} aria-labelledby={titleId}>
          <div className={PAGE_BAR}>
            <Text variant={TEXT_VARIANT.CAPTION} tone={TEXT_TONE.MUTED}>
              {shown === undefined
                ? ""
                : versionHeading(history.by, shown, picked === versions.length - 1)}
            </Text>
            <IconButton
              icon={<GLYPH.CLOSE />}
              label={CHAT_EDIT_WORDS.HISTORY_CLOSE}
              onClick={() => dialog.current?.dismiss()}
            />
          </div>
          <ScrollArea>
            <div className={PAGE_WORDS}>
              <Shown read={history.read} versions={versions} picked={picked} />
            </div>
          </ScrollArea>
        </section>
      </div>
    </Dialog>
  );
}

export function EditedMark({ history }: { history?: EditHistory | undefined }): React.JSX.Element {
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLSpanElement>(null);

  if (history === undefined) {
    return <ReplayUnmask>{CHAT_EDIT_WORDS.EDITED}</ReplayUnmask>;
  }

  const { current, read } = history;

  const versions =
    read.state === EDIT_HISTORY_READ.READ ? editHistoryVersions(current, read.versions) : [];

  const shown = open && read.state !== EDIT_HISTORY_READ.READING;

  return (
    <span className="ui-edited-mark relative inline-flex" ref={box}>
      <TextButton
        aria-haspopup="dialog"
        aria-expanded={shown}
        aria-label={CHAT_EDIT_WORDS.HISTORY_SHOW}
        onClick={() => {
          history.onOpen();
          setOpen(true);
        }}
      >
        <ReplayUnmask>{CHAT_EDIT_WORDS.EDITED}</ReplayUnmask>
      </TextButton>
      {shown ? (
        <HistoryDialog
          history={history}
          versions={versions}
          invoker={box.current?.querySelector("button") ?? undefined}
          onDismiss={() => setOpen(false)}
        />
      ) : null}
    </span>
  );
}
