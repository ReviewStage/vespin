import {
  openedBounded,
  openedToggled,
  VIEW_CHOICE_KEY,
  type ViewChoiceValue,
} from "@repo/features/view-choice-wire";
import { DOCKED_TRAY_HEIGHT } from "@repo/ui";
import { Schema } from "effect";
import { useCallback, useMemo } from "react";
import { useSteadyDoor } from "../steady-door.js";
import { keptKey, useKept } from "../use-kept.js";
import { type DeviceFold, useDeviceFold } from "../view-choices.js";

const STORAGE_KEY = {
  GROUPS: "app.sidebarFoldedGroups",
  PINNED: "app.sidebarPinnedFolded",
  FOLLOWING: "app.sidebarFollowingFolded",
  TASKS: "app.sidebarTasksFolded",
  MANAGERS: "app.sidebarManagersFolded",
  SECTIONS: "app.sidebarFoldedSections",
  OPENED_TASKS: "app.sidebarOpenedTasks",
  OPENED_MANAGERS: "app.sidebarOpenedManagers",
  RUNS_PANEL: "app.automationRunsPanel",
  FILE_TREE_WIDTH: "app.fileTreeWidth",
  PAGE_COMMENTS_WIDTH: "app.pageCommentsWidth",
  PAGE_ASK_HEIGHT: "app.pageAskHeight",
  PAGE_PINS_HIDDEN: "app.pageCommentPinsHidden",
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

const storedFolds = Schema.fromJsonString(Schema.Array(Schema.NullOr(Schema.String)));

const storedFlag = Schema.fromJsonString(Schema.Boolean);

const storedTasks = Schema.fromJsonString(Schema.Array(Schema.String));

const storedWidth = Schema.fromJsonString(Schema.Finite);

const storedRunsPanel = Schema.fromJsonString(
  Schema.Struct({ width: Schema.Finite, open: Schema.Boolean }),
);

const KEPT = {
  FOLDED_GROUPS: keptKey(STORAGE_KEY.GROUPS, storedFolds),
  PINNED_FOLDED: keptKey(STORAGE_KEY.PINNED, storedFlag),
  FOLLOWING_FOLDED: keptKey(STORAGE_KEY.FOLLOWING, storedFlag),
  TASKS_FOLDED: keptKey(STORAGE_KEY.TASKS, storedFlag),
  MANAGERS_FOLDED: keptKey(STORAGE_KEY.MANAGERS, storedFlag),
  FOLDED_SECTIONS: keptKey(STORAGE_KEY.SECTIONS, storedTasks),
  OPENED_TASKS: keptKey(STORAGE_KEY.OPENED_TASKS, storedTasks),
  OPENED_MANAGERS: keptKey(STORAGE_KEY.OPENED_MANAGERS, storedTasks),
  FILE_TREE_WIDTH: keptKey(STORAGE_KEY.FILE_TREE_WIDTH, storedWidth),
  PAGE_COMMENTS_WIDTH: keptKey(STORAGE_KEY.PAGE_COMMENTS_WIDTH, storedWidth),
  PAGE_ASK_HEIGHT: keptKey(STORAGE_KEY.PAGE_ASK_HEIGHT, storedWidth),
  PAGE_PINS_HIDDEN: keptKey(STORAGE_KEY.PAGE_PINS_HIDDEN, storedFlag),
  RUNS_PANEL: keptKey(STORAGE_KEY.RUNS_PANEL, storedRunsPanel),
} as const;

function toggled<K extends string | null>(folded: readonly K[], held: K): K[] {
  return folded.includes(held) ? folded.filter((each) => each !== held) : [...folded, held];
}

function openedSetTo(
  held: readonly string[],
  ids: readonly string[],
  open: boolean,
): readonly string[] {
  const asked = new Set(ids);
  const others = held.filter((each) => !asked.has(each));

  return open ? openedBounded([...others, ...asked]) : others;
}

export interface FoldedGroups {
  folded: (repository: string | null) => boolean;
  toggle: (repository: string | null) => void;
  setGroupsFolded: (groups: readonly string[], folded: boolean) => void;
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
  managerOpened: (managerId: string) => boolean;
  toggleManager: (managerId: string) => void;
  setManagersOpened: (managerIds: readonly string[], open: boolean) => void;
}

const NONE: readonly never[] = [];

interface FoldChoices {
  readonly groups: DeviceFold<ViewChoiceValue<typeof VIEW_CHOICE_KEY.SIDEBAR_FOLDED_GROUPS>>;
  readonly pinned: DeviceFold<boolean>;
  readonly following: DeviceFold<boolean>;
  readonly tasks: DeviceFold<boolean>;
  readonly managers: DeviceFold<boolean>;
  readonly sections: DeviceFold<readonly string[]>;
  readonly opened: DeviceFold<readonly string[]>;
  readonly openedManagers: DeviceFold<readonly string[]>;
}

export function useFoldedGroups(staged: boolean, openedFirst?: string): FoldedGroups {
  const KEY = VIEW_CHOICE_KEY;

  const firstOpened = useMemo(
    (): readonly string[] => (openedFirst === undefined ? NONE : [openedFirst]),
    [openedFirst],
  );

  const choices: FoldChoices = {
    groups: useDeviceFold(KEY.SIDEBAR_FOLDED_GROUPS, KEPT.FOLDED_GROUPS, NONE, staged),
    pinned: useDeviceFold(KEY.SIDEBAR_PINNED_FOLDED, KEPT.PINNED_FOLDED, false, staged),
    following: useDeviceFold(KEY.SIDEBAR_FOLLOWING_FOLDED, KEPT.FOLLOWING_FOLDED, false, staged),
    tasks: useDeviceFold(KEY.SIDEBAR_TASKS_FOLDED, KEPT.TASKS_FOLDED, false, staged),
    managers: useDeviceFold(KEY.SIDEBAR_MANAGERS_FOLDED, KEPT.MANAGERS_FOLDED, false, staged),
    sections: useDeviceFold(KEY.SIDEBAR_FOLDED_SECTIONS, KEPT.FOLDED_SECTIONS, NONE, staged),
    opened: useDeviceFold(KEY.SIDEBAR_OPENED_TASKS, KEPT.OPENED_TASKS, NONE, staged),
    openedManagers: useDeviceFold(
      KEY.SIDEBAR_OPENED_MANAGERS,
      KEPT.OPENED_MANAGERS,
      firstOpened,
      staged,
    ),
  };

  const press = useSteadyDoor((pressed: (folds: FoldChoices) => void) => pressed(choices));
  const groups = choices.groups.value;
  const pinned = choices.pinned.value;
  const following = choices.following.value;
  const tasks = choices.tasks.value;
  const managers = choices.managers.value;
  const sections = choices.sections.value;
  const opened = choices.opened.value;
  const openedManagers = choices.openedManagers.value;

  return useMemo(
    (): FoldedGroups => ({
      folded: (repository) => groups.includes(repository),
      toggle: (repository) =>
        press((all) => all.groups.change((held) => toggled(held, repository))),
      setGroupsFolded: (ids, folded) =>
        press((all) =>
          all.groups.change((held) => {
            const asked = new Set<string | null>(ids);
            const others = held.filter((each) => !asked.has(each));

            return folded ? [...others, ...ids] : others;
          }),
        ),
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
        press((all) => all.opened.change((held) => openedToggled(held, taskId))),
      managerOpened: (managerId) => openedManagers.includes(managerId),
      toggleManager: (managerId) =>
        press((all) => all.openedManagers.change((held) => openedToggled(held, managerId))),
      setManagersOpened: (managerIds, open) =>
        press((all) => all.openedManagers.change((held) => openedSetTo(held, managerIds, open))),
    }),
    [press, groups, pinned, following, tasks, managers, sections, opened, openedManagers],
  );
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

export interface PagePinsHidden {
  hidden: boolean;
  toggle: () => void;
}

export function usePagePinsHidden(): PagePinsHidden {
  const [hidden, , change] = useKept(KEPT.PAGE_PINS_HIDDEN, false);
  const toggle = useCallback(() => change((was) => !was), [change]);

  return { hidden, toggle };
}

export interface PageAskHeight {
  height: number;
  onResize: (height: number) => void;
}

export function usePageAskHeight(): PageAskHeight {
  const [kept, keep] = useKept(KEPT.PAGE_ASK_HEIGHT, DOCKED_TRAY_HEIGHT.DEFAULT);

  const onResize = useCallback(
    (asked: number) => keep(Math.max(DOCKED_TRAY_HEIGHT.MIN, Math.round(asked))),
    [keep],
  );

  return { height: Math.max(DOCKED_TRAY_HEIGHT.MIN, kept), onResize };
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
