import type { MemoriesFollowParams, MemorySaveAnswerView } from "@repo/features/agent-view";
import { LINK_DESTINATION } from "@repo/features/link-grammar";
import { markdownTree } from "@repo/features/markdown-tree";
import {
  ADD_MEMORY,
  forgetQuestion as forgetWords,
  MANAGER_MEMORY_WORDS,
  MEMORY_ACT,
  MEMORY_EDITOR_WORDS,
  MEMORY_GROUP,
  MEMORY_KEEPER_FIELD,
  MEMORY_PAGE_WORDS,
  MEMORY_PINNED_CAPTION,
  MEMORY_PINS_FULL,
  MEMORY_SAVED_WORDS,
  MEMORY_SCOPE,
  MEMORY_UNRECALLED_WORDS,
  memoriesByPin,
  memorySaveRefusal,
  recallsText,
} from "@repo/features/memory-settings-words";
import { MEMORY_BOUNDS, type MemorySummary } from "@repo/features/memory-wire";
import { encodeMention, MENTION_KIND, type Mention } from "@repo/features/mention-link";
import { FORMER_PEOPLE_KEY } from "@repo/features/people-filter-model";
import { matchesTokens, searchTokens } from "@repo/features/search-tokens";
import { FAILURE_SURFACE } from "@repo/features/shown-failure";
import { TIME_LOOK } from "@repo/features/time-look";
import {
  countWords,
  loadingWords,
  readFailedWords,
  SIGNED_OUT_WORDS,
  TERM,
} from "@repo/features/words";
import type { Workspace } from "@repo/features/workspace-wire";
import { ACT_KIND } from "@repo/host/acts";
import { HELD_STANDING, heldValue } from "@repo/host/held-read";
import { memoriesQuery, useTransportLiveRead } from "@repo/host/react";
import { SETTINGS_SEARCH_ROW, searchAnchorProps } from "@repo/settings/settings-anchors";
import { APP_COMMAND } from "@repo/settings/shortcuts";
import {
  BUTTON_VARIANT,
  Button,
  Checkbox,
  CONFIRM_LOSS,
  ConfirmDialog,
  DIALOG_SIZE,
  Dialog,
  type DialogHandle,
  EmptyState,
  GAP,
  Inline,
  JUSTIFY,
  PlusIcon,
  SETTINGS_ROW_ALIGN,
  SETTINGS_ROW_CONTROLS,
  SETTINGS_ROW_STATE,
  SETTINGS_SECTION_FRAME,
  SETTINGS_SKELETON_CONTROL,
  SearchField,
  SearchIcon,
  SearchLine,
  type SelectionAct,
  SelectionBar,
  SettingsEmpty,
  SettingsLine,
  SettingsPageAction,
  type SettingsRowSkeletonLayout,
  SettingsRowStateLine,
  SettingsRowsSkeleton,
  SettingsRowValue,
  SettingsSection,
  Stack,
  TEXT_ELEMENT,
  TEXT_TONE,
  TEXT_VARIANT,
  Text,
  TrashIcon,
  useConfirmDialog,
  usePageScroll,
} from "@repo/ui";
import { GLYPH } from "@repo/ui/icons";
import { ReplayPrivate } from "@repo/ui/session-replay-marks";
import { VIRTUAL_ROWS_ANCHOR, VirtualRows } from "@repo/ui/virtual-rows";
import { ACTION_RESULT_STATUS, type ActionResult } from "@repo/wire";
import { mutationOptions, useMutation } from "@tanstack/react-query";
import { Predicate } from "effect";
import { type RefObject, useId, useMemo, useRef, useState } from "react";
import { actFailureWords, sendAct } from "../act.js";
import { actMutation } from "../act-mutations.js";
import { ACTOR_KIND, type Actor, DELETED_ACCOUNT_ACTOR, personActor } from "../actor-model.js";
import { ActorLine, ActorRef } from "../actor-ref.js";
import { useAppCommand } from "../app-commands.js";
import { ANSWER_ACCEPTED, useConfirmAct } from "../confirm-act.js";
import { useCopyToast } from "../copy-feedback.js";
import { EDITOR_ROOT_SELECTOR } from "../description-editor/contract.js";
import type { MenuAction } from "../desktop/action-menu.js";
import { confirmFailure } from "../failure-report.js";
import { MarkdownMessage } from "../markdown-message.js";
import { MemberDirectory, useMemberDirectory } from "../member-directory.js";
import { useHandedWords } from "../tasks/box-words.js";
import { linkChip } from "../tasks/mention-chip.js";
import { MessageBox, useMessageBox } from "../tasks/message-box.js";
import { useMentionDoors } from "../tasks/task-mentions-context.js";
import { useKnownNames } from "../tasks/use-known-names.js";
import { useOpenPlace } from "../tasks/use-open-link.js";
import { Time } from "../time.js";
import { useHeldThroughExit } from "../use-held-through-exit.js";
import { rejectedWith, useRefusalToast } from "./instant-writes.js";
import { ReadFailed } from "./marks.js";
import { MenuRow } from "./menu-row.js";
import {
  type FilterPerson,
  filterPeople,
  PeopleFilter,
  PeopleFilterChips,
  toggled,
} from "./people-filter.js";
import { SECTION, settingsSectionHead } from "./settings-sections.js";

export type MemorySectionScope =
  | { readonly kind: typeof MEMORY_SCOPE.WORKSPACE }
  | { readonly kind: typeof MEMORY_SCOPE.MANAGER; readonly managerId: string };

export const WORKSPACE_MEMORY_SCOPE: MemorySectionScope = { kind: MEMORY_SCOPE.WORKSPACE };

const PAGE_LINE = {
  FAILED: MEMORY_PAGE_WORDS.FAILED,
  WORKSPACES_FAILED: readFailedWords("your workspaces"),
  SIGNED_OUT: SIGNED_OUT_WORDS,
  FORGET_FAILED: MEMORY_PAGE_WORDS.FORGET_FAILED,
  NO_MATCH: MEMORY_PAGE_WORDS.NO_MATCH,
  CLEAR: "Clear search and filter",
} as const;

const MEMORY_ROW_SKELETON: SettingsRowSkeletonLayout = {
  described: true,
  controls: [],
  end: [SETTINGS_SKELETON_CONTROL.MORE],
  mark: "16px",
};

const SKELETON_ROWS = [MEMORY_ROW_SKELETON, MEMORY_ROW_SKELETON, MEMORY_ROW_SKELETON] as const;

const READING_LABEL = {
  MEMORY: MEMORY_PAGE_WORDS.READING,
  WORKSPACES: loadingWords("your workspaces"),
} as const;

const SELECTION_FOOT =
  "memory-selection pointer-events-none sticky bottom-ui-16 z-4 flex justify-center *:pointer-events-auto";

interface WordsNode {
  readonly value?: unknown;
  readonly children?: readonly object[];
}

function wordsIn(node: WordsNode): string {
  if (Predicate.isString(node.value)) return node.value;

  return (node.children ?? []).map((child) => wordsIn(child)).join("");
}

function plainWords(text: string): string {
  return markdownTree(text)
    .children.map((block) => wordsIn({ children: [block] }))
    .join(" ");
}

interface MemoryWordsPrep {
  readonly lowered: string;
  words: string | undefined;
}

const PREPPED = new WeakMap<MemorySummary, MemoryWordsPrep>();

function prepOf(memory: MemorySummary): MemoryWordsPrep {
  const was = PREPPED.get(memory);

  if (was !== undefined) return was;
  const prep = { lowered: memory.text.toLowerCase(), words: undefined };
  PREPPED.set(memory, prep);

  return prep;
}

function memoryPlainWords(memory: MemorySummary): string {
  const prep = prepOf(memory);
  prep.words ??= plainWords(memory.text);

  return prep.words;
}

function memorySearchText(memory: MemorySummary): string {
  return prepOf(memory).lowered;
}

const MEMORY_ESTIMATE_PX = 76;

function keeperKey(memory: MemorySummary, actor: Actor): string {
  if (memory.keptBy === null || actor.kind !== ACTOR_KIND.PERSON) return FORMER_PEOPLE_KEY;

  return memory.keptBy.userId;
}

function forgetterOf(memory: MemorySummary, actor: Actor): string {
  if (actor.kind === ACTOR_KIND.PERSON && actor.you) return "You: its words are yours";

  if (memory.forgettable) return "You, as an owner or admin of the workspace";
  const keeper = actor.kind === ACTOR_KIND.PERSON ? actor.name : undefined;

  return keeper === undefined
    ? "Only an owner or an admin"
    : `Only ${keeper}, or an owner or admin`;
}

interface ShownSource {
  readonly agentId: string;
  readonly messageId: string | null;
  readonly taskId: string | undefined;
  readonly mention: Mention;
  readonly name: string;
}

interface ShownMemory {
  readonly memory: MemorySummary;
  readonly actor: Actor;
  readonly keeper: string;
  readonly source: ShownSource | undefined;
}

function shownSourceOf(
  memory: MemorySummary,
  agents: ReadonlyMap<string, string>,
): ShownSource | undefined {
  const { source, managerSource } = memory;

  if (source !== null) {
    const { agentId, messageId, taskId, taskName } = source;
    const agentName = agents.get(agentId);

    return agentName === undefined
      ? { agentId, messageId, taskId, mention: { kind: MENTION_KIND.TASK, taskId }, name: taskName }
      : {
          agentId,
          messageId,
          taskId,
          mention: { kind: MENTION_KIND.AGENT, agentId },
          name: agentName,
        };
  }

  if (managerSource === undefined) return undefined;
  const { agentId, messageId, name } = managerSource;

  return {
    agentId,
    messageId,
    taskId: undefined,
    mention: { kind: MENTION_KIND.AGENT, agentId },
    name: agents.get(agentId) ?? name,
  };
}

function SourceChip({
  source,
  workspaceStep,
}: {
  source: ShownSource;
  workspaceStep: string;
}): React.JSX.Element | null {
  const { agentId, messageId, taskId, mention, name } = source;
  const doors = useMentionDoors();
  const openPlace = useOpenPlace();

  const opened = useMemo(() => {
    if (messageId === null || openPlace === undefined) return doors;

    const line =
      taskId === undefined
        ? { kind: LINK_DESTINATION.MESSAGE, agentId, messageId }
        : { kind: LINK_DESTINATION.MESSAGE, taskId, agentId, messageId };

    const openLine = () => openPlace(line);

    return { ...doors, onOpenTask: openLine, onOpenAgent: openLine };
  }, [doors, openPlace, agentId, messageId, taskId]);

  const place = { workspace: workspaceStep, repository: null };

  return linkChip(encodeMention(mention, place), `@${name}`, opened) ?? null;
}

function MemoryUse({ memory }: { memory: MemorySummary }): React.JSX.Element {
  const { recalls30d, lastRecalledAt } = memory;

  if (lastRecalledAt === null) {
    return <SettingsRowValue>{MEMORY_UNRECALLED_WORDS.NEVER}</SettingsRowValue>;
  }

  return (
    <SettingsRowValue>
      {recalls30d === 0 ? null : recallsText(recalls30d)}
      <Text as={TEXT_ELEMENT.DIV} variant={TEXT_VARIANT.CAPTION} tone={TEXT_TONE.MUTED}>
        {MEMORY_UNRECALLED_WORDS.LAST}{" "}
        <Time at={lastRecalledAt} look={TIME_LOOK.AGO} hint={false} />
      </Text>
    </SettingsRowValue>
  );
}

function SavedLine({
  shown,
  workspaceStep,
}: {
  shown: ShownMemory;
  workspaceStep: string;
}): React.JSX.Element {
  const { memory, actor, source } = shown;

  return (
    <SettingsRowStateLine state={SETTINGS_ROW_STATE.PLAIN} block wrap>
      <ActorLine>
        {`${MEMORY_SAVED_WORDS.SAVED} `}
        <Time at={memory.updatedAt} look={TIME_LOOK.AGO} />
        {` ${MEMORY_SAVED_WORDS.BY} `}
        <ActorRef actor={actor} />
        {source === undefined ? null : <span> </span>}
      </ActorLine>
      {source === undefined ? null : (
        <ActorLine>
          {`${source.taskId === undefined ? MEMORY_SAVED_WORDS.VIA : MEMORY_SAVED_WORDS.FROM} `}
          <SourceChip source={source} workspaceStep={workspaceStep} />
        </ActorLine>
      )}
    </SettingsRowStateLine>
  );
}

function MemoryRow({
  shown,
  found,
  chosen,
  onChoose,
  menu,
  workspaceStep,
}: {
  shown: ShownMemory;
  found: readonly string[];
  chosen: boolean;
  onChoose: () => void;
  menu: MemoryMenu;
  workspaceStep: string;
}): React.JSX.Element {
  const { memory } = shown;
  const words = memoryPlainWords(memory);

  return (
    <MenuRow
      thing="Memory"
      actions={menu.actions}
      {...(menu.heading === undefined ? undefined : { heading: menu.heading })}
      row={{
        leading: <Checkbox label={`Select: ${words}`} checked={chosen} onChange={onChoose} />,
        label: (
          <ReplayPrivate>
            <MemoryWords text={memory.text} found={found} />
          </ReplayPrivate>
        ),
        description: <SavedLine shown={shown} workspaceStep={workspaceStep} />,
        control: <MemoryUse memory={memory} />,
        controls: SETTINGS_ROW_CONTROLS.BESIDE_UNTIL_NARROW,
        align: SETTINGS_ROW_ALIGN.FIRST_LINE,
      }}
    />
  );
}

function MemoriesSkeleton({ label }: { label: string }): React.JSX.Element {
  return (
    <SettingsSection>
      <SettingsRowsSkeleton label={label} rows={SKELETON_ROWS} />
    </SettingsSection>
  );
}

interface ChosenMemories {
  readonly count: number;
  readonly acts: readonly SelectionAct[];
}

interface MemoryMenu {
  readonly actions: readonly (readonly MenuAction[])[];
  readonly heading: string | undefined;
}

function pinAction(memory: MemorySummary, pinsFull: boolean, onPin: () => void): MenuAction {
  if (memory.pinned === true) {
    return { label: MEMORY_ACT.UNPIN, icon: <GLYPH.UNPIN />, onSelect: onPin };
  }

  return {
    label: MEMORY_ACT.PIN,
    icon: <GLYPH.PIN />,
    disabled: pinsFull,
    detail: pinsFull ? MEMORY_PINS_FULL : undefined,
    onSelect: onPin,
  };
}

function memoryMenu(
  shown: ShownMemory,
  pinsFull: boolean,
  doors: {
    readonly onPin: () => void;
    readonly onEdit: () => void;
    readonly onCopy: () => void;
    readonly onForget: () => void;
  },
): readonly (readonly MenuAction[])[] {
  const { memory, actor } = shown;

  return [
    [
      pinAction(memory, pinsFull, doors.onPin),
      ...(memory.forgettable
        ? [{ label: MEMORY_ACT.EDIT, icon: <GLYPH.RENAME />, onSelect: doors.onEdit }]
        : []),
      { label: MEMORY_ACT.COPY, icon: <GLYPH.COPY />, onSelect: doors.onCopy },
    ],
    [
      {
        label: MEMORY_ACT.FORGET,
        icon: <TrashIcon />,
        danger: true,
        disabled: !memory.forgettable,
        detail: memory.forgettable ? undefined : forgetterOf(memory, actor),
        replayMasked: !memory.forgettable,
        onSelect: doors.onForget,
      },
    ],
  ];
}

function rowMenuOf(
  chosen: ChosenMemories | undefined,
  own: readonly (readonly MenuAction[])[],
): MemoryMenu {
  if (chosen === undefined) return { actions: own, heading: undefined };

  const actions = (danger: boolean): readonly MenuAction[] =>
    chosen.acts.flatMap((act) =>
      act.onAct === undefined || (act.danger === true) !== danger
        ? []
        : [
            {
              label: act.label,
              ...(act.icon === undefined ? undefined : { icon: act.icon }),
              danger,
              onSelect: act.onAct,
            },
          ],
    );

  return {
    actions: [actions(false), actions(true)],
    heading: countWords(chosen.count, TERM.MEMORY),
  };
}

function keepersOf(listed: readonly ShownMemory[]): readonly FilterPerson[] {
  return filterPeople(
    listed.map(({ memory, actor }) => ({ key: keeperKey(memory, actor), actor })),
  );
}

function placeOf(workspaceId: string, scope: MemorySectionScope): MemoriesFollowParams {
  return scope.kind === MEMORY_SCOPE.MANAGER
    ? { workspaceId, managerId: scope.managerId }
    : { workspaceId };
}

function forgetQuestion(asked: readonly MemorySummary[], left: number, scope: MemorySectionScope) {
  return {
    ...forgetWords(asked.length, left, scope.kind),
    loss: CONFIRM_LOSS.IRREVERSIBLE,
  };
}

function NothingShown({
  narrowed,
  empty,
  onClear,
}: {
  narrowed: boolean;
  empty: string;
  onClear: () => void;
}): React.JSX.Element {
  if (narrowed) {
    return (
      <EmptyState
        icon={<SearchIcon />}
        title={PAGE_LINE.NO_MATCH}
        action={{ label: PAGE_LINE.CLEAR, onClick: onClear }}
      />
    );
  }

  return <SettingsEmpty>{empty}</SettingsEmpty>;
}

function memoriesForgetMutation(place: MemoriesFollowParams) {
  return mutationOptions({
    mutationKey: [ACT_KIND.MEMORIES_FORGET, place.workspaceId, place.managerId],
    mutationFn: (ids: readonly string[]): Promise<ActionResult> => {
      const forgetOne = (id: string) =>
        sendAct(ACT_KIND.MEMORIES_FORGET, { ...place, id })
          .catch(() => undefined)
          .then(
            (answer): ActionResult =>
              answer === undefined || "failure" in answer
                ? { status: ACTION_RESULT_STATUS.REJECTED, reason: PAGE_LINE.FORGET_FAILED }
                : ANSWER_ACCEPTED,
          );

      return Promise.all(ids.map((id) => forgetOne(id))).then(
        (answers) =>
          answers.find((each) => each.status !== ACTION_RESULT_STATUS.ACCEPTED) ?? ANSWER_ACCEPTED,
      );
    },
  });
}

function saveAnswered(answer: MemorySaveAnswerView, pinning = false): ActionResult {
  const refusal = memorySaveRefusal(answer, pinning);

  return refusal === undefined
    ? ANSWER_ACCEPTED
    : { status: ACTION_RESULT_STATUS.REJECTED, reason: refusal };
}

function MemoryWords({
  text,
  found,
}: {
  text: string;
  found: readonly string[];
}): React.JSX.Element {
  return <MarkdownMessage words={text} className="memory-text" found={found} link={null} />;
}

interface Editing {
  readonly replaces: MemorySummary | undefined;
  readonly text: string;
  readonly opening: number;
}

const FIELD_SELECTOR = EDITOR_ROOT_SELECTOR;

const CARD_SELECTOR = '[aria-modal="true"]';

function MemoryCard({
  open,
  editing,
  onChange,
  onSave,
  onDismiss,
  onExited,
}: {
  open: boolean;
  editing: Editing;
  onChange: (text: string) => void;
  onSave: () => void;
  onDismiss: () => void;
  onExited: () => void;
}): React.JSX.Element {
  const dialog = useRef<DialogHandle>(null);
  const titleId = useId();
  const body = useRef<HTMLDivElement>(null);

  const field = useMemo(
    (): RefObject<HTMLElement | null> => ({
      get current() {
        const card = body.current?.closest<HTMLElement>(CARD_SELECTOR) ?? null;

        return body.current?.querySelector<HTMLElement>(FIELD_SELECTOR) ?? card;
      },
    }),
    [],
  );

  const title = editing.replaces === undefined ? MEMORY_EDITOR_WORDS.ADD : MEMORY_EDITOR_WORDS.EDIT;

  const box = useMessageBox({
    draft: useHandedWords(editing.text),
    setDraft: onChange,
    placeholder: MEMORY_EDITOR_WORDS.PLACEHOLDER,
    label: title,
    maxLength: MEMORY_BOUNDS.MAX_CHARS,
    onSubmit: onSave,
    onLeave: () => dialog.current?.dismiss(),
    enterWrites: true,
    takesFiles: false,
    focusedByOwner: true,
  });

  return (
    <Dialog
      open={open}
      size={DIALOG_SIZE.COMPOSER}
      labelledBy={titleId}
      ref={dialog}
      initialFocus={field}
      onDismiss={onDismiss}
      onExited={onExited}
    >
      <div className="memory-card flex min-h-0 flex-col gap-block-gap" ref={body}>
        <Text variant={TEXT_VARIANT.DIALOG} as={TEXT_ELEMENT.H2} id={titleId}>
          {title}
        </Text>
        <ReplayPrivate>
          <MessageBox
            box={box}
            className="memory-field"
            send={{
              label: MEMORY_EDITOR_WORDS.SAVE,
              empty: editing.text.trim() === "",
            }}
          />
        </ReplayPrivate>
      </div>
    </Dialog>
  );
}

function useMemoryEditor(place: MemoriesFollowParams, kept: ReadonlySet<string>) {
  const [editing, setEditing] = useState<Editing | undefined>(undefined);
  const [openings, setOpenings] = useState(0);
  const refusalToast = useRefusalToast(FAILURE_SURFACE.MEMORY_SAVE);
  const { mutateAsync: saveAtOnce } = useMutation(actMutation(ACT_KIND.MEMORIES_SAVE));

  if (editing?.replaces !== undefined && !kept.has(editing.replaces.id)) setEditing(undefined);

  const open = (memory: MemorySummary | undefined) => {
    const opening = openings + 1;
    setOpenings(opening);
    setEditing({ replaces: memory, text: memory?.text ?? "", opening });
  };

  const save = () => {
    if (editing === undefined) return;
    const words = editing.text.trim();

    if (words === "" || editing.text.length > MEMORY_BOUNDS.MAX_CHARS) return;

    if (words === editing.replaces?.text) {
      setEditing(undefined);

      return;
    }

    setEditing(undefined);
    void saveAtOnce({
      ...place,
      text: words,
      ...(editing.replaces !== undefined && { replaces: editing.replaces.id }),
    })
      .then(saveAnswered, (cause: unknown) => rejectedWith(actFailureWords(cause)))
      .then(refusalToast);
  };

  const { held, onExited } = useHeldThroughExit(editing);

  const card =
    held === undefined ? null : (
      <MemoryCard
        key={held.opening}
        open={editing !== undefined}
        editing={held}
        onChange={(text) => setEditing((was) => (was === undefined ? was : { ...was, text }))}
        onSave={save}
        onDismiss={() => setEditing(undefined)}
        onExited={onExited}
      />
    );

  return {
    card,
    edit: (memory: MemorySummary) => open(memory),
    add: () => open(undefined),
  };
}

function useMemoryPin(place: MemoriesFollowParams) {
  const refusalToast = useRefusalToast(FAILURE_SURFACE.MEMORY_SAVE);
  const { mutateAsync: saveAtOnce } = useMutation(actMutation(ACT_KIND.MEMORIES_SAVE));

  return (memory: MemorySummary) => {
    void saveAtOnce({
      ...place,
      text: memory.text,
      replaces: memory.id,
      pinned: memory.pinned !== true,
    })
      .then(
        (answer) => saveAnswered(answer, true),
        (cause: unknown) => rejectedWith(actFailureWords(cause)),
      )
      .then(refusalToast);
  };
}

function MemoryRows({
  listed,
  label,
  children,
}: {
  listed: readonly ShownMemory[];
  label: string;
  children: (shown: ShownMemory) => React.JSX.Element;
}): React.JSX.Element {
  const { scroller, shiftedBy } = usePageScroll();
  const keys = useMemo(() => listed.map((each) => each.memory.id), [listed]);

  return (
    <VirtualRows
      scroller={scroller}
      shiftedBy={shiftedBy}
      keys={keys}
      estimate={MEMORY_ESTIMATE_PX}
      anchor={VIRTUAL_ROWS_ANCHOR.START}
      holdsFocus
      aria-label={label}
    >
      {(index) => {
        const each = listed[index];

        return each === undefined ? null : children(each);
      }}
    </VirtualRows>
  );
}

function MemoryList({
  readerId,
  memories,
  scope,
  place,
  workspaceStep,
}: {
  readerId: string | undefined;
  memories: readonly MemorySummary[];
  scope: MemorySectionScope;
  place: MemoriesFollowParams;
  workspaceStep: string;
}): React.JSX.Element {
  const forgetRefusalToast = useRefusalToast(FAILURE_SURFACE.MEMORY_FORGET);
  const forgettingAll = useMutation(memoriesForgetMutation(place));
  const { members, former } = useMemberDirectory();
  const agents = useKnownNames().agents;
  const copy = useCopyToast();
  const regionId = useId();

  const [query, setQuery] = useState("");
  const [kept, setKept] = useState<ReadonlySet<string>>(new Set());
  const [selected, setSelected] = useState<ReadonlySet<string>>(new Set());
  const [asked, setAsked] = useState<readonly MemorySummary[]>([]);
  const found = searchTokens(query);
  const editor = useMemoryEditor(place, new Set(memories.map((memory) => memory.id)));
  const pin = useMemoryPin(place);

  const pinsFull =
    memories.filter((memory) => memory.pinned === true).length >= MEMORY_BOUNDS.MAX_PINNED;

  const all = useMemo(
    () =>
      memories.map((memory): ShownMemory => {
        const actor =
          memory.keptBy === null
            ? DELETED_ACCOUNT_ACTOR
            : personActor(memory.keptBy, members, readerId, former);

        const keeper = memory.keptBy?.name ?? "";

        return { memory, actor, keeper, source: shownSourceOf(memory, agents) };
      }),
    [memories, members, readerId, former, agents],
  );

  const searched =
    found.length === 0
      ? all
      : all.filter((each) => matchesTokens([memorySearchText(each.memory), each.keeper], found));

  const narrowed = searched.filter(
    (each) => kept.size === 0 || kept.has(keeperKey(each.memory, each.actor)),
  );

  const byId = new Map(narrowed.map((each) => [each.memory.id, each]));

  const shownOf = (sorted: readonly MemorySummary[]) =>
    sorted.flatMap((memory) => byId.get(memory.id) ?? []);

  const grouped = memoriesByPin(narrowed.map(({ memory }) => memory));
  const pinnedRows = shownOf(grouped.pinned);
  const otherRows = shownOf(grouped.other);
  const listed = [...pinnedRows, ...otherRows];

  const drawn = new Set(listed.map((each) => each.memory.id));
  const standing: ReadonlySet<string> = new Set([...selected].filter((id) => drawn.has(id)));

  if (standing.size !== selected.size) setSelected(standing);
  const chosen = listed.flatMap((each) => (standing.has(each.memory.id) ? [each.memory] : []));
  const unchoose = () => setSelected(new Set());
  useAppCommand(APP_COMMAND.CLEAR_SELECTION, chosen.length > 0 ? unchoose : undefined);
  const forgettable = asked.filter((memory) => memory.forgettable);

  const forgetConfirmAct = useConfirmAct(
    forgettingAll,
    {
      send: () => forgettingAll.mutateAsync(forgettable.map((memory) => memory.id)),
    },
    { answered: (sent) => sent ?? ANSWER_ACCEPTED, said: forgetRefusalToast },
  );

  const forgetConfirm = useConfirmDialog(
    forgetConfirmAct,
    confirmFailure(FAILURE_SURFACE.MEMORY_FORGET),
    { subject: asked.length > 0 },
  );

  const askForget = (memories: readonly MemorySummary[]) => {
    setAsked(memories);
    forgetConfirm.ask();
  };

  const copyAll = (memories: readonly MemorySummary[]) =>
    copy(
      memories.map((memory) => memory.text).join("\n\n"),
      memories.length === 1
        ? "Memory copied"
        : `${countWords(memories.length, TERM.MEMORY)} copied`,
    );

  const acts: readonly SelectionAct[] = [
    ...(chosen.some((memory) => memory.forgettable)
      ? [
          {
            label: MEMORY_ACT.FORGET,
            icon: <TrashIcon />,
            danger: true,
            onAct: () => askForget(chosen),
          },
        ]
      : []),
    { label: MEMORY_ACT.COPY, icon: <GLYPH.COPY />, onAct: () => copyAll(chosen) },
  ];

  const several: ChosenMemories | undefined =
    chosen.length > 1 ? { count: chosen.length, acts } : undefined;

  const clear = () => {
    setQuery("");
    setKept(new Set());
  };

  const keepers = keepersOf(searched);

  const rowMenu = (row: ShownMemory): MemoryMenu => {
    const { memory } = row;

    return rowMenuOf(
      several !== undefined && standing.has(memory.id) ? several : undefined,
      memoryMenu(row, pinsFull, {
        onPin: () => pin(memory),
        onEdit: () => editor.edit(memory),
        onCopy: () => copyAll([memory]),
        onForget: () => askForget([memory]),
      }),
    );
  };

  const rowsOf = (rows: readonly ShownMemory[], label: string) => (
    <MemoryRows listed={rows} label={label}>
      {(each) => (
        <MemoryRow
          shown={each}
          found={found}
          chosen={standing.has(each.memory.id)}
          onChoose={() => setSelected(toggled(standing, each.memory.id))}
          menu={rowMenu(each)}
          workspaceStep={workspaceStep}
        />
      )}
    </MemoryRows>
  );

  return (
    <SettingsSection
      anchor={searchAnchorProps(SETTINGS_SEARCH_ROW.MEMORY)}
      frame={SETTINGS_SECTION_FRAME.NONE}
    >
      <Stack gap={GAP.SECTION}>
        <Stack gap={GAP.CONTROL}>
          {scope.kind === MEMORY_SCOPE.MANAGER ? (
            <Inline justify={JUSTIFY.BETWEEN}>
              <Text variant={TEXT_VARIANT.CAPTION} tone={TEXT_TONE.MUTED}>
                {MANAGER_MEMORY_WORDS.CAPTION}
              </Text>
              <Button variant={BUTTON_VARIANT.OUTLINE} icon={<PlusIcon />} onClick={editor.add}>
                {ADD_MEMORY}
              </Button>
            </Inline>
          ) : (
            <SettingsPageAction>
              <Button variant={BUTTON_VARIANT.PRIMARY} icon={<PlusIcon />} onClick={editor.add}>
                {ADD_MEMORY}
              </Button>
            </SettingsPageAction>
          )}
          <SearchLine>
            <SearchField
              label={MEMORY_PAGE_WORDS.SEARCH}
              placeholder="Search memories"
              value={query}
              onChange={setQuery}
              onClear={() => setQuery("")}
              onEscape={() => setQuery("")}
              {...(found.length === 0 ? {} : { tally: { count: listed.length } })}
            />
            <PeopleFilter
              field={MEMORY_KEEPER_FIELD}
              people={keepers}
              kept={kept}
              onKept={setKept}
            />
          </SearchLine>
          <PeopleFilterChips
            field={MEMORY_KEEPER_FIELD}
            people={keepersOf(all)}
            kept={kept}
            onKept={setKept}
          />
        </Stack>
        {listed.length === 0 ? (
          <NothingShown
            narrowed={narrowed.length === 0 && (found.length > 0 || kept.size > 0)}
            empty={
              scope.kind === MEMORY_SCOPE.MANAGER
                ? MANAGER_MEMORY_WORDS.EMPTY
                : MEMORY_PAGE_WORDS.EMPTY
            }
            onClear={clear}
          />
        ) : (
          <div id={regionId}>
            {pinnedRows.length === 0 ? (
              <SettingsSection>{rowsOf(otherRows, MEMORY_PAGE_WORDS.LIST)}</SettingsSection>
            ) : (
              <Stack gap={GAP.SECTION}>
                <SettingsSection
                  {...settingsSectionHead(SECTION.MEMORY_PINNED)}
                  caption={MEMORY_PINNED_CAPTION[scope.kind]}
                >
                  {rowsOf(pinnedRows, MEMORY_GROUP.PINNED)}
                </SettingsSection>
                {otherRows.length === 0 ? null : (
                  <SettingsSection {...settingsSectionHead(SECTION.MEMORY_OTHER)}>
                    {rowsOf(otherRows, MEMORY_GROUP.OTHER)}
                  </SettingsSection>
                )}
              </Stack>
            )}
          </div>
        )}
      </Stack>
      <div className={SELECTION_FOOT}>
        <SelectionBar count={chosen.length} acts={acts} onClear={unchoose} controls={regionId} />
      </div>
      <ConfirmDialog
        open
        confirm={forgetConfirm}
        question={forgetQuestion(asked, asked.length - forgettable.length, scope)}
      />
      {editor.card}
    </SettingsSection>
  );
}

export function MemorySection({
  signedIn,
  scope,
  workspace,
  readerId,
  workspacesFailed,
  onRetryWorkspaces,
}: {
  signedIn: boolean;
  scope: MemorySectionScope;
  workspace: Workspace | undefined;
  readerId: string | undefined;
  workspacesFailed: boolean;
  onRetryWorkspaces: (() => void) | undefined;
}): React.JSX.Element {
  const workspaceId = workspace?.id;
  const managerId = scope.kind === MEMORY_SCOPE.MANAGER ? scope.managerId : undefined;

  const { held, retry } = useTransportLiveRead(
    memoriesQuery(signedIn ? workspaceId : undefined, managerId),
  );

  const memories = heldValue(held);

  if (!signedIn) return <SettingsLine>{PAGE_LINE.SIGNED_OUT}</SettingsLine>;

  if (workspace === undefined) {
    return workspacesFailed ? (
      <ReadFailed
        line={PAGE_LINE.WORKSPACES_FAILED}
        surface={FAILURE_SURFACE.WORKSPACES_READ}
        error={undefined}
        onRetry={onRetryWorkspaces}
      />
    ) : (
      <MemoriesSkeleton label={READING_LABEL.WORKSPACES} />
    );
  }

  return memories !== undefined ? (
    <MemberDirectory workspace={workspace} readerId={readerId}>
      <ReplayPrivate>
        <MemoryList
          key={workspace.id}
          readerId={readerId}
          memories={memories}
          scope={scope}
          place={placeOf(workspace.id, scope)}
          workspaceStep={workspace.slug ?? workspace.id}
        />
      </ReplayPrivate>
    </MemberDirectory>
  ) : held.standing === HELD_STANDING.NEVER_FAILED ? (
    <ReadFailed
      line={PAGE_LINE.FAILED}
      surface={FAILURE_SURFACE.MEMORIES_READ}
      error={held}
      about={{ workspaceId: workspace.id }}
      onRetry={retry}
    />
  ) : (
    <MemoriesSkeleton label={READING_LABEL.MEMORY} />
  );
}
