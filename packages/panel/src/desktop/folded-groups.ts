import {
  INBOX_RUNS,
  INBOX_SHOW,
  INBOX_WHOSE,
  type InboxRun,
  type InboxShow,
  type InboxWhose,
  MINE,
} from "@repo/features/inbox-list-model";
import {
  openedTasksToggled,
  VIEW_CHOICE_KEY,
  type ViewChoiceKey,
  type ViewChoiceValue,
} from "@repo/features/view-choice-wire";
import { Schema } from "effect";
import { useCallback, useMemo } from "react";
import { useSteadyDoor } from "../steady-door.js";
import { selectFixtureStaged, useAppStateSlice } from "../use-app-state.js";
import { type KeptKey, keptKey, useKept, useKeptLeaving } from "../use-kept.js";
import {
  type AccountChoice,
  type DeviceFold,
  useAccountChoice,
  useDeviceFold,
} from "../view-choices.js";

const STORAGE_KEY = {
  GROUPS: "app.sidebarFoldedGroups",
  PINNED: "app.sidebarPinnedFolded",
  FOLLOWING: "app.sidebarFollowingFolded",
  TASKS: "app.sidebarTasksFolded",
  MANAGERS: "app.sidebarManagersFolded",
  SECTIONS: "app.sidebarFoldedSections",
  OPENED_TASKS: "app.sidebarOpenedTasks",
  INBOX_SHOW: "app.inboxShow",
  INBOX_WHOSE: "app.inboxWhose",
  INBOX_PINNED_FIRST: "app.inboxPinnedFirst",
  INBOX_FOLDED_RUNS: "app.inboxFoldedRuns",
  INBOX_LIST_WIDTH: "app.inboxListWidth",
  RUNS_PANEL: "app.automationRunsPanel",
  FILE_TREE_WIDTH: "app.fileTreeWidth",
  PAGE_COMMENTS_WIDTH: "app.pageCommentsWidth",
} as const;

export const FILE_TREE_WIDTH = {
  MIN: 220,
  MAX: 480,
  DEFAULT: 264,
} as const;

export const PAGE_COMMENTS_WIDTH = {
  MIN: 280,
  MAX: 560,
  DEFAULT: 320,
} as const;

export const RUNS_PANEL_WIDTH = {
  MIN: 280,
  MAX: 560,
  DEFAULT: 340,
} as const;

export const INBOX_LIST_WIDTH = {
  MIN: 300,
  MAX: 440,
  DEFAULT: 320,
} as const;

const storedFolds = Schema.fromJsonString(Schema.Array(Schema.NullOr(Schema.String)));

const storedFlag = Schema.fromJsonString(Schema.Boolean);

const storedTasks = Schema.fromJsonString(Schema.Array(Schema.String));

const storedRuns = Schema.fromJsonString(Schema.Array(Schema.Literals(INBOX_RUNS)));

const storedWidth = Schema.fromJsonString(Schema.Finite);

const storedRunsPanel = Schema.fromJsonString(
  Schema.Struct({ width: Schema.Finite, open: Schema.Boolean }),
);

const storedWhose = Schema.fromJsonString(
  Schema.Union([
    Schema.Struct({ kind: Schema.Literal(INBOX_WHOSE.EVERYONE) }),
    Schema.Struct({ kind: Schema.Literal(INBOX_WHOSE.MINE) }),
    Schema.Struct({
      kind: Schema.Literal(INBOX_WHOSE.PERSON),
      userId: Schema.String,
      name: Schema.String,
    }),
  ]),
);

const storedShow = Schema.fromJsonString(Schema.Literals(Object.values(INBOX_SHOW)));

const KEPT = {
  INBOX_SHOW: keptKey<InboxShow>(STORAGE_KEY.INBOX_SHOW, storedShow),
  WHOSE: keptKey<InboxWhose>(STORAGE_KEY.INBOX_WHOSE, storedWhose),
  PINNED_FIRST: keptKey(STORAGE_KEY.INBOX_PINNED_FIRST, storedFlag),
  FOLDED_RUNS: keptKey<readonly InboxRun[]>(STORAGE_KEY.INBOX_FOLDED_RUNS, storedRuns),
  FOLDED_GROUPS: keptKey(STORAGE_KEY.GROUPS, storedFolds),
  PINNED_FOLDED: keptKey(STORAGE_KEY.PINNED, storedFlag),
  FOLLOWING_FOLDED: keptKey(STORAGE_KEY.FOLLOWING, storedFlag),
  TASKS_FOLDED: keptKey(STORAGE_KEY.TASKS, storedFlag),
  MANAGERS_FOLDED: keptKey(STORAGE_KEY.MANAGERS, storedFlag),
  FOLDED_SECTIONS: keptKey(STORAGE_KEY.SECTIONS, storedTasks),
  OPENED_TASKS: keptKey(STORAGE_KEY.OPENED_TASKS, storedTasks),
  INBOX_LIST_WIDTH: keptKey(STORAGE_KEY.INBOX_LIST_WIDTH, storedWidth),
  FILE_TREE_WIDTH: keptKey(STORAGE_KEY.FILE_TREE_WIDTH, storedWidth),
  PAGE_COMMENTS_WIDTH: keptKey(STORAGE_KEY.PAGE_COMMENTS_WIDTH, storedWidth),
  RUNS_PANEL: keptKey(STORAGE_KEY.RUNS_PANEL, storedRunsPanel),
} as const;

function toggled<K extends string | null>(folded: readonly K[], held: K): K[] {
  return folded.includes(held) ? folded.filter((each) => each !== held) : [...folded, held];
}

export interface FoldedGroups {
  anyFolded: boolean;
  folded: (repository: string | null) => boolean;
  toggle: (repository: string | null) => void;
  pinnedFolded: boolean;
  togglePinned: () => void;
  followingFolded: boolean;
  toggleFollowing: () => void;
  tasksFolded: boolean;
  toggleTasks: () => void;
  managersFolded: boolean;
  toggleManagers: () => void;
  sectionFolded: (sectionId: string) => boolean;
  toggleSection: (sectionId: string) => void;
  taskOpened: (taskId: string) => boolean;
  toggleTask: (taskId: string) => void;
}

const NONE: readonly never[] = [];

function useMovedUp<Key extends ViewChoiceKey>(
  key: Key,
  kept: KeptKey<ViewChoiceValue<Key>>,
  fallback: ViewChoiceValue<Key>,
  staged: boolean,
): AccountChoice<Key> {
  return useAccountChoice(key, null, fallback, staged, useKeptLeaving(kept));
}

interface FoldChoices {
  readonly groups: DeviceFold<ViewChoiceValue<typeof VIEW_CHOICE_KEY.SIDEBAR_FOLDED_GROUPS>>;
  readonly pinned: DeviceFold<boolean>;
  readonly following: DeviceFold<boolean>;
  readonly tasks: DeviceFold<boolean>;
  readonly managers: DeviceFold<boolean>;
  readonly sections: DeviceFold<readonly string[]>;
  readonly opened: DeviceFold<readonly string[]>;
}

export function useFoldedGroups(staged: boolean): FoldedGroups {
  const KEY = VIEW_CHOICE_KEY;

  const choices: FoldChoices = {
    groups: useDeviceFold(KEY.SIDEBAR_FOLDED_GROUPS, KEPT.FOLDED_GROUPS, NONE, staged),
    pinned: useDeviceFold(KEY.SIDEBAR_PINNED_FOLDED, KEPT.PINNED_FOLDED, false, staged),
    following: useDeviceFold(KEY.SIDEBAR_FOLLOWING_FOLDED, KEPT.FOLLOWING_FOLDED, false, staged),
    tasks: useDeviceFold(KEY.SIDEBAR_TASKS_FOLDED, KEPT.TASKS_FOLDED, false, staged),
    managers: useDeviceFold(KEY.SIDEBAR_MANAGERS_FOLDED, KEPT.MANAGERS_FOLDED, false, staged),
    sections: useDeviceFold(KEY.SIDEBAR_FOLDED_SECTIONS, KEPT.FOLDED_SECTIONS, NONE, staged),
    opened: useDeviceFold(KEY.SIDEBAR_OPENED_TASKS, KEPT.OPENED_TASKS, NONE, staged),
  };

  const press = useSteadyDoor((pressed: (folds: FoldChoices) => void) => pressed(choices));
  const groups = choices.groups.value;
  const pinned = choices.pinned.value;
  const following = choices.following.value;
  const tasks = choices.tasks.value;
  const managers = choices.managers.value;
  const sections = choices.sections.value;
  const opened = choices.opened.value;

  return useMemo(
    (): FoldedGroups => ({
      anyFolded:
        groups.length > 0 ||
        pinned ||
        following ||
        tasks ||
        managers ||
        sections.length > 0 ||
        opened.length > 0,
      folded: (repository) => groups.includes(repository),
      toggle: (repository) =>
        press((all) => all.groups.change((held) => toggled(held, repository))),
      pinnedFolded: pinned,
      togglePinned: () => press((all) => all.pinned.change((held) => !held)),
      followingFolded: following,
      toggleFollowing: () => press((all) => all.following.change((held) => !held)),
      tasksFolded: tasks,
      toggleTasks: () => press((all) => all.tasks.change((held) => !held)),
      managersFolded: managers,
      toggleManagers: () => press((all) => all.managers.change((held) => !held)),
      sectionFolded: (sectionId) => sections.includes(sectionId),
      toggleSection: (sectionId) =>
        press((all) => all.sections.change((held) => toggled(held, sectionId))),
      taskOpened: (taskId) => opened.includes(taskId),
      toggleTask: (taskId) =>
        press((all) => all.opened.change((held) => openedTasksToggled(held, taskId))),
    }),
    [press, groups, pinned, following, tasks, managers, sections, opened],
  );
}

interface InboxShowChoice {
  show: InboxShow;
  onShow: (show: InboxShow) => void;
}

export interface InboxScopeChoices extends InboxShowChoice, InboxWhoseChoice {}

export interface InboxOrderChoices {
  pinnedFirst: boolean;
  onPinnedFirst: (pinnedFirst: boolean) => void;
  folded: readonly InboxRun[];
  onFold: (run: InboxRun, folded: boolean) => void;
}

export interface InboxViewChoices extends InboxScopeChoices, InboxOrderChoices {}

export interface InboxWhoseChoice {
  whose: InboxWhose;
  onWhose: (whose: InboxWhose) => void;
}

const NO_RUNS: readonly InboxRun[] = [];

export function useInboxViewChoices(): InboxViewChoices {
  const KEY = VIEW_CHOICE_KEY;
  const staged = useAppStateSlice(selectFixtureStaged) === true;
  const show = useMovedUp(KEY.INBOX_SHOW, KEPT.INBOX_SHOW, INBOX_SHOW.OPEN, staged);
  const whose = useMovedUp(KEY.INBOX_WHOSE, KEPT.WHOSE, MINE, staged);
  const pinnedFirst = useMovedUp(KEY.INBOX_PINNED_FIRST, KEPT.PINNED_FIRST, true, staged);
  const folded = useDeviceFold(KEY.INBOX_FOLDED_RUNS, KEPT.FOLDED_RUNS, NO_RUNS, staged);

  const { change: changeFolded } = folded;

  const onFold = useSteadyDoor((run: InboxRun, fold: boolean) =>
    changeFolded((held) =>
      fold ? [...held.filter((each) => each !== run), run] : held.filter((each) => each !== run),
    ),
  );

  const onShow = useSteadyDoor(show.choose);
  const onWhose = useSteadyDoor(whose.choose);
  const onPinnedFirst = useSteadyDoor(pinnedFirst.choose);

  return {
    show: show.value,
    onShow,
    whose: whose.value,
    onWhose,
    pinnedFirst: pinnedFirst.value,
    onPinnedFirst,
    folded: folded.value,
    onFold,
  };
}

function clampListWidth(width: number): number {
  return Math.min(INBOX_LIST_WIDTH.MAX, Math.max(INBOX_LIST_WIDTH.MIN, Math.round(width)));
}

export interface InboxListWidth {
  width: number;
  onResize: (width: number) => void;
}

export function useInboxListWidth(): InboxListWidth {
  const [kept, keep] = useKept(KEPT.INBOX_LIST_WIDTH, INBOX_LIST_WIDTH.DEFAULT);

  return { width: clampListWidth(kept), onResize: (asked) => keep(clampListWidth(asked)) };
}

export interface FileTreeWidth {
  width: number;
  onResize: (width: number) => void;
}

function clampTreeWidth(width: number): number {
  return Math.min(FILE_TREE_WIDTH.MAX, Math.max(FILE_TREE_WIDTH.MIN, Math.round(width)));
}

export function useFileTreeWidth(): FileTreeWidth {
  const [kept, keep] = useKept(KEPT.FILE_TREE_WIDTH, FILE_TREE_WIDTH.DEFAULT);
  const onResize = useCallback((asked: number) => keep(clampTreeWidth(asked)), [keep]);

  return { width: clampTreeWidth(kept), onResize };
}

function clampPageCommentsWidth(width: number): number {
  return Math.min(PAGE_COMMENTS_WIDTH.MAX, Math.max(PAGE_COMMENTS_WIDTH.MIN, Math.round(width)));
}

export function usePageCommentsWidth(): FileTreeWidth {
  const [kept, keep] = useKept(KEPT.PAGE_COMMENTS_WIDTH, PAGE_COMMENTS_WIDTH.DEFAULT);
  const onResize = useCallback((asked: number) => keep(clampPageCommentsWidth(asked)), [keep]);

  return { width: clampPageCommentsWidth(kept), onResize };
}

function clampRunsWidth(width: number): number {
  return Math.min(RUNS_PANEL_WIDTH.MAX, Math.max(RUNS_PANEL_WIDTH.MIN, Math.round(width)));
}

export interface RunsPanel {
  width: number;
  open: boolean;
  onResize: (width: number) => void;
  onToggle: () => void;
  onShow: () => void;
}

export function useRunsPanel(): RunsPanel {
  const [stored, keep] = useKept(KEPT.RUNS_PANEL, { width: RUNS_PANEL_WIDTH.DEFAULT, open: true });
  const kept = { width: clampRunsWidth(stored.width), open: stored.open };

  return {
    ...kept,
    onResize: (asked) => keep({ ...kept, width: clampRunsWidth(asked) }),
    onToggle: () => keep({ ...kept, open: !kept.open }),
    onShow: () => {
      if (!kept.open) keep({ ...kept, open: true });
    },
  };
}
