import type { DescriptionCommentThread } from "@repo/features/description-comment-wire";
import { type DescriptionSection, descriptionSections } from "@repo/features/description-sections";
import { LINK_DESTINATION, linkOf, taskLinkStep } from "@repo/features/link-grammar";
import type { DescriptionMention, MentionPlace } from "@repo/features/mention-link";
import { sectionAnchors } from "@repo/features/section-anchor";
import { FAILURE_CONDITION, FAILURE_SURFACE } from "@repo/features/shown-failure";
import { TASK_ITEM_ANYWHERE, TASK_ITEM_OPENING } from "@repo/features/task-item-box";
import {
  DESCRIPTION_ACTOR,
  type DescriptionLastEdit,
  type DescriptionSectionEdit,
  type Task,
  type TaskSummary,
} from "@repo/features/task-wire";
import { agoText, dateOfText, momentText, sinceText } from "@repo/features/time-format";
import { andListParts, countWords, TERM } from "@repo/features/words";
import { APP_COMMAND } from "@repo/settings/shortcuts";
import {
  Button,
  DocumentRule,
  EDITABLE_BLOCK_CLASS,
  ErrorState,
  IconButton,
  KEPT_SCROLL,
  QuietWords,
  SavedTick,
  STATUS_TONE,
  TEXT_BUTTON_LINES,
  TEXT_TONE,
  TEXT_VARIANT,
  Text,
  TextButton,
  Tooltip,
  useKeptShown,
  useMinute,
  usePlaceKept,
  whileKeptShown,
} from "@repo/ui";
import { commentSpansIn, useDescriptionCommentsControl } from "@repo/ui/description-comments";
import { GLYPH } from "@repo/ui/icons";
import { type MarkdownTaskBox, TaskBox, type TaskBoxItem } from "@repo/ui/markdown";
import { ReplayMask, ReplayUnmask } from "@repo/ui/session-replay-marks";
import { useMutation } from "@tanstack/react-query";
import { diffArrays } from "diff";
import {
  Fragment,
  memo,
  type RefObject,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { KEPT, type Kept, notKept } from "../act.js";
import { useAppCommand } from "../app-commands.js";
import { LINK_COPY, useCopyToast } from "../copy-feedback.js";
import {
  DESCRIPTION_PLACEHOLDER,
  type DescriptionEditorHandle,
  HISTORY_STEP,
} from "../description-editor/contract.js";
import { DESCRIPTION_COMMENT_LAYER } from "../desktop/pages-on-demand.js";
import { unreadShown } from "../failure-report.js";
import { useEditedLinksHost } from "../link-menu.js";
import {
  type LinkDrawer,
  MARKDOWN_MARK,
  type MarkdownEdit,
  MarkdownMessage,
} from "../markdown-message.js";
import { useCreator } from "../member-directory.js";
import { useMutationCalls } from "../mutation-calls.js";
import { useSteadyDoor } from "../steady-door.js";
import { useTaskListCollections } from "../task-list-collections.js";
import { useToast } from "../toast.js";
import { useDescriptionsDatedFrom } from "../workspace-experiments.js";
import { CommentsToggle, useCommentFocus, useEditorComment } from "./comment-focus.js";
import {
  DescriptionDocumentEditor,
  DocumentBlock,
  EditableTitle,
  EmptyDocumentBlock,
  TextFileDrop,
  textBoxOf,
  useTextRoom,
  useWordsKeptOnClose,
} from "./description-document-editor.js";
import {
  type DescriptionEditMutation,
  type DescriptionEditSend,
  descriptionAtRestMutation,
  descriptionEditMutation,
} from "./description-edit-mutation.js";
import {
  DescriptionOutline,
  type DescriptionOutlineDoor,
  revealMargin,
  useDescriptionOutline,
  useDescriptionOutlined,
} from "./description-outline.js";
import { DescriptionPictures, useDescriptionPictureDrawer } from "./description-pictures.js";
import {
  UNIT_ATTRIBUTED_CLASS,
  UNIT_BYLINE_CLASS,
  UNIT_MORE_CLASS,
} from "./description-unit-look.js";
import { DocumentByline, DocumentScroll } from "./document-frame.js";
import {
  type EditAgents,
  EditedBy,
  type EditPlace,
  editorEditsOf,
  type TaskReader,
  useEditReader,
} from "./edit-ref.js";
import { type MentionDoors, mentionLinkDrawer, type OpenFileLines } from "./mention-chip.js";
import { TaskPath, TaskStandingChips, type TaskStandingDoor } from "./task-standing.js";
import { TaskTitle } from "./task-title.js";
import {
  type DescriptionEditing,
  EDITOR_PLACE,
  type EditorHost,
  useDescriptionEditing,
} from "./use-description-editing.js";
import { useOpenLink } from "./use-open-link.js";
import { NO_LOOKS, type TaskLooks } from "./use-task-looks.js";
import { useTaskMaker } from "./use-task-origin.js";
import {
  useWordsDatePicker,
  WordsDatePickerRoom,
  type WordsDates,
  WordsDatesContext,
  wordsDatesDoor,
} from "./words-dates.js";

export interface SectionLinks {
  readonly workspace: string;
  readonly onOpen: (mention: DescriptionMention) => void;
  readonly onOpenFile?: ((path: string, lines: OpenFileLines | undefined) => void) | undefined;
  readonly reveal: SectionReveal | undefined;
  readonly onRevealed?: ((ask: number) => void) | undefined;
  readonly agentOf?: MentionDoors["agentOf"];
  readonly pullRequestOf?: MentionDoors["pullRequestOf"];
}

export interface SectionReveal {
  readonly anchor: string | undefined;
  readonly ask: number;
}

interface LinkedTask {
  readonly taskId: string;
  readonly step: string;
  readonly place: MentionPlace;
}

interface UnitView {
  readonly id: number;
  readonly heading: string;
  readonly words: string;
}

interface DrawnUnits {
  readonly taskId: string;
  readonly body: string;
  readonly sections: readonly DescriptionSection[];
  readonly views: readonly UnitView[];
  readonly nextId: number;
}

export function lastEditOf(task: Task): DescriptionLastEdit | undefined {
  if (task.lastEdit !== undefined) return task.lastEdit;
  const journaled = task.agentEdits?.at(-1);

  if (journaled === undefined) return undefined;

  return {
    actor: DESCRIPTION_ACTOR.AGENT,
    label: journaled.label,
    agentId: journaled.agentId,
    at: journaled.at,
    duringCall: false,
  };
}

const NO_READER: TaskReader = { readerId: undefined };

type ShowHistory = (save: number | undefined) => void;

function EditTime({
  at,
  label,
  onShow,
  onPreload,
  short = false,
  whole = false,
  dated = false,
}: {
  at: number;
  label: (ago: string) => string;
  onShow: (() => void) | undefined;
  onPreload: (() => void) | undefined;
  short?: boolean;
  whole?: boolean;
  dated?: boolean;
}): React.JSX.Element {
  const now = useMinute();

  const words = dated
    ? dateOfText(at, now)
    : short
      ? sinceText(at, now, { year: false })
      : agoText(at, now);

  const time =
    onShow === undefined ? (
      <span>{words}</span>
    ) : (
      <TextButton
        lines={whole ? TEXT_BUTTON_LINES.WHOLE : TEXT_BUTTON_LINES.ONE}
        aria-label={label(agoText(at, now))}
        onPointerEnter={onPreload}
        onFocus={onPreload}
        onClick={(event) => {
          event.stopPropagation();
          onShow();
        }}
      >
        {words}
      </TextButton>
    );

  return short ? <Tooltip label={momentText(at)}>{time}</Tooltip> : time;
}

function EmptyDescriptionWords(): React.JSX.Element {
  return (
    <Text variant={TEXT_VARIANT.INHERIT} tone={TEXT_TONE.MUTED}>
      <ReplayUnmask>{DESCRIPTION_PLACEHOLDER}</ReplayUnmask>
    </Text>
  );
}

const WAITING_TO_SAVE = "Waiting to save";

const editedLabel = (ago: string): string => `Edited ${ago}. Show version history`;

function Ago({ at }: { at: number }): React.JSX.Element {
  return <span>{agoText(at, useMinute())}</span>;
}

function DescriptionByline({
  task,
  edit,
  datedFrom,
  place,
  saves,
  waiting,
  onShowHistory,
  onPreloadHistory,
  comments,
}: {
  task: Task;
  datedFrom: number;
  edit: DescriptionLastEdit | undefined;
  place: EditPlace;
  saves: number | undefined;
  waiting: boolean;
  onShowHistory: ShowHistory | undefined;
  onPreloadHistory: (() => void) | undefined;
  comments: boolean;
}): React.JSX.Element {
  const creator = useCreator(task, place.reader.readerId);
  const maker = useTaskMaker(task);
  const now = useMinute();
  const saved = edit?.at ?? task.updatedAt;

  return (
    <DocumentByline
      creator={creator}
      maker={maker}
      slack={task.fromMessage?.slackAuthor !== undefined}
      createdAt={task.createdAt}
      now={now}
      edited={
        saved < datedFrom ? (
          <>
            {"Not updated since "}
            <EditTime
              at={saved}
              label={editedLabel}
              onShow={
                edit === undefined || onShowHistory === undefined
                  ? undefined
                  : () => onShowHistory(undefined)
              }
              onPreload={onPreloadHistory}
              whole
              dated
            />
          </>
        ) : edit === undefined ? undefined : (
          <>
            {"Edited "}
            <EditTime
              at={edit.at}
              label={editedLabel}
              onShow={onShowHistory === undefined ? undefined : () => onShowHistory(undefined)}
              onPreload={onPreloadHistory}
              whole
            />
          </>
        )
      }
      saved={
        waiting ? (
          <QuietWords>{WAITING_TO_SAVE}</QuietWords>
        ) : saves === undefined ? undefined : (
          <SavedTick saves={saves} />
        )
      }
      end={comments ? <CommentsToggle readerId={place.reader.readerId} /> : undefined}
    />
  );
}

function changedLine(count: number, named: boolean): string {
  const sections = countWords(count, TERM.SECTION);

  return `Changed since you last looked · ${sections}${named ? " by " : ""}`;
}

function ChangedLine({
  taskId,
  looks,
  marks,
}: {
  taskId: string;
  looks: TaskLooks;
  marks: SectionMarks;
}): React.JSX.Element | null {
  if (looks.changed.size === 0) return null;
  const edits = [...looks.changed].flatMap((heading) => marks.edits.get(heading) ?? []);
  const editors = editorEditsOf(edits, marks.place);

  return (
    <p className="description-changed-note -mt-ui-6 mb-ui-12 mx-0 flex min-h-description-changed-note flex-wrap items-center gap-x-item-gap gap-y-tight-gap text-caption text-muted-foreground">
      <ReplayUnmask>
        <span className="actor-line flex-wrap gap-y-tight-gap">
          {changedLine(looks.changed.size, editors.length > 0)}
          {editors.length === 0 ? null : (
            <ReplayMask>
              {andListParts(editors.length).map((part, index) => {
                if ("words" in part) return <Fragment key={index}>{part.words}</Fragment>;
                const edit = editors[part.item];

                return edit === undefined ? null : (
                  <EditedBy key={index} edit={edit} place={marks.place} sentence />
                );
              })}
            </ReplayMask>
          )}
        </span>
        <span aria-hidden="true">·</span>
        <Button onClick={() => looks.dismiss(taskId)}>Dismiss</Button>
      </ReplayUnmask>
    </p>
  );
}

interface SectionMarks {
  readonly edits: ReadonlyMap<string, DescriptionLastEdit>;
  readonly changed: ReadonlySet<string>;
  readonly place: EditPlace;
  readonly onShowHistory: ShowHistory | undefined;
  readonly onPreloadHistory: (() => void) | undefined;
}

function bylineOf(marks: SectionMarks, heading: string): React.JSX.Element | null {
  if (heading === "") return null;
  const edit = marks.edits.get(heading);

  if (edit === undefined) return null;
  const { onShowHistory, onPreloadHistory, place } = marks;

  return (
    <span className={UNIT_BYLINE_CLASS}>
      {edit.actor === DESCRIPTION_ACTOR.EARLIER ? (
        <ReplayUnmask>Edited</ReplayUnmask>
      ) : (
        <EditedBy edit={edit} place={place} faceOnly />
      )}{" "}
      <EditTime
        at={edit.at}
        label={(ago) => `${heading}: edited ${ago}. Show version history`}
        onShow={onShowHistory === undefined ? undefined : () => onShowHistory(edit.at)}
        onPreload={onPreloadHistory}
        short
      />
    </span>
  );
}

function pictureNoteOf(marks: SectionMarks, heading: string): React.JSX.Element | null {
  const edit = marks.edits.get(heading);

  if (edit === undefined) return null;
  const { place } = marks;

  return (
    <span className="actor-line">
      {edit.actor === DESCRIPTION_ACTOR.EARLIER ? "Edited" : "Edited by "}
      <EditedBy edit={edit} place={place} sentence />
      {" · "}
      <Ago at={edit.at} />
    </span>
  );
}

const UNIT_CLASS = "description-unit";

const CHANGED_CLASS =
  "description-changed relative isolate after:pointer-events-none after:absolute after:-inset-x-ui-6 after:-inset-y-ui-2 after:-z-1 after:rounded-ui-6 after:bg-[linear-gradient(theme(--color-description-changed),theme(--color-description-changed))]";

const BODY_CLASS = "description-body";

const HEAD_KEY = "head";

const DESCRIPTION_FAILED_LINE = "Couldn't load the description.";

type UnitsAfterResult = { readonly views: readonly UnitView[]; readonly nextId: number };

function unitsAfter(
  previous: readonly UnitView[],
  sections: readonly DescriptionSection[],
  firstId: number,
): UnitsAfterResult {
  const changes = diffArrays(
    previous.map((view) => view.heading),
    sections.map((section) => section.heading),
  );

  const views: UnitView[] = [];
  let nextId = firstId;

  const place = (kept: number | undefined): void => {
    const section = sections[views.length];

    if (section === undefined) return;
    const id = kept ?? nextId;

    if (kept === undefined) nextId += 1;
    views.push({ id, heading: section.heading, words: section.text });
  };

  let before = 0;

  for (let index = 0; index < changes.length; index += 1) {
    const change = changes[index];

    if (change === undefined) continue;
    const count = change.value.length;

    if (change.added) {
      for (let at = 0; at < count; at += 1) place(undefined);
      continue;
    }

    if (!change.removed) {
      for (let at = 0; at < count; at += 1) place(previous[before + at]?.id);
      before += count;
      continue;
    }

    const beside = changes[index + 1];

    if (beside?.added === true) {
      for (let at = 0; at < beside.value.length; at += 1) {
        place(at < count ? previous[before + at]?.id : undefined);
      }

      index += 1;
    }

    before += count;
  }

  return { views, nextId };
}

function drawnUnits(task: Task, held: DrawnUnits | undefined): DrawnUnits {
  const { body } = task.description;
  const sections = descriptionSections(body);
  const same = held?.taskId === task.id ? held : undefined;
  const { views, nextId } = unitsAfter(same?.views ?? [], sections, same?.nextId ?? 0);

  return { taskId: task.id, body, sections, views, nextId };
}

function useDrawnUnits(task: Task): DrawnUnits {
  const [held, setHeld] = useState(() => drawnUnits(task, undefined));

  if (held.taskId === task.id && held.body === task.description.body) return held;

  const current = drawnUnits(task, held);
  setHeld(current);

  return current;
}

function unitClass(changed: boolean): string {
  return changed ? `${UNIT_CLASS} ${CHANGED_CLASS}` : UNIT_CLASS;
}

function useMentionChips(
  linked: LinkedTask | undefined,
  anchors: readonly string[],
  links: SectionLinks | undefined,
): { readonly link: LinkDrawer | undefined; readonly doors: MentionDoors | undefined } {
  const latest = useRef(links);
  latest.current = links;
  const opensFiles = links?.onOpenFile !== undefined;
  const agentOf = links?.agentOf;
  const pullRequestOf = links?.pullRequestOf;
  const taskId = linked?.taskId;
  const workspace = linked?.place.workspace ?? "";
  const repository = linked?.place.repository ?? null;
  const anchorKey = anchors.join("\n");

  return useMemo(() => {
    if (taskId === undefined) return { link: undefined, doors: undefined };

    const doors: MentionDoors = {
      holder: { taskId },
      place: { workspace, repository },
      anchors: new Set(anchorKey.split("\n").filter((anchor) => anchor !== "")),
      onOpenTask: (mention) => latest.current?.onOpen(mention),
      onOpenFile: opensFiles
        ? (path, lines) => latest.current?.onOpenFile?.(path, lines)
        : undefined,
      agentOf,
      pullRequestOf,
    };

    return { link: mentionLinkDrawer(doors), doors };
  }, [opensFiles, agentOf, pullRequestOf, taskId, workspace, repository, anchorKey]);
}

const NO_EDIT: DescriptionEditSend = () =>
  Promise.reject(new Error("This description cannot be edited here."));

const NO_DRAFT = (_name: string | undefined): void => undefined;

function taskItemAt(text: string, at: number): { box: number; line: string } | undefined {
  const item = TASK_ITEM_OPENING.exec(text.slice(at));

  if (item === null) return undefined;
  const box = at + item[0].length - 2;
  const end = text.indexOf("\n", at);

  return {
    box,
    line: `${text.slice(at, box)} ${text.slice(box + 1, end === -1 ? undefined : end)}`,
  };
}

function taskSet(text: string, at: number, line: string, ticked: boolean): string | undefined {
  const item = taskItemAt(text, at);

  if (item === undefined || item.line !== line) return undefined;

  return `${text.slice(0, item.box)}${ticked ? "x" : " "}${text.slice(item.box + 1)}`;
}

interface DescriptionWrites {
  saved: { readonly taskId: string; readonly over: string; readonly text: string } | undefined;
}

interface DrawnDescription {
  readonly id: string;
  readonly body: string;
}

function descriptionTextNow(writes: DescriptionWrites, drawn: DrawnDescription): string {
  const saved = writes.saved;

  return saved !== undefined && saved.taskId === drawn.id && saved.over === drawn.body
    ? saved.text
    : drawn.body;
}

function savedOver(
  writes: DescriptionWrites,
  save: DescriptionEditSend,
  drawn: DrawnDescription,
  edit: { readonly base: string; readonly value: string },
  kept: string | undefined,
): Promise<Kept> {
  return save({ description: edit }).then((answer) => {
    if (!("saved" in answer)) return notKept(answer);
    writes.saved =
      kept === undefined ? undefined : { taskId: drawn.id, over: drawn.body, text: kept };

    return KEPT;
  }, notKept);
}

type DescriptionTick = ReturnType<typeof descriptionAtRestMutation<boolean, boolean>>;

function DescriptionTaskBox({
  item,
  tick,
}: {
  item: TaskBoxItem;
  tick: (at: number) => DescriptionTick;
}): React.JSX.Element {
  const { mutate, isPending, data, variables } = useMutation(tick(item.at));
  const asked = isPending || data === true ? variables : undefined;

  return (
    <TaskBox
      label={item.label}
      checked={item.checked}
      write={{ run: (ticked) => mutate(ticked), asked }}
    />
  );
}

const DESCRIPTION_NOT_SAVED = "Couldn't save the description.";

const NO_SECTION_EDITS: readonly DescriptionSectionEdit[] = [];

function attributed(
  drawn: React.JSX.Element,
  byline: React.JSX.Element | null,
  menu: React.JSX.Element | null,
): React.JSX.Element {
  if (byline === null && menu === null) return drawn;

  return (
    <div className={UNIT_ATTRIBUTED_CLASS}>
      {drawn}
      <div className="description-unit-row pointer-events-none absolute top-0 -right-ui-6 flex h-control w-description-unit-row items-center justify-end gap-tight-gap">
        {byline}
        {menu}
      </div>
    </div>
  );
}

function UnitLinkButton({
  link,
  label,
  tabbable,
}: {
  link: string;
  label: string;
  tabbable: boolean;
}): React.JSX.Element {
  const copy = useCopyToast();

  return (
    <span className={UNIT_MORE_CLASS}>
      <Tooltip label={LINK_COPY.LABEL} fixedCopy>
        <IconButton
          icon={<GLYPH.LINK />}
          label={label}
          tabbable={tabbable}
          onClick={(event) => {
            event.stopPropagation();
            copy(link, LINK_COPY.COPIED);
          }}
        />
      </Tooltip>
    </span>
  );
}

function SectionLink({
  linked,
  anchor,
  heading,
  tabbable,
}: {
  linked: LinkedTask;
  anchor: string;
  heading: string;
  tabbable: boolean;
}): React.JSX.Element {
  const link = linkOf(
    { kind: LINK_DESTINATION.SECTION, taskId: linked.step, anchor },
    linked.place.workspace,
  );

  return (
    <UnitLinkButton link={link} label={`${LINK_COPY.LABEL} to ${heading}`} tabbable={tabbable} />
  );
}

function TitleLink({
  linked,
  tabbable,
}: {
  linked: LinkedTask;
  tabbable: boolean;
}): React.JSX.Element {
  const link = linkOf({ kind: LINK_DESTINATION.TASK, taskId: linked.step }, linked.place.workspace);

  return <UnitLinkButton link={link} label={LINK_COPY.LABEL} tabbable={tabbable} />;
}

function useCommentMarks(
  section: DescriptionSection | undefined,
  threads: readonly DescriptionCommentThread[] | undefined,
  descriptionText: string | undefined,
): MarkdownEdit | undefined {
  const { active, pending } = useCommentFocus();

  return useMemo(() => {
    if (threads === undefined || section === undefined) return undefined;
    const spans = commentSpansIn(threads, section, active, pending, descriptionText);

    if (spans.length === 0) return undefined;

    const marks = spans.map((span) => ({
      from: span.from,
      to: span.to,
      kind: MARKDOWN_MARK.COMMENT,
      thread: span.thread,
      active: span.active,
      block: span.block,
    }));

    return { marks };
  }, [section, threads, active, pending, descriptionText]);
}

function sameView(left: UnitView, right: UnitView): boolean {
  return left.id === right.id && left.heading === right.heading && left.words === right.words;
}

function sameSection(
  left: DescriptionSection | undefined,
  right: DescriptionSection | undefined,
): boolean {
  if (left === right) return true;

  if (left === undefined || right === undefined) return false;

  return (
    left.heading === right.heading &&
    left.text === right.text &&
    left.from === right.from &&
    left.to === right.to
  );
}

interface DocumentUnitProps {
  view: UnitView;
  section: DescriptionSection | undefined;
  marks: SectionMarks;
  link: LinkDrawer | undefined;
  linked: LinkedTask | undefined;
  anchor: string;
  entry: boolean;
  taskBox?: MarkdownTaskBox | undefined;
  threads: readonly DescriptionCommentThread[] | undefined;
  descriptionText: string | undefined;
}

function sameUnit(left: DocumentUnitProps, right: DocumentUnitProps): boolean {
  return (
    sameView(left.view, right.view) &&
    sameSection(left.section, right.section) &&
    left.marks === right.marks &&
    left.link === right.link &&
    left.linked === right.linked &&
    left.anchor === right.anchor &&
    left.entry === right.entry &&
    left.taskBox === right.taskBox &&
    left.threads === right.threads &&
    left.descriptionText === right.descriptionText
  );
}

const DocumentUnit = memo(function DocumentUnit({
  view,
  section,
  marks,
  link,
  linked,
  anchor,
  entry,
  taskBox,
  threads,
  descriptionText,
}: DocumentUnitProps): React.JSX.Element {
  const changed = marks.changed.has(view.heading);
  const openLink = useOpenLink();
  const picture = useDescriptionPictureDrawer();
  const edit = useCommentMarks(section, threads, descriptionText);

  const drawn = (
    <MarkdownMessage
      words={view.words}
      className={unitClass(changed)}
      edit={edit}
      link={link ?? null}
      openLink={openLink}
      diagrams
      picture={picture}
      taskBox={taskBox}
    />
  );

  const menu =
    linked === undefined || anchor === "" ? null : (
      <SectionLink linked={linked} anchor={anchor} heading={view.heading} tabbable={entry} />
    );

  return attributed(drawn, bylineOf(marks, view.heading), menu);
}, sameUnit);

interface DescriptionDates {
  readonly taskId: () => string;
  readonly text: () => string;
  readonly from: (section: number) => number | undefined;
  readonly write: (value: string, base: string) => void;
}

function SectionDates({
  section,
  dates,
  children,
}: {
  section: number;
  dates: DescriptionDates | undefined;
  children: React.ReactNode;
}): React.JSX.Element {
  const open = useWordsDatePicker();

  const door = useMemo<WordsDates | undefined>(() => {
    if (open === undefined || dates === undefined) return undefined;

    return {
      pick: (written, chip) => {
        const from = dates.from(section);

        if (from === undefined) return;
        const at = { from: from + written.at.from, to: from + written.at.to };
        const picked = dates.taskId();
        const text = () => (dates.taskId() === picked ? dates.text() : undefined);
        wordsDatesDoor(open, text, dates.write).pick({ ...written, at }, chip);
      },
    };
  }, [open, dates, section]);

  return <WordsDatesContext value={door}>{children}</WordsDatesContext>;
}

function DescriptionBodyColumn({
  ref,
  children,
}: {
  ref?: React.Ref<HTMLDivElement> | undefined;
  children: React.ReactNode;
}): React.JSX.Element {
  return (
    <div ref={ref} className={BODY_CLASS}>
      {children}
    </div>
  );
}

export function ListedDescriptionBody({
  task,
  standing,
  origin,
  head,
  onRetry,
}: {
  task: TaskSummary;
  standing?: TaskStandingDoor | undefined;
  origin?: React.ReactNode;
  head?: ((room: DescriptionRoom) => React.ReactNode) | undefined;
  onRetry?: (() => void) | undefined;
}): React.JSX.Element {
  const scroller = useRef<HTMLDivElement>(null);
  const body = useRef<HTMLDivElement>(null);
  const room = useMemo((): DescriptionRoom => ({ scroller, column: body }), []);
  usePlaceKept(scroller, KEPT_SCROLL.DESCRIPTION, task.id);

  return (
    <DocumentScroll ref={scroller}>
      <DescriptionBodyColumn ref={body}>
        {standing === undefined ? null : <TaskPath task={task} door={standing} />}
        <TaskTitle name={task.name} />
        {standing === undefined ? null : (
          <TaskStandingChips task={task} onSet={standing.onSet} inSight={standing.inSight} />
        )}
        {origin}
        <Fragment key={HEAD_KEY}>{head?.(room)}</Fragment>
        <DocumentRule />
        {onRetry === undefined ? null : (
          <ErrorState failure={unreadShown(FAILURE_SURFACE.TASK_DOCUMENT_READ)} onRetry={onRetry}>
            {DESCRIPTION_FAILED_LINE}
          </ErrorState>
        )}
      </DescriptionBodyColumn>
    </DocumentScroll>
  );
}

export interface DescriptionRoom {
  readonly scroller: RefObject<HTMLElement | null>;
  readonly column: RefObject<HTMLElement | null>;
}

export interface TitleRename {
  readonly asked: string | undefined;
}

function DescriptionHistoryKeys({
  editable,
  shown,
  editing,
  scroller,
}: {
  editable: boolean;
  shown: boolean;
  editing: DescriptionEditing;
  scroller: RefObject<HTMLDivElement | null>;
}): null {
  const onPage = useCallback(() => {
    const focused = document.activeElement;

    return (
      focused === null || focused === document.body || scroller.current?.contains(focused) === true
    );
  }, [scroller]);

  const [focusOnPage, setFocusOnPage] = useState(onPage);
  const pageShown = useKeptShown();
  useEffect(() => {
    if (!editable) return undefined;

    return whileKeptShown(pageShown, () => {
      const heard = () => setFocusOnPage(onPage());
      heard();
      document.addEventListener("focusin", heard);
      document.addEventListener("focusout", heard);

      return () => {
        document.removeEventListener("focusin", heard);
        document.removeEventListener("focusout", heard);
      };
    });
  }, [editable, onPage, pageShown]);

  const stepping =
    editable && shown && focusOnPage && editing.editor === undefined ? editing.history : undefined;

  useAppCommand(
    APP_COMMAND.UNDO,
    stepping?.undoes === true ? () => editing.stepHistory(HISTORY_STEP.UNDO) : undefined,
    onPage,
  );
  useAppCommand(
    APP_COMMAND.REDO,
    stepping?.redoes === true ? () => editing.stepHistory(HISTORY_STEP.REDO) : undefined,
    onPage,
  );

  return null;
}

export const DescriptionBody = memo(function DescriptionBody({
  task,
  onShowHistory,
  onPreloadHistory,
  edit,
  onRename,
  onDraftName = NO_DRAFT,
  rename,
  looks = NO_LOOKS,
  sectionLinks,
  reader = NO_READER,
  agents,
  standing: taskStanding,
  origin,
  head,
  intro,
  titleActions = true,
  shown = true,
  outline,
}: {
  task: Task;
  onShowHistory?: ShowHistory;
  onPreloadHistory?: () => void;
  edit?: DescriptionEditMutation | undefined;
  onRename?: ((name: string) => Promise<boolean>) | undefined;
  onDraftName?: ((name: string | undefined) => void) | undefined;
  rename?: TitleRename | undefined;
  looks?: TaskLooks;
  sectionLinks?: SectionLinks;
  reader?: TaskReader;
  agents?: EditAgents | undefined;
  standing?: TaskStandingDoor;
  origin?: React.ReactNode;
  head?: ((room: DescriptionRoom) => React.ReactNode) | undefined;
  intro?: React.ReactNode;
  titleActions?: boolean;
  shown?: boolean;
  outline?: DescriptionOutlineDoor | undefined;
}): React.JSX.Element {
  const units = useDrawnUnits(task);
  const { views, sections: textSections } = units;
  const editable = edit !== undefined;
  const datedFrom = useDescriptionsDatedFrom(task.workspaceId);
  const text = editable ? task.description.body : undefined;
  const editReader = useEditReader(reader);
  const sectionEdits = task.sectionEdits ?? NO_SECTION_EDITS;
  const openAgent = useSteadyDoor(agents?.onOpen);

  const steadyAgents = useMemo<EditAgents | undefined>(
    () => (agents === undefined ? undefined : { ...agents, onOpen: openAgent }),
    [agents, openAgent],
  );

  const collections = useTaskListCollections();

  const place = useMemo<EditPlace>(
    () => ({
      reader: editReader,
      sections: sectionEdits,
      agents: steadyAgents,
      workspaceAgentNow: (agentId) => collections.agents.get(agentId),
    }),
    [editReader, sectionEdits, steadyAgents, collections],
  );

  const descriptionWrites = edit ?? descriptionEditMutation(task.id, NO_EDIT);
  const editing = useDescriptionEditing(task.id, text, descriptionWrites, place);
  const showHistory = useSteadyDoor(onShowHistory);
  const preloadHistory = useSteadyDoor(onPreloadHistory);

  const marks = useMemo<SectionMarks>(
    () => ({
      edits: new Map(place.sections.map(({ section, ...edit }) => [section, edit])),
      changed: looks.changed,
      place,
      onShowHistory: showHistory,
      onPreloadHistory: preloadHistory,
    }),
    [place, looks.changed, showHistory, preloadHistory],
  );

  const scroller = useRef<HTMLDivElement>(null);
  const body = useRef<HTMLDivElement>(null);
  const room = useMemo((): DescriptionRoom => ({ scroller, column: body }), []);
  const editedLinks = useEditedLinksHost();

  const bodyHost = useCallback(
    (element: HTMLDivElement | null) => {
      body.current = element;
      editedLinks(element);
    },
    [editedLinks],
  );

  usePlaceKept(scroller, KEPT_SCROLL.DESCRIPTION, task.id);
  useDescriptionOutline(outline, scroller, body, task.id);
  const outlined = useDescriptionOutlined(outline);
  const editorHandle = useRef<DescriptionEditorHandle | undefined>(undefined);
  const closedOn = useWordsKeptOnClose(task.id, editing.editor !== undefined, body, scroller);
  useTextRoom({
    text: body,
    box: () => textBoxOf(body.current),
    room: scroller,
    open: false,
    onPlace: editable && editing.editor === undefined ? editing.open : undefined,
  });
  const anchors = sectionAnchors(views.map((view) => view.heading));
  const linkedWorkspace = sectionLinks?.workspace;

  const linked = useMemo<LinkedTask | undefined>(
    () =>
      linkedWorkspace === undefined
        ? undefined
        : {
            taskId: task.id,
            step: taskLinkStep({ id: task.id, number: task.number }),
            place: { workspace: linkedWorkspace, repository: task.repository },
          },
    [linkedWorkspace, task.id, task.number, task.repository],
  );

  const { link, doors: mentionDoors } = useMentionChips(linked, anchors, sectionLinks);
  const writes = useRef<DescriptionWrites>({ saved: undefined });

  const pageShown = useKeptShown();
  useEffect(() => {
    if (!editable) return undefined;

    return whileKeptShown(pageShown, () => {
      const select = (event: KeyboardEvent) => {
        if (event.key !== "ArrowDown" && event.key !== "ArrowUp") return;

        if (event.metaKey || event.ctrlKey || event.altKey || event.shiftKey) return;
        const element = scroller.current;

        if (element === null || document.activeElement !== document.body) return;
        const shown = element.getBoundingClientRect();

        const blocks = [
          ...element.querySelectorAll<HTMLElement>(`.${EDITABLE_BLOCK_CLASS}`),
        ].filter((block) => {
          const at = block.getBoundingClientRect();

          return at.bottom > shown.top && at.top < shown.bottom;
        });

        const chosen = event.key === "ArrowDown" ? blocks[0] : blocks.at(-1);

        if (chosen === undefined) return;
        event.preventDefault();
        chosen.focus({ preventScroll: true });
      };

      window.addEventListener("keydown", select);

      return () => window.removeEventListener("keydown", select);
    });
  }, [editable, pageShown]);

  const revealed = useRef<number | undefined>(undefined);
  useEffect(() => {
    const reveal = sectionLinks?.reveal;
    const element = scroller.current;

    if (reveal === undefined || element === null || revealed.current === reveal.ask) return;
    revealed.current = reveal.ask;
    const at = reveal.anchor === undefined ? -1 : anchors.indexOf(reveal.anchor);

    const unit =
      at === -1 ? undefined : element.querySelectorAll<HTMLElement>(`.${UNIT_CLASS}`)[at];

    element.scrollTop =
      unit === undefined
        ? 0
        : element.scrollTop +
          unit.getBoundingClientRect().top -
          element.getBoundingClientRect().top -
          revealMargin(element);
    sectionLinks?.onRevealed?.(reveal.ask);
  });

  const comments = useDescriptionCommentsControl();

  const commentsHere =
    comments !== undefined && comments.taskId === task.id && sectionLinks !== undefined;

  const drawnSections = commentsHere ? textSections : undefined;
  const commentOnWords = useEditorComment(editorHandle);
  const edited = lastEditOf(task);
  const cut = editable && editing.editor === undefined ? textSections : [];
  const tickable = (section: number): boolean => cut[section] !== undefined;
  const toast = useToast();

  const sayNotSaved = useCallback(
    (taskId: string, cause: unknown) =>
      toast({
        replayUnmasked: true,
        words: DESCRIPTION_NOT_SAVED,
        tone: STATUS_TONE.DANGER,
        failure: {
          surface: FAILURE_SURFACE.DESCRIPTION_SAVE,
          cause,
          about: { taskId },
        },
      }),
    [toast],
  );

  const latestDescription = useRef({
    cut,
    id: task.id,
    body: task.description.body,
    saves: edit !== undefined,
  });

  latestDescription.current = {
    cut,
    id: task.id,
    body: task.description.body,
    saves: edit !== undefined,
  };

  const said = (pickedOn: string) => (saved: Kept) => {
    if (!saved.kept) sayNotSaved(pickedOn, saved.cause);

    return saved.kept;
  };

  const tick = (section: number, at: number): DescriptionTick => {
    const unit = tickable(section) ? cut[section] : undefined;
    const item = unit === undefined ? undefined : taskItemAt(unit.text, at);
    const pressedOn = task.id;
    const queue = writes.current;

    const written = (ticked: boolean, save: DescriptionEditSend): Promise<Kept> | Kept => {
      const now = latestDescription.current;

      if (!now.saves || item === undefined || now.id !== pressedOn)
        return notKept(FAILURE_CONDITION.NOT_KEPT);
      const base = descriptionTextNow(queue, now);
      const from = descriptionSections(base)[section]?.from;

      if (from === undefined) return notKept(FAILURE_CONDITION.NOT_KEPT);
      const value = taskSet(base, from + at, item.line, ticked);

      if (value === undefined) return notKept(FAILURE_CONDITION.NOT_KEPT);

      if (value === base) return KEPT;

      return savedOver(queue, save, now, { base, value }, value);
    };

    return descriptionAtRestMutation(pressedOn, descriptionWrites, (ticked: boolean, save) =>
      Promise.resolve(written(ticked, save)).then(said(pressedOn)),
    );
  };

  const latestTick = useRef(tick);
  latestTick.current = tick;

  const dated = useMutationCalls(
    descriptionAtRestMutation(
      task.id,
      descriptionWrites,
      (
        asked: { readonly value: string; readonly base: string; readonly pickedOn: string },
        save,
      ) => {
        const now = latestDescription.current;
        const queue = writes.current;

        const sent =
          now.id === asked.pickedOn
            ? savedOver(
                queue,
                save,
                now,
                { base: asked.base, value: asked.value },
                descriptionTextNow(queue, now) === asked.base ? asked.value : undefined,
              )
            : Promise.resolve(notKept(FAILURE_CONDITION.NOT_KEPT));

        return sent.then(said(asked.pickedOn));
      },
    ),
  );

  const writeDate = useRef(dated.mutate);
  writeDate.current = dated.mutate;

  const descriptionDates = useMemo<DescriptionDates | undefined>(
    () =>
      editable
        ? {
            taskId: () => latestDescription.current.id,
            text: () => descriptionTextNow(writes.current, latestDescription.current),
            from: (section) => latestDescription.current.cut[section]?.from,
            write: (value, base) => {
              const { saves, id: pickedOn } = latestDescription.current;

              if (saves) writeDate.current({ value, base, pickedOn });
            },
          }
        : undefined,
    [editable],
  );

  const boxes = useRef(new Map<number, MarkdownTaskBox>());

  const taskBox = (section: number): MarkdownTaskBox | undefined => {
    if (!tickable(section) || !TASK_ITEM_ANYWHERE.test(views[section]?.words ?? "")) {
      return undefined;
    }

    const held = boxes.current.get(section);

    if (held !== undefined) return held;
    const tickAt = (at: number) => latestTick.current(section, at);
    const drawBox: MarkdownTaskBox = (item) => <DescriptionTaskBox item={item} tick={tickAt} />;
    boxes.current.set(section, drawBox);

    return drawBox;
  };

  const { pending } = useCommentFocus();
  const pendingText = pending === undefined ? undefined : task.description.body;

  const standing =
    editing.cursor === EDITOR_PLACE.TITLE
      ? onRename !== undefined
      : editing.cursor === EDITOR_PLACE.EMPTY
        ? views.length === 0
        : views.some((view) => view.id === editing.cursor);

  const entry = standing
    ? editing.cursor
    : onRename === undefined
      ? (views[0]?.id ?? EDITOR_PLACE.EMPTY)
      : EDITOR_PLACE.TITLE;

  const editorHostOf = (section: number, words: string): EditorHost =>
    words.trim() === "" ? EDITOR_PLACE.EMPTY : (views[section]?.id ?? EDITOR_PLACE.TITLE);

  const sections = views.map((view, section) =>
    editable ? (
      <DocumentBlock
        key={view.id}
        host={view.id}
        section={section}
        label={view.heading === "" ? "Section" : view.heading}
        entry={entry === view.id}
        editing={editing}
      >
        <SectionDates section={section} dates={descriptionDates}>
          <DocumentUnit
            view={view}
            section={drawnSections?.[section]}
            marks={marks}
            link={link}
            linked={linked}
            anchor={anchors[section] ?? ""}
            entry={entry === view.id}
            taskBox={taskBox(section)}
            threads={comments?.threads}
            descriptionText={pendingText}
          />
        </SectionDates>
      </DocumentBlock>
    ) : (
      <DocumentUnit
        key={view.id}
        view={view}
        section={drawnSections?.[section]}
        marks={marks}
        link={link}
        linked={linked}
        anchor={anchors[section] ?? ""}
        threads={comments?.threads}
        descriptionText={pendingText}
        entry
      />
    ),
  );

  const titled = edit !== undefined && onRename !== undefined;

  const titleMenu =
    !titleActions || linked === undefined ? null : (
      <TitleLink linked={linked} tabbable={editable ? entry === EDITOR_PLACE.TITLE : true} />
    );

  const column = (
    <DocumentScroll ref={scroller} outlined={outlined}>
      <DescriptionBodyColumn ref={bodyHost}>
        <WordsDatePickerRoom>
          {taskStanding === undefined ? null : <TaskPath task={task} door={taskStanding} />}
          {titled ? (
            <EditableTitle
              key={task.id}
              name={rename?.asked ?? task.name}
              entry={entry === EDITOR_PLACE.TITLE}
              editing={editing}
              actions={titleMenu}
              onRename={onRename}
              onDraft={onDraftName}
            />
          ) : (
            <TaskTitle name={task.name} actions={titleMenu} />
          )}
          {taskStanding === undefined ? null : (
            <TaskStandingChips
              task={task}
              onSet={taskStanding.onSet}
              relations={taskStanding.relations}
              inSight={taskStanding.inSight}
            />
          )}
          <DescriptionByline
            task={task}
            edit={edited}
            datedFrom={datedFrom}
            place={place}
            saves={editing.saves}
            waiting={editing.waiting}
            onShowHistory={onShowHistory}
            onPreloadHistory={onPreloadHistory}
            comments={commentsHere}
          />
          {origin}
          <DescriptionHistoryKeys
            editable={editable}
            shown={shown}
            editing={editing}
            scroller={scroller}
          />
          <ChangedLine taskId={task.id} looks={looks} marks={marks} />
          <Fragment key={HEAD_KEY}>{head?.(room)}</Fragment>
          <DocumentRule />
          {intro}
          {editing.editor === undefined ? (
            editable && views.length === 0 ? (
              <EmptyDocumentBlock entry={entry === EDITOR_PLACE.EMPTY} editing={editing}>
                <EmptyDescriptionWords />
              </EmptyDocumentBlock>
            ) : (
              sections
            )
          ) : (
            <DescriptionDocumentEditor
              task={task}
              editor={editing.editor}
              editing={editing}
              drawn={views.length === 0 ? <EmptyDescriptionWords /> : sections}
              hostOf={editorHostOf}
              mentions={mentionDoors}
              scroller={scroller}
              handle={editorHandle}
              closedOn={closedOn}
              onComment={drawnSections === undefined ? undefined : commentOnWords}
            />
          )}
          {comments === undefined || !commentsHere || drawnSections === undefined ? null : (
            <DESCRIPTION_COMMENT_LAYER
              body={body}
              scroller={scroller}
              shown={shown}
              unitClass={UNIT_CLASS}
              sections={drawnSections}
              text={task.description.body}
              doors={{ control: comments, agents, me: reader.readerId }}
              editor={editing.editor === undefined ? undefined : editorHandle}
              outlined={outlined}
            />
          )}
        </WordsDatePickerRoom>
      </DescriptionBodyColumn>
      <TextFileDrop
        body={body}
        room={scroller}
        editing={editing}
        handle={editorHandle}
        editable={editable}
      />
    </DocumentScroll>
  );

  return (
    <DescriptionPictures
      taskId={task.id}
      text={task.description.body}
      sectionNote={(heading) => pictureNoteOf(marks, heading)}
      editable={editable}
    >
      {column}
      {outline === undefined ? null : <DescriptionOutline key={task.id} door={outline} />}
    </DescriptionPictures>
  );
});
