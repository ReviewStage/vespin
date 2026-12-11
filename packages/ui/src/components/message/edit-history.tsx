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
import { type ReactNode, useId, useRef, useState } from "react";
import { GLYPH } from "../../icons/glyph-registry.js";
import { ReplayPrivate, ReplayUnmask } from "../../session-replay-marks.js";
import { Badge } from "../badge/badge.js";
import { BUTTON_SIZE, IconButton } from "../button/button.js";
import {
  CHOICE_BAR_LOOK,
  CHOICE_BAR_SIZE,
  ChoiceBar,
  type ChoiceItem,
} from "../choice-bar/choice-bar.js";
import { CopyButton } from "../copy-button/copy-button.js";
import { DIALOG_SIZE, Dialog, type DialogHandle } from "../dialog/dialog.js";
import { NAV_CURRENT, NAV_ITEM_VARIANT, NavItem } from "../nav-item/nav-item.js";
import { ClippedLine, ONE_LINE_ELEMENT, ONE_LINE_END } from "../one-line/clipped-line.js";
import { useRovingKeys } from "../roving-keys/roving-keys.js";
import { ScrollArea } from "../scroll-area/scroll-area.js";
import { TEXT_ELEMENT, TEXT_TONE, TEXT_VARIANT, Text } from "../text/text.js";
import { TextButton } from "../text-button/text-button.js";
import { TIME_LOOK, Time } from "../time/time.js";

export const EDIT_HISTORY_VIEW = {
  DIFF: "diff",
  CLEAN: "clean",
} as const;

export type EditHistoryView = (typeof EDIT_HISTORY_VIEW)[keyof typeof EDIT_HISTORY_VIEW];

export interface EditHistoryBody {
  readonly version: EditVersion;
  readonly previous: EditVersion | undefined;
  readonly view: EditHistoryView;
}

export interface EditHistory {
  readonly by: string;
  readonly author?: ReactNode;
  readonly renderAuthor?: ((by: string | undefined) => ReactNode) | undefined;
  readonly renderBody?: ((body: EditHistoryBody) => ReactNode) | undefined;
  readonly current: EditVersion;
  readonly read: EditHistoryRead;
  readonly onOpen: () => void;
  readonly onCopy?: ((text: string) => Promise<void>) | undefined;
}

const VIEW_ITEMS: readonly ChoiceItem<EditHistoryView>[] = [
  { value: EDIT_HISTORY_VIEW.DIFF, label: CHAT_EDIT_WORDS.HISTORY_DIFF },
  { value: EDIT_HISTORY_VIEW.CLEAN, label: CHAT_EDIT_WORDS.HISTORY_CLEAN },
];

const NOTE = "ui-edit-history-note m-0 text-body text-muted-foreground";

const GRID =
  "ui-edit-history grid min-h-0 min-w-0 flex-1 grid-cols-dialog-sections room-narrow:grid-cols-1 room-narrow:grid-rows-[minmax(0,2fr)_minmax(0,3fr)]";

const LIST =
  "ui-edit-history-list flex min-h-0 min-w-0 flex-col gap-tight-gap border-e border-border bg-sidebar px-column-inset pt-dialog-inset pb-column-inset room-narrow:border-e-0 room-narrow:border-b";

const LIST_ROOM = "-m-ring-reach flex min-h-0 flex-1 flex-col";

const LABEL = "flex min-w-0 items-center px-row-inset";

const PAGE = "ui-edit-history-page flex min-h-0 min-w-0 flex-col";

const PAGE_BAR =
  "ui-edit-history-bar flex min-w-0 items-center justify-between gap-control-gap border-b border-border ps-dialog-inset pe-column-inset py-column-inset";

const PAGE_META =
  "ui-edit-history-meta flex min-w-0 flex-1 flex-wrap items-center gap-x-item-gap gap-y-tight-gap";

const PAGE_CONTROLS = "ui-edit-history-controls flex flex-none items-center gap-tight-gap";

const PAGE_WORDS = "p-dialog-inset";

const ROW_HEAD = "flex min-w-0 items-center justify-between gap-tight-gap";

const ROW_DETAIL = "flex min-w-0 flex-col gap-ui-2";

const ROW_EDITOR = "inline-flex min-w-0 items-center text-caption text-muted-foreground";

const DIFF = "ui-edit-history-diff m-0 whitespace-pre-wrap wrap-anywhere text-body text-foreground";

const ADDED =
  "ui-edit-history-added rounded-control-compact bg-code-added px-ui-2 text-complete no-underline";

const REMOVED =
  "ui-edit-history-removed rounded-control-compact bg-code-removed px-ui-2 text-muted-foreground line-through decoration-quote-strike";

function defaultCopy(text: string): Promise<void> {
  return navigator.clipboard.writeText(text);
}

function chooseItem(item: HTMLElement): void {
  item.focus();
  item.click();
}

function hasMultipleEditors(versions: readonly EditVersion[], fallbackBy: string): boolean {
  let first: string | undefined;

  for (const version of versions) {
    const editor = version.by ?? fallbackBy;

    if (first === undefined) first = editor;
    else if (editor !== first) return true;
  }

  return false;
}

function authorNode(history: EditHistory, version: EditVersion): ReactNode {
  const name = version.by ?? history.by;

  if (history.renderAuthor !== undefined) return history.renderAuthor(name);

  if (history.author !== undefined && (version.by === undefined || version.by === history.by)) {
    return history.author;
  }

  return (
    <Text variant={TEXT_VARIANT.CAPTION} tone={TEXT_TONE.MUTED}>
      {name}
    </Text>
  );
}

function VersionPill({ current, original }: { current: boolean; original: boolean }): ReactNode {
  if (!current && !original) return null;

  return (
    <Badge>
      <ReplayUnmask>
        {current ? CHAT_EDIT_WORDS.HISTORY_CURRENT : CHAT_EDIT_WORDS.HISTORY_ORIGINAL}
      </ReplayUnmask>
    </Badge>
  );
}

function VersionRow({
  version,
  current,
  original,
  picked,
  editor,
  landing,
  onPick,
}: {
  version: EditVersion;
  current: boolean;
  original: boolean;
  picked: boolean;
  editor: ReactNode;
  landing: React.RefObject<HTMLButtonElement | null> | undefined;
  onPick: () => void;
}): React.JSX.Element {
  const preview = (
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
  );

  return (
    <li className="ui-edit-history-version flex min-w-0">
      <NavItem
        variant={NAV_ITEM_VARIANT.STEP}
        current={picked ? NAV_CURRENT.PAGE : undefined}
        roving
        ref={landing}
        detail={
          editor === null ? (
            preview
          ) : (
            <span className={ROW_DETAIL}>
              <span className={ROW_EDITOR}>{editor}</span>
              {preview}
            </span>
          )
        }
        onClick={onPick}
      >
        <span className={ROW_HEAD}>
          <Time at={version.writtenAt} look={TIME_LOOK.DAY} />
          <VersionPill current={current} original={original} />
        </span>
      </NavItem>
    </li>
  );
}

function Versions({
  history,
  versions,
  picked,
  titleId,
  landing,
  onPick,
}: {
  history: EditHistory;
  versions: readonly EditVersion[];
  picked: number;
  titleId: string;
  landing: React.RefObject<HTMLButtonElement | null>;
  onPick: (at: number) => void;
}): React.JSX.Element {
  const roving = useRovingKeys<HTMLDivElement>({ moveTo: chooseItem });
  const multiEditor = hasMultipleEditors(versions, history.by);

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
              current={at === 0}
              original={at === versions.length - 1}
              picked={at === picked}
              editor={multiEditor ? authorNode(history, version) : null}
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

function Note({ words }: { words: string }): React.JSX.Element {
  return (
    <p className={NOTE}>
      <ReplayUnmask>{words}</ReplayUnmask>
    </p>
  );
}

function Shown({
  history,
  version,
  previous,
  changes,
  view,
}: {
  history: EditHistory;
  version: EditVersion | undefined;
  previous: EditVersion | undefined;
  changes: readonly WordChange[] | undefined;
  view: EditHistoryView;
}): React.JSX.Element {
  if (history.read.state !== EDIT_HISTORY_READ.READ) {
    return <Note words={CHAT_EDIT_WORDS.HISTORY_FAILED} />;
  }

  if (version === undefined) return <Note words={CHAT_EDIT_WORDS.HISTORY_NONE} />;

  if (version.deleted !== undefined) {
    return <Note words={editVersionDeletedWords(version.deleted.by)} />;
  }

  if (history.renderBody !== undefined) {
    const compareTo = previous?.deleted === undefined ? previous : undefined;

    return (
      <ReplayPrivate>
        {history.renderBody({ version, previous: compareTo, view })}
      </ReplayPrivate>
    );
  }

  return (
    <ReplayPrivate>
      <ChangedWords
        text={version.text}
        changes={view === EDIT_HISTORY_VIEW.DIFF ? changes : undefined}
      />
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
  const [view, setView] = useState<EditHistoryView>(EDIT_HISTORY_VIEW.DIFF);
  const dialog = useRef<DialogHandle>(null);
  const landing = useRef<HTMLButtonElement>(null);
  const titleId = useId();
  const shown = versions[picked];
  const previous = versions[picked + 1];
  const isCurrent = shown !== undefined && picked === 0;
  const isOriginal = shown !== undefined && picked === versions.length - 1;
  const changes = editVersionChanges(versions, picked);
  const hasChanges = changes !== undefined;
  const canCopy = shown !== undefined && shown.deleted === undefined;

  const onDialogKeyDown = (event: React.KeyboardEvent<HTMLDivElement>) => {
    if (event.defaultPrevented || event.metaKey || event.ctrlKey || event.altKey) return;

    if (versions.length < 2) return;

    if (event.key === "ArrowDown") {
      event.preventDefault();
      setPicked((was) => Math.min(versions.length - 1, was + 1));
    } else if (event.key === "ArrowUp") {
      event.preventDefault();
      setPicked((was) => Math.max(0, was - 1));
    }
  };

  return (
    <Dialog
      ref={dialog}
      open
      size={DIALOG_SIZE.HISTORY}
      labelledBy={titleId}
      replayUnmasked
      invoker={invoker}
      initialFocus={versions.length === 0 ? undefined : landing}
      onKeyDown={onDialogKeyDown}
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
              history={history}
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
            <div className={PAGE_META}>
              {shown === undefined ? null : (
                <>
                  {authorNode(history, shown)}
                  <Text variant={TEXT_VARIANT.CAPTION} tone={TEXT_TONE.MUTED}>
                    <Time at={shown.writtenAt} look={TIME_LOOK.DAY} />
                  </Text>
                  <VersionPill current={isCurrent} original={isOriginal} />
                  {hasChanges && view === EDIT_HISTORY_VIEW.DIFF ? (
                    <Text variant={TEXT_VARIANT.CAPTION} tone={TEXT_TONE.MUTED}>
                      <ReplayUnmask>{CHAT_EDIT_WORDS.HISTORY_CHANGES}</ReplayUnmask>
                    </Text>
                  ) : null}
                </>
              )}
            </div>
            <div className={PAGE_CONTROLS}>
              {hasChanges ? (
                <ChoiceBar
                  look={CHOICE_BAR_LOOK.SEGMENTED}
                  size={CHOICE_BAR_SIZE.COMPACT}
                  label={CHAT_EDIT_WORDS.HISTORY_VIEW}
                  value={view}
                  items={VIEW_ITEMS}
                  onChange={setView}
                />
              ) : null}
              {canCopy ? (
                <CopyButton
                  text={shown.text}
                  what={CHAT_EDIT_WORDS.HISTORY_COPY}
                  copy={history.onCopy ?? defaultCopy}
                  size={BUTTON_SIZE.COMPACT}
                />
              ) : null}
              <IconButton
                icon={<GLYPH.CLOSE />}
                label={CHAT_EDIT_WORDS.HISTORY_CLOSE}
                size={BUTTON_SIZE.COMPACT}
                onClick={() => dialog.current?.dismiss()}
              />
            </div>
          </div>
          <ScrollArea>
            <div className={PAGE_WORDS}>
              <Shown
                history={history}
                version={shown}
                previous={previous}
                changes={changes}
                view={view}
              />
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
