import type { MemoriesFollowParams, MemorySaveAnswerView } from "@repo/features/agent-view";
import { LINK_DESTINATION } from "@repo/features/link-grammar";
import { markdownTree } from "@repo/features/markdown-tree";
import {
  ADD_MEMORY,
  forgetQuestion as forgetWords,
  MANAGER_MEMORY_WORDS,
  MEMORY_ACT,
  MEMORY_EDITOR_WORDS,
  MEMORY_PAGE_WORDS,
  MEMORY_SAVED_WORDS,
  MEMORY_SCOPE,
  MEMORY_UNRECALLED_WORDS,
  MEMORY_VIEW,
  MEMORY_VIEW_CAPTION,
  MEMORY_VIEW_EMPTY,
  MEMORY_VIEW_WORDS,
  MEMORY_VIEWS,
  type MemoryView,
  memoriesInView,
  memorySaveRefusal,
  recallsText,
  selectAllWords,
} from "@repo/features/memory-settings-words";
import { MEMORY_BOUNDS, type MemorySummary } from "@repo/features/memory-wire";
import { encodeMention, MENTION_KIND, type Mention } from "@repo/features/mention-link";
import { formatCount } from "@repo/features/number-format";
import { matchesTokens, searchTokens } from "@repo/features/search-tokens";
import { FAILURE_SURFACE } from "@repo/features/shown-failure";
import {
  countWords,
  readFailedWords,
  readingWords,
  SIGNED_OUT_WORDS,
  TERM,
} from "@repo/features/words";
import type { Workspace } from "@repo/features/workspace-wire";
import { ACT_KIND } from "@repo/host/acts";
import { SETTINGS_SEARCH_ROW } from "@repo/settings/settings-anchors";
import { APP_COMMAND } from "@repo/settings/shortcuts";
import {
  BUTTON_VARIANT,
  Button,
  CHOICE_BAR_LOOK,
  Checkbox,
  ChoiceBar,
  CONFIRM_LOSS,
  type ComposerNote,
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
  SettingsLine,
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
  TIME_LOOK,
  Time,
  TrashIcon,
  useConfirmDialog,
} from "@repo/ui";
import { ACTOR_KIND, type Actor, DELETED_ACCOUNT_ACTOR, personActor } from "@repo/ui/actor-model";
import { GLYPH } from "@repo/ui/icons";
import { ReplayMask } from "@repo/ui/session-replay-marks";
import { ACTION_RESULT_STATUS, type ActionResult } from "@repo/wire";
import { mutationOptions, useIsMutating, useMutation, useQuery } from "@tanstack/react-query";
import { Predicate } from "effect";
import { type RefObject, useId, useMemo, useRef, useState } from "react";
import { actFailureWords, sendAct } from "../act.js";
import { actMutation } from "../act-mutations.js";
import { ActorLine, ActorRef } from "../actor-ref.js";
import { useAppCommand } from "../app-commands.js";
import { ANSWER_ACCEPTED, sameAnswer, useConfirmAct } from "../confirm-act.js";
import { useCopyToast } from "../copy-feedback.js";
import { EDITOR_ROOT_SELECTOR } from "../description-editor/contract.js";
import type { MenuAction } from "../desktop/action-menu.js";
import { confirmFailure } from "../failure-report.js";
import { memoriesQuery, memoriesRetryMutation } from "../live-reads.js";
import { MarkdownMessage } from "../markdown-message.js";
import { MemberDirectory, useMemberDirectory } from "../member-directory.js";
import { useHandedWords } from "../tasks/box-words.js";
import { linkChip } from "../tasks/mention-chip.js";
import { MessageBox, useMessageBox } from "../tasks/message-box.js";
import { useMentionDoors } from "../tasks/task-mentions.js";
import { useKnownNames } from "../tasks/use-known-names.js";
import { useOpenPlace } from "../tasks/use-open-link.js";
import { useHeldThroughExit } from "../use-held-through-exit.js";
import { rejectedWith, useInstantWorkspaceWrites, useRefusalToast } from "./instant-writes.js";
import { ReadFailed } from "./marks.js";
import { MenuRow } from "./menu-row.js";
import {
  type FilterPerson,
  FORMER_PEOPLE_KEY,
  filterPeople,
  PeopleFilter,
  PeopleFilterChips,
  toggled,
} from "./people-filter.js";

/**
 * memory-page.tsx -- Settings › Memory: the facts and conventions the workspace's coding agents kept, listed a row each under views for reading, reviewing, and pruning them, edited and added in place, and forgotten one at a time or several at once.
 *
 * A coding agent keeps a memory as it works without asking, and corrects one
 * in place when its developer says otherwise. They are the workspace's: every
 * member's agents in it recall them, and nothing crosses into another
 * workspace. The page draws them as the host holds them, followed live on
 * the service (`LIVE_READ.MEMORIES`), so one an agent keeps, or another
 * member forgets, draws while the page is open.
 *
 * At the top, a search over the words and their keeper's name
 * (`searchTokens`), lit where it landed, the Tasks page's Filter, its glyph
 * alone with a dot while it keeps anything, whose one field is Saved by,
 * each keeper with their face and how many they kept, and everyone who left
 * the workspace as one, and Add memory. A chip under the search says each
 * keeper kept, its × lifting it, beside a Clear. Under them, the views
 * (`MEMORY_VIEW`), a segmented bar, each counting what the search and the
 * filter leave in it: All, the memories agents recalled most in the last
 * thirty days first, then the most recently kept or corrected; New, those
 * kept in the last week, the newest first, for a member to read over while
 * a wrong one is still young; and Unused, those no agent recalled in the
 * window though kept before it opened, the longest out of use first, with
 * Select all at the bar's end to choose them all to prune. A caption under
 * the bar says what the view lists.
 *
 * The memories stand in a Settings card, a row each (`MenuRow`), as
 * Always allowed's commands do, at Settings' own measure. A row: the box it
 * is chosen by; its words whole, drawn as the notes are since a memory is
 * Markdown (`pnpm db:generate` in backticks) and runs to a few lines at
 * most (`MEMORY_BOUNDS.MAX_CHARS`); under
 * them, "Saved 2h ago by" whose they are, "from" the agent that saved them,
 * as that agent's mention chip, wearing its harness's mark, whose press
 * opens the agent's transcript at the line that kept it, or the task's chip
 * where the window cannot name the agent; and on its first line
 * (`SETTINGS_ROW_ALIGN.FIRST_LINE`), how often agents were handed it in the
 * window over when last, or never, and its ⋯. A row opens nothing. Its ⋯,
 * a right-click on it, and the menu key offer Edit, Copy text, and Delete
 * to a reader who may change it: its words are theirs, or they own or
 * administer the workspace. To any other reader Edit stands nowhere and
 * Delete stands unavailable, saying who may.
 *
 * Edit and Add memory open New task's card over the window (`Dialog`'s
 * composer size), headed Edit memory or New memory, holding the agent's
 * box (`MessageBox`), its words, dictation, and round send, which saves;
 * ⌘↩ saves, and Esc or a press outside puts the card away. Either saves
 * through the one save act (`ACT_KIND.MEMORIES_SAVE`), an edit naming the
 * memory it replaces, which the host draws over the list the moment it is
 * sent. The card stands until the service takes the words, held while the
 * save is out, and says under them why it refused; an edit whose memory is
 * deleted meanwhile goes with it, and the answer that follows opens nothing
 * again.
 *
 * Memories are chosen together by their boxes. A bar floating at the page's
 * foot then forgets or copies them all, and a chosen row's ⋯ and right-click
 * offer the bar's acts under how many it acts on. Delete, of one or of
 * several, asks once first, in red, as the Inbox's Resolve does, since no
 * memory comes back once forgotten. Each is gone from the list the moment
 * it is sent, and back only where the service refused it; several are
 * forgotten one after another, the first refusal stopping the rest, and the
 * memories the reader may not forget are left chosen and said so. A memory
 * is members' own words about their work, so the list stands under the
 * mask mark, which Settings' own unmask would otherwise leave readable.
 *
 * A Manager's Settings lists its own memories with the same section, by its
 * scope (`MEMORY_SCOPE.MANAGER`): the memories only that Manager recalls,
 * read, kept, and forgotten under its id, so a memory added there is kept
 * for it alone, which a caption over the list says.
 */

/** Whose memories a Memory section lists: the workspace's own, or one Manager's alone. */
export type MemorySectionScope =
  | { readonly kind: typeof MEMORY_SCOPE.WORKSPACE }
  | { readonly kind: typeof MEMORY_SCOPE.MANAGER; readonly managerId: string };

/** The workspace's own memories, as Settings › Memory lists them. */
export const WORKSPACE_MEMORY_SCOPE: MemorySectionScope = { kind: MEMORY_SCOPE.WORKSPACE };

/** What the page says while it cannot read or write, and with no account. */
const PAGE_LINE = {
  FAILED: MEMORY_PAGE_WORDS.FAILED,
  WORKSPACES_FAILED: readFailedWords("your workspaces"),
  SIGNED_OUT: SIGNED_OUT_WORDS,
  FORGET_FAILED: MEMORY_PAGE_WORDS.FORGET_FAILED,
  NO_MATCH: MEMORY_PAGE_WORDS.NO_MATCH,
  CLEAR: "Clear search and filter",
} as const;

/** The Filter's one field. */
const KEPT_BY = "Saved by";

/** What the views are called to a reader. */
const VIEWS_LABEL = "Views";

/** A memory's row as it stands while the memories are read: its words, who saved them under, its recalls, and its ⋯, led by its box. */
const MEMORY_ROW_SKELETON: SettingsRowSkeletonLayout = {
  described: true,
  controls: [],
  end: [SETTINGS_SKELETON_CONTROL.MORE],
  mark: "16px",
};

/** How many rows stand while the memories are read. */
const SKELETON_ROWS = [MEMORY_ROW_SKELETON, MEMORY_ROW_SKELETON, MEMORY_ROW_SKELETON] as const;

/** What the skeletons say to a reader who cannot see them. */
const READING_LABEL = {
  MEMORY: MEMORY_PAGE_WORDS.READING,
  WORKSPACES: readingWords("your workspaces"),
} as const;

/** Where the selection bar floats: at the foot of the page, over the rows, as the Tasks list's does. */
const SELECTION_FOOT =
  "memory-selection pointer-events-none sticky bottom-ui-16 z-4 flex justify-center *:pointer-events-auto";

/** A Markdown node, as far as its words go: the words it holds itself, and what it holds. */
interface WordsNode {
  readonly value?: unknown;
  readonly children?: readonly object[];
}

/** The words a node holds, its marks left out: what a row's press is named by, so a reader hears no backticks. */
function wordsIn(node: WordsNode): string {
  if (Predicate.isString(node.value)) return node.value;

  return (node.children ?? []).map((child) => wordsIn(child)).join("");
}

/** A memory's words as plain text, its paragraphs and items a space apart rather than run together. */
function plainWords(text: string): string {
  return markdownTree(text)
    .children.map((block) => wordsIn({ children: [block] }))
    .join(" ");
}

/** Whom the Kept by filter files a memory under: its keeper, or everyone who left as one. */
function keeperKey(memory: MemorySummary, actor: Actor): string {
  if (memory.keptBy === null || actor.kind !== ACTOR_KIND.PERSON) return FORMER_PEOPLE_KEY;

  return memory.keptBy.userId;
}

/** Who may delete a memory, as its unavailable Delete says it. */
function forgetterOf(memory: MemorySummary, actor: Actor): string {
  if (actor.kind === ACTOR_KIND.PERSON && actor.you) return "You: its words are yours";

  if (memory.forgettable) return "You, as an owner or admin of the workspace";
  const keeper = actor.kind === ACTOR_KIND.PERSON ? actor.name : undefined;

  return keeper === undefined
    ? "Only an owner or an admin"
    : `Only ${keeper}, or an owner or admin`;
}

/**
 * Where a memory's words came from, as its chip draws it: the agent and the
 * line that kept them, the agent's task, none for a Manager, which works on
 * none, and the mention the chip is, with the name it wears.
 */
interface ShownSource {
  readonly agentId: string;
  readonly messageId: string | null;
  readonly taskId: string | undefined;
  readonly mention: Mention;
  readonly name: string;
}

/** One memory with whose words it holds, as the members the panel reads name them, and where it came from as its chip draws it. */
interface ShownMemory {
  readonly memory: MemorySummary;
  readonly actor: Actor;
  readonly keeper: string;
  /** Where its words came from; none where the reader is told of no source. */
  readonly source: ShownSource | undefined;
}

/**
 * Where a memory's words came from, as its chip draws it: the agent, by
 * the name the window holds for it, or its task's where the window names
 * it not; or the Manager, which works on no task, by the window's name for
 * it or else the service's.
 */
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

/**
 * The agent a memory's words came from, as that agent's mention chip,
 * wearing its harness's mark, whose press opens its transcript at the line
 * that kept them where one did, and its tab otherwise; the task's chip where
 * the window cannot name the agent, opening the same line.
 */
function SourceChip({
  source,
  workspaceStep,
}: {
  source: ShownSource;
  /** The step the workspace's links name it by: its slug, or its id where none traveled. */
  workspaceStep: string;
}): React.JSX.Element | null {
  const { agentId, messageId, taskId, mention, name } = source;
  const doors = useMentionDoors();
  const openPlace = useOpenPlace();

  const opened = useMemo(() => {
    if (messageId === null || openPlace === undefined) return doors;

    // Note that a Manager's line is opened by its agent alone, since it works on no task.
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

/** A memory's recalls, as its row's end says them on its first lines: how many in the window, then when last, or never. */
function MemoryUse({ memory }: { memory: MemorySummary }): React.JSX.Element {
  const { recalls30d, lastRecalledAt } = memory;

  if (lastRecalledAt === null) {
    return <SettingsRowValue>{MEMORY_UNRECALLED_WORDS.NEVER}</SettingsRowValue>;
  }

  // Note that a memory recalled before the window and not since counts none in it, and its second line still says when last.
  return (
    <SettingsRowValue>
      {recalls30d === 0 ? MEMORY_UNRECALLED_WORDS.NONE : recallsText(recalls30d)}
      <Text as={TEXT_ELEMENT.DIV} variant={TEXT_VARIANT.CAPTION} tone={TEXT_TONE.MUTED}>
        {MEMORY_UNRECALLED_WORDS.LAST}{" "}
        <Time at={lastRecalledAt} look={TIME_LOOK.AGO} hint={false} />
      </Text>
    </SettingsRowValue>
  );
}

/** Who saved a memory and when, as Always allowed says who added a command: "Saved 2h ago by" its keeper, "from" the agent it came from, or "via" the Manager, on no task, that kept it for them. */
function SavedLine({
  shown,
  workspaceStep,
}: {
  shown: ShownMemory;
  workspaceStep: string;
}): React.JSX.Element {
  const { memory, actor, source } = shown;

  return (
    // Note that whom and whence are parts of their own, so a narrow row wraps between them rather than cutting a name.
    <SettingsRowStateLine state={SETTINGS_ROW_STATE.PLAIN} block wrap>
      <ActorLine>
        {`${MEMORY_SAVED_WORDS.SAVED} `}
        <Time at={memory.updatedAt} look={TIME_LOOK.AGO} />
        {` ${MEMORY_SAVED_WORDS.BY} `}
        <ActorRef actor={actor} />
      </ActorLine>
      {source === undefined ? null : (
        <ActorLine>
          {/* Note that the space between the parts leads this one's words, since a flex line drops a run of spaces standing alone. */}
          {` ${source.taskId === undefined ? MEMORY_SAVED_WORDS.VIA : MEMORY_SAVED_WORDS.FROM} `}
          <SourceChip source={source} workspaceStep={workspaceStep} />
        </ActorLine>
      )}
    </SettingsRowStateLine>
  );
}

/**
 * One memory's row, a Settings row as Always allowed's commands are: the
 * box it is chosen by, its words held to two lines, who saved them when
 * and from which agent under them, and its recalls and ⋯ on its first line.
 */
function MemoryRow({
  shown,
  found,
  chosen,
  onChoose,
  menu,
  workspaceStep,
}: {
  shown: ShownMemory;
  /** The words the search asks for, lit where they landed. */
  found: readonly string[];
  chosen: boolean;
  onChoose: () => void;
  menu: MemoryMenu;
  /** The step the workspace's links name it by, which a memory's source is written under. */
  workspaceStep: string;
}): React.JSX.Element {
  const { memory } = shown;
  const words = plainWords(memory.text);

  return (
    <MenuRow
      thing="Memory"
      actions={menu.actions}
      {...(menu.heading === undefined ? undefined : { heading: menu.heading })}
      row={{
        leading: <Checkbox label={`Select: ${words}`} checked={chosen} onChange={onChoose} />,
        label: <MemoryWords text={memory.text} found={found} />,
        description: <SavedLine shown={shown} workspaceStep={workspaceStep} />,
        control: <MemoryUse memory={memory} />,
        controls: SETTINGS_ROW_CONTROLS.BESIDE,
        align: SETTINGS_ROW_ALIGN.FIRST_LINE,
      }}
    />
  );
}

/** The memories while they are read: a card of rows shaped as a memory's, under a label a reader hears. */
function MemoriesSkeleton({ label }: { label: string }): React.JSX.Element {
  return (
    <SettingsSection>
      <SettingsRowsSkeleton label={label} rows={SKELETON_ROWS} />
    </SettingsSection>
  );
}

/** What a row chosen among several acts on: how many, and the bar's acts. */
interface ChosenMemories {
  readonly count: number;
  readonly acts: readonly SelectionAct[];
}

/** A row's menu: its acts in groups, and the line over them saying what they act on where the row's words do not. */
interface MemoryMenu {
  readonly actions: readonly (readonly MenuAction[])[];
  readonly heading: string | undefined;
}

/** A memory's own acts, in its ⋯ and its right-click: Edit and Copy text, then Delete. */
function memoryMenu(
  shown: ShownMemory,
  locked: boolean,
  doors: {
    readonly onEdit: () => void;
    readonly onCopy: () => void;
    readonly onForget: () => void;
  },
): readonly (readonly MenuAction[])[] {
  const { memory, actor } = shown;

  return [
    [
      // Note that Edit stands only where the reader may change the memory's words, who may also delete it, as `forgettable` says.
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
        disabled: !memory.forgettable || locked,
        detail: memory.forgettable ? undefined : forgetterOf(memory, actor),
        // Note that the detail names who may forget it, which masks the item's words with it.
        replayMasked: !memory.forgettable,
        onSelect: doors.onForget,
      },
    ],
  ];
}

/** A row's menu: the memory's own acts, or the bar's under how many where it stands chosen among several, what loses something last. */
function rowMenuOf(
  chosen: ChosenMemories | undefined,
  own: readonly (readonly MenuAction[])[],
): MemoryMenu {
  if (chosen === undefined) return { actions: own, heading: undefined };

  // Note that every act the bar offers here does its act rather than dropping a menu of choices.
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

/** The keepers of `listed` the Saved by filter offers. */
function keepersOf(listed: readonly ShownMemory[]): readonly FilterPerson[] {
  return filterPeople(
    listed.map(({ memory, actor }) => ({ key: keeperKey(memory, actor), actor })),
  );
}

/** Where `scope`'s memories are read, kept, and forgotten: the workspace, and the Manager where it names one. */
function placeOf(workspaceId: string, scope: MemorySectionScope): MemoriesFollowParams {
  return scope.kind === MEMORY_SCOPE.MANAGER
    ? { workspaceId, managerId: scope.managerId }
    : { workspaceId };
}

/** What Delete asks, of one memory or of several of `scope`, and what it says of those the reader may not delete. */
function forgetQuestion(asked: readonly MemorySummary[], left: number, scope: MemorySectionScope) {
  return {
    ...forgetWords(asked.length, left, scope.kind),
    loss: CONFIRM_LOSS.IRREVERSIBLE,
    replayUnmasked: true,
  };
}

/** What the list says where it holds nothing: a search or the filter that leaves nothing, or a view, or a workspace, that holds nothing yet. */
function NothingShown({
  narrowed,
  empty,
  onClear,
}: {
  narrowed: boolean;
  /** What the list says where nothing narrows it. */
  empty: string;
  onClear: () => void;
}): React.JSX.Element {
  if (narrowed) {
    return (
      <EmptyState
        icon={<SearchIcon />}
        title={PAGE_LINE.NO_MATCH}
        action={{ label: PAGE_LINE.CLEAR, onClick: onClear }}
        replayUnmasked
      />
    );
  }

  return <SettingsLine>{empty}</SettingsLine>;
}

/**
 * Memories forgotten in `place`, as Forget's question holds its own
 * mutation over them: one after another through the port, each sent once
 * the one before answered, the first refusal stopping the rest. Note that
 * the host draws a forget gone the moment it is asked and keeps it gone
 * until the read carries it, so the answer only says whether it was taken.
 * Under Instant surfaces (`atOnce`) every forget is laid at once, the
 * question going as it is pressed, and the answer is the first refusal
 * among them, each refused memory coming back on its own.
 */
function memoriesForgetMutation(place: MemoriesFollowParams, atOnce: boolean) {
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

      return atOnce
        ? Promise.all(ids.map((id) => forgetOne(id))).then(
            (answers) =>
              answers.find((each) => each.status !== ACTION_RESULT_STATUS.ACCEPTED) ??
              ANSWER_ACCEPTED,
          )
        : ids.reduce<Promise<ActionResult>>(
            (before, id) =>
              before.then((result) =>
                result.status !== ACTION_RESULT_STATUS.ACCEPTED ? result : forgetOne(id),
              ),
            Promise.resolve(ANSWER_ACCEPTED),
          );
    },
  });
}

/** A save's answer as the editor's act reads it: taken, or refused in the service's own words. */
function saveAnswered(answer: MemorySaveAnswerView): ActionResult {
  const refusal = memorySaveRefusal(answer);

  return refusal === undefined
    ? ANSWER_ACCEPTED
    : { status: ACTION_RESULT_STATUS.REJECTED, reason: refusal };
}

/** A memory's words as its row draws them, whole: lit where the search landed. */
function MemoryWords({
  text,
  found,
}: {
  text: string;
  /** The words the search asks for, lit where they landed. */
  found: readonly string[];
}): React.JSX.Element {
  // Note that a memory's words stand inside its row, so they stay words going nowhere, links among them.
  return <MarkdownMessage words={text} className="memory-text" found={found} link={null} />;
}

/** The words the card is writing, which memory they replace, and what the service last said of them. */
interface Editing {
  /** The memory whose words are edited; none for a new one's draft. */
  readonly replaces: MemorySummary | undefined;
  readonly text: string;
  /** Why the service refused the last save, said under the field; none while it refused none. */
  readonly refusal: ComposerNote | undefined;
  /** Which opening of the card this is, which a save's answer must still find standing to act on. */
  readonly opening: number;
}

/** The words field, the editor's own root, which the card hands focus to. */
const FIELD_SELECTOR = EDITOR_ROOT_SELECTOR;

/** The dialog's own card, which holds focus while the field has not landed. */
const CARD_SELECTOR = '[aria-modal="true"]';

/**
 * The card a memory's words are written in: a card over the
 * window, its head naming what it does, over the
 * agent's box (`MessageBox` as `agent-composer.tsx` draws it), its words,
 * dictation, and round send, which saves. ⌘↩ saves, since a bare Return
 * writes a line; Esc in the words and a press outside put it away, which a
 * save out holds back, as the card is held. The service's refusal stands
 * under the words. Note that the field is the editor the box mounts once
 * its bundle has landed, so the card hands focus to it by where it stands,
 * as New task's does.
 */
function MemoryCard({
  open,
  editing,
  busy,
  onChange,
  onSave,
  onDismiss,
  onExited,
}: {
  /** Whether the card stands; falling, it fades out, then tells its owner it is gone. */
  open: boolean;
  editing: Editing;
  /** Whether a save is out, which holds the card. */
  busy: boolean;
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
    // Note that the words' Escape goes through the dialog, so a save out holds it back as it holds the card's own.
    onLeave: () => dialog.current?.dismiss(),
    enterWrites: true,
    takesFiles: false,
    focusedByOwner: true,
    held: busy,
  });

  return (
    <Dialog
      open={open}
      size={DIALOG_SIZE.COMPOSER}
      labelledBy={titleId}
      ref={dialog}
      busy={busy}
      initialFocus={field}
      replayUnmasked
      onDismiss={onDismiss}
      onExited={onExited}
    >
      <div className="memory-card flex min-h-0 flex-col gap-block-gap" ref={body}>
        <Text variant={TEXT_VARIANT.DIALOG} as={TEXT_ELEMENT.H2} id={titleId}>
          {title}
        </Text>
        {/* Note that a memory is a member's own words, kept out of a screen recording as the table's are. */}
        <ReplayMask>
          <MessageBox
            box={box}
            className="memory-field"
            send={{
              label: MEMORY_EDITOR_WORDS.SAVE,
              empty: editing.text.trim() === "",
              held: busy,
            }}
            notes={[editing.refusal]}
          />
        </ReplayMask>
      </div>
    </Dialog>
  );
}

/** A refused save as the card says it under its words, reported once on its surface. */
function refusalNote(result: ActionResult): ComposerNote | undefined {
  if (result.status !== ACTION_RESULT_STATUS.REJECTED) return undefined;

  return { words: result.reason, failure: confirmFailure(FAILURE_SURFACE.MEMORY_SAVE)(result) };
}

/**
 * The card a memory's words are edited in, or a new one's written in, and
 * its save through the one save act, naming the memory it replaces where it
 * edits one. The card stands until the service takes the words, and says
 * under them why it refused while they stay written; nothing puts it away,
 * and no other Edit or Add opens over it, while a save is out. An edit goes
 * with its memory: one deleted meanwhile puts the card away, and the answer
 * that follows finds no opening of its own standing, so it opens nothing
 * again. Under Instant surfaces the card goes as Save is pressed, the host
 * drawing the words at once, and a refusal is said in a toast.
 */
function useMemoryEditor(place: MemoriesFollowParams, kept: ReadonlySet<string>) {
  const [editing, setEditing] = useState<Editing | undefined>(undefined);
  const [openings, setOpenings] = useState(0);
  const instant = useInstantWorkspaceWrites(place.workspaceId);
  const refusalToast = useRefusalToast(FAILURE_SURFACE.MEMORY_SAVE);
  const { mutateAsync: saveAtOnce } = useMutation(actMutation(ACT_KIND.MEMORIES_SAVE));

  const saving = useMutation({
    mutationKey: [ACT_KIND.MEMORIES_SAVE, place.workspaceId, place.managerId],
    mutationFn: (save: { readonly text: string; readonly replaces: string | undefined }) =>
      sendAct(ACT_KIND.MEMORIES_SAVE, {
        ...place,
        text: save.text,
        ...(save.replaces !== undefined && { replaces: save.replaces }),
      }),
  });

  if (editing?.replaces !== undefined && !kept.has(editing.replaces.id)) setEditing(undefined);

  const open = (memory: MemorySummary | undefined) => {
    // Note that a save out keeps its card, so its answer, or its refusal, still finds it.
    if (saving.isPending) return;
    const opening = openings + 1;
    setOpenings(opening);
    setEditing({ replaces: memory, text: memory?.text ?? "", refusal: undefined, opening });
  };

  const save = () => {
    if (editing === undefined || saving.isPending) return;
    const words = editing.text.trim();

    if (words === "" || editing.text.length > MEMORY_BOUNDS.MAX_CHARS) return;

    // Note that an edit that changed nothing puts the card away with nothing to send.
    if (words === editing.replaces?.text) {
      setEditing(undefined);

      return;
    }

    const { opening } = editing;

    // Note that the host draws the words over the memory as they are asked, so the card goes at once, its save sent apart from the card's own mutation so nothing holds it busy, and a refusal, the old words back, is said in a toast.
    if (instant) {
      setEditing(undefined);
      void saveAtOnce({
        ...place,
        text: words,
        ...(editing.replaces !== undefined && { replaces: editing.replaces.id }),
      })
        .then(saveAnswered, (cause: unknown) => rejectedWith(actFailureWords(cause)))
        .then(refusalToast);

      return;
    }

    void saving
      .mutateAsync({ text: words, replaces: editing.replaces?.id })
      .then(saveAnswered, (cause: unknown): ActionResult => {
        return { status: ACTION_RESULT_STATUS.REJECTED, reason: actFailureWords(cause) };
      })
      .then((result) => {
        const refusal = refusalNote(result);
        setEditing((was) => {
          if (was?.opening !== opening) return was;

          return refusal === undefined ? undefined : { ...was, refusal };
        });
      });
  };

  // The card is drawn through its fade, on the words it last held.
  const { held, onExited } = useHeldThroughExit(editing);

  const card =
    held === undefined ? null : (
      <MemoryCard
        // Note that each opening is a card of its own, so its words open afresh.
        key={held.opening}
        open={editing !== undefined}
        editing={held}
        busy={saving.isPending}
        onChange={(text) => setEditing((was) => (was === undefined ? was : { ...was, text }))}
        onSave={save}
        // Note that a save out holds the card until it answers, so its refusal has a card to stand under.
        onDismiss={() => {
          if (!saving.isPending) setEditing(undefined);
        }}
        onExited={onExited}
      />
    );

  return {
    /** The card, while it stands and through its fade. */
    card,
    edit: (memory: MemorySummary) => open(memory),
    add: () => open(undefined),
  };
}

/** The memories as read: the search, the filter, and Add memory, the views, the list, and the bar over what is chosen. */
function MemoryList({
  readerId,
  memories,
  scope,
  place,
  workspaceStep,
}: {
  /** The signed-in account, whose own memories read as You and Me. */
  readerId: string | undefined;
  memories: readonly MemorySummary[];
  scope: MemorySectionScope;
  /** Where the memories are kept, the workspace and the Manager where the scope names one, whose forgets every Forget waits out. */
  place: MemoriesFollowParams;
  /** The step the workspace's links name it by, which a memory's source is written under. */
  workspaceStep: string;
}): React.JSX.Element {
  const atOnce = useInstantWorkspaceWrites(place.workspaceId);
  const forgetRefusalToast = useRefusalToast(FAILURE_SURFACE.MEMORY_FORGET);
  const forgets = memoriesForgetMutation(place, atOnce);
  const forgettingAll = useMutation(forgets);
  const out = useIsMutating({ mutationKey: forgets.mutationKey }) > 0;
  // Note that a forget out locks every Forget in its workspace until it answers, but under Instant surfaces, where the host has already drawn it gone and each forget is its own write.
  const forgetting = out && !atOnce;
  const { members, former } = useMemberDirectory();
  const agents = useKnownNames().agents;
  const copy = useCopyToast();
  const regionId = useId();
  const panelId = useId();

  const tabIds = {
    [MEMORY_VIEW.ALL]: useId(),
    [MEMORY_VIEW.NEW]: useId(),
    [MEMORY_VIEW.UNUSED]: useId(),
  };

  const [view, setView] = useState<MemoryView>(MEMORY_VIEW.ALL);
  const [query, setQuery] = useState("");
  const [kept, setKept] = useState<ReadonlySet<string>>(new Set());
  const [selected, setSelected] = useState<ReadonlySet<string>>(new Set());
  const [asked, setAsked] = useState<readonly MemorySummary[]>([]);
  const found = searchTokens(query);
  const editor = useMemoryEditor(place, new Set(memories.map((memory) => memory.id)));

  const all = memories.map((memory): ShownMemory => {
    // Note that the service names a memory's keeper as nobody only once their account is deleted.
    const actor =
      memory.keptBy === null
        ? DELETED_ACCOUNT_ACTOR
        : personActor(memory.keptBy, members, readerId, former);

    const keeper = memory.keptBy?.name ?? "";

    return { memory, actor, keeper, source: shownSourceOf(memory, agents) };
  });

  const searched = all.filter((each) => matchesTokens([each.memory.text, each.keeper], found));

  const narrowed = searched.filter(
    (each) => kept.size === 0 || kept.has(keeperKey(each.memory, each.actor)),
  );

  // Note that the views split what the search and the filter leave, so each one's count says what pressing it shows.
  const byId = new Map(narrowed.map((each) => [each.memory.id, each]));
  const now = Date.now();

  const inView = (each: MemoryView) =>
    memoriesInView(
      narrowed.map(({ memory }) => memory),
      each,
      now,
    ).flatMap((memory) => byId.get(memory.id) ?? []);

  const listed = inView(view);

  // Note that a memory no longer drawn leaves the selection for good, as a task does, so one a search hid is not chosen again unasked.
  const drawn = new Set(listed.map((each) => each.memory.id));
  const standing: ReadonlySet<string> = new Set([...selected].filter((id) => drawn.has(id)));

  if (standing.size !== selected.size) setSelected(standing);
  const chosen = listed.filter((each) => standing.has(each.memory.id)).map((each) => each.memory);
  const unchoose = () => setSelected(new Set());
  // Escape chooses none wherever the keyboard stands, while any is chosen and nothing nearer takes it (`window-escape.ts`).
  useAppCommand(APP_COMMAND.CLEAR_SELECTION, chosen.length > 0 ? unchoose : undefined);
  const forgettable = asked.filter((memory) => memory.forgettable);

  const forgetConfirmAct = useConfirmAct(
    forgettingAll,
    {
      send: () => forgettingAll.mutateAsync(forgettable.map((memory) => memory.id)),
      answered: sameAnswer,
    },
    { on: atOnce, answered: (sent) => sent ?? ANSWER_ACCEPTED, said: forgetRefusalToast },
  );

  const forgetConfirm = useConfirmDialog(
    { subject: asked.length > 0, surfaceOpen: true },
    forgetConfirmAct,
    confirmFailure(FAILURE_SURFACE.MEMORY_FORGET),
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
    ...(chosen.some((memory) => memory.forgettable) && !forgetting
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

  const viewItems = MEMORY_VIEWS.map((each) => ({
    value: each,
    label: MEMORY_VIEW_WORDS[each],
    count: formatCount(inView(each).length),
  }));

  const keepers = keepersOf(searched);

  const rowMenu = (row: ShownMemory): MemoryMenu => {
    const { memory } = row;

    return rowMenuOf(
      several !== undefined && standing.has(memory.id) ? several : undefined,
      memoryMenu(row, forgetting, {
        onEdit: () => editor.edit(memory),
        onCopy: () => copyAll([memory]),
        onForget: () => askForget([memory]),
      }),
    );
  };

  return (
    <SettingsSection anchor={SETTINGS_SEARCH_ROW.MEMORY} frame={SETTINGS_SECTION_FRAME.NONE}>
      <Stack gap={GAP.SECTION}>
        <Stack gap={GAP.CONTROL}>
          <Inline justify={scope.kind === MEMORY_SCOPE.MANAGER ? JUSTIFY.BETWEEN : JUSTIFY.END}>
            {scope.kind === MEMORY_SCOPE.MANAGER ? (
              <Text variant={TEXT_VARIANT.CAPTION} tone={TEXT_TONE.MUTED}>
                {MANAGER_MEMORY_WORDS.CAPTION}
              </Text>
            ) : null}
            <Button variant={BUTTON_VARIANT.OUTLINE} icon={<PlusIcon />} onClick={editor.add}>
              {ADD_MEMORY}
            </Button>
          </Inline>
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
            <PeopleFilter field={KEPT_BY} people={keepers} kept={kept} onKept={setKept} />
          </SearchLine>
          <PeopleFilterChips field={KEPT_BY} people={keepersOf(all)} kept={kept} onKept={setKept} />
          {memories.length === 0 ? null : (
            <Inline justify={JUSTIFY.BETWEEN}>
              <ChoiceBar
                label={VIEWS_LABEL}
                items={viewItems}
                value={view}
                look={CHOICE_BAR_LOOK.SEGMENTED}
                panels={(each) => ({ tab: tabIds[each], panel: panelId })}
                onChange={setView}
              />
              {view === MEMORY_VIEW.UNUSED && listed.length > 1 ? (
                <Button
                  variant={BUTTON_VARIANT.OUTLINE}
                  onClick={() => setSelected(new Set(listed.map((each) => each.memory.id)))}
                >
                  {selectAllWords(listed.length)}
                </Button>
              ) : null}
            </Inline>
          )}
          {listed.length === 0 ? null : (
            <Text variant={TEXT_VARIANT.CAPTION} tone={TEXT_TONE.MUTED}>
              {MEMORY_VIEW_CAPTION[view]}
            </Text>
          )}
        </Stack>
        <div id={panelId} role="tabpanel" aria-labelledby={tabIds[view]}>
          {listed.length === 0 ? (
            <NothingShown
              // Note that a view the search and the filter leave empty while another holds their matches says so as the view, not as a search that missed.
              narrowed={narrowed.length === 0 && (found.length > 0 || kept.size > 0)}
              empty={
                memories.length > 0
                  ? MEMORY_VIEW_EMPTY[view]
                  : scope.kind === MEMORY_SCOPE.MANAGER
                    ? MANAGER_MEMORY_WORDS.EMPTY
                    : MEMORY_VIEW_EMPTY[MEMORY_VIEW.ALL]
              }
              onClear={clear}
            />
          ) : (
            <div id={regionId}>
              <SettingsSection>
                {listed.map((each) => (
                  <MemoryRow
                    key={each.memory.id}
                    shown={each}
                    found={found}
                    chosen={standing.has(each.memory.id)}
                    onChoose={() => setSelected(toggled(standing, each.memory.id))}
                    menu={rowMenu(each)}
                    workspaceStep={workspaceStep}
                  />
                ))}
              </SettingsSection>
            </div>
          )}
        </div>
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
  /** Whose memories it lists: the workspace's own, or one Manager's alone in it. */
  scope: MemorySectionScope;
  /** The workspace Settings shows, whose memories the page reads; absent before the workspaces are read. */
  workspace: Workspace | undefined;
  /** The signed-in account, whose own memories read as You. */
  readerId: string | undefined;
  /** Whether the read the workspaces arrive with failed, so no workspace will arrive until it is asked again. */
  workspacesFailed: boolean;
  /** Asks for the workspaces again. */
  onRetryWorkspaces: (() => void) | undefined;
}): React.JSX.Element {
  const workspaceId = workspace?.id;
  // The memories as the host holds them, followed live while the page shows them, so a memory an agent keeps meanwhile draws as it lands.
  const managerId = scope.kind === MEMORY_SCOPE.MANAGER ? scope.managerId : undefined;
  const memories = useQuery(memoriesQuery(signedIn ? workspaceId : undefined, managerId));
  const retryMemories = useMutation(memoriesRetryMutation());

  if (!signedIn) return <SettingsLine>{PAGE_LINE.SIGNED_OUT}</SettingsLine>;

  // Note that no workspace is a read not answered yet or one that failed, never a workspace-less account, which holds its own.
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

  return memories.data !== undefined ? (
    // Note that the keepers are read in the workspace Settings shows, which may not be the one the window's tasks stand in.
    <MemberDirectory workspace={workspace} readerId={readerId}>
      <ReplayMask>
        {/* Note that the list is drawn anew for each workspace, so a draft, an edit, a search, or a choice never carries into another. */}
        <MemoryList
          key={workspace.id}
          readerId={readerId}
          memories={memories.data}
          scope={scope}
          place={placeOf(workspace.id, scope)}
          workspaceStep={workspace.slug ?? workspace.id}
        />
      </ReplayMask>
    </MemberDirectory>
  ) : memories.isError ? (
    <ReadFailed
      line={PAGE_LINE.FAILED}
      surface={FAILURE_SURFACE.MEMORIES_READ}
      error={memories.error}
      about={{ workspaceId: workspace.id }}
      onRetry={() => retryMemories.mutate(placeOf(workspace.id, scope))}
    />
  ) : (
    <MemoriesSkeleton label={READING_LABEL.MEMORY} />
  );
}
