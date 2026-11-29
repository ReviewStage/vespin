/**
 * tree-folds.ts -- which of the Tasks tab's groups stand folded and which parents stand open, kept on this phone, so every fold outlives a relaunch.
 *
 * The folds are this device's, as the desktop's sidebar keeps its own
 * (`@repo/panel`'s `folded-groups.ts`): a group folded on the Mac stands
 * open on the phone until folded here. Pinned, Following, and Managers are
 * each a flag of its own; a section is kept by its id; a repository's group
 * by its full name, the tasks with none by null; and the one list no
 * heading names, which My tasks heads, the sidebar's Tasks head. A parent's
 * sub-tasks stand open by the parent's id wherever it stands, as the
 * sidebar opens them, the latest `MAX_OPENED_TASKS` kept
 * (`openedTasksBounded`). Each is kept in the app's `NSUserDefaults` as JSON,
 * since a group with no repository is a null, which the defaults cannot
 * hold in a list. The folds were the account's for a while
 * (`VIEW_CHOICE_KEY.SIDEBAR_*`), so a phone that keeps none of one yet
 * starts from the account's, once (`useDeviceFold`), and reads and writes
 * the account's no more.
 */

import {
  NO_REPOSITORY_KEY,
  TASK_TREE_GROUP,
  type TaskTreeGroup,
} from "@repo/features/task-tree-model";
import { foldsPressed } from "@repo/features/view-choice-folds";
import {
  openedTasksBounded,
  VIEW_CHOICE,
  VIEW_CHOICE_KEY,
  type ViewChoiceKey,
  type ViewChoiceValue,
} from "@repo/features/view-choice-wire";
import { heldValue, useHeldValue } from "@repo/ui-native";
import { Option, Schema } from "effect";
import { useEffect, useMemo } from "react";
import { Settings } from "react-native";
import { useViewChoice } from "../view-choices.js";

/** What a seed read from the account that did not keep says in the failure notice; the account is never written here. */
const FOLD_REFUSED = "Couldn't keep that fold.";

/** One of the sidebar's folds as this phone keeps it: the account's key it was kept under before, the name it is kept under in the defaults, and its value as this launch holds it, none until one is kept. */
interface DeviceFold<Key extends ViewChoiceKey> {
  readonly key: Key;
  readonly name: string;
  readonly schema: Schema.Codec<ViewChoiceValue<Key>, string>;
  readonly held: ReturnType<typeof heldValue<ViewChoiceValue<Key> | undefined>>;
}

/** The fold `name` keeps in the defaults, read once a launch: none where none reads as a value of `key`'s. */
function deviceFold<Key extends ViewChoiceKey>(key: Key, name: string): DeviceFold<Key> {
  const valueSchema: Schema.Codec<ViewChoiceValue<Key>, unknown> = VIEW_CHOICE[key].schema;
  const schema = Schema.fromJsonString(valueSchema);
  const kept = Schema.decodeUnknownOption(schema)(Settings.get(name));

  return { key, name, schema, held: heldValue(Option.getOrUndefined(kept)) };
}

/** Each of the sidebar's folds this phone keeps, under its own name in the defaults. */
const FOLD = {
  PINNED: deviceFold(VIEW_CHOICE_KEY.SIDEBAR_PINNED_FOLDED, "sidebarPinnedFolded"),
  FOLLOWING: deviceFold(VIEW_CHOICE_KEY.SIDEBAR_FOLLOWING_FOLDED, "sidebarFollowingFolded"),
  TASKS: deviceFold(VIEW_CHOICE_KEY.SIDEBAR_TASKS_FOLDED, "sidebarTasksFolded"),
  MANAGERS: deviceFold(VIEW_CHOICE_KEY.SIDEBAR_MANAGERS_FOLDED, "sidebarManagersFolded"),
  SECTIONS: deviceFold(VIEW_CHOICE_KEY.SIDEBAR_FOLDED_SECTIONS, "sidebarFoldedSections"),
  GROUPS: deviceFold(VIEW_CHOICE_KEY.SIDEBAR_FOLDED_GROUPS, "sidebarFoldedGroups"),
  OPENED: deviceFold(VIEW_CHOICE_KEY.SIDEBAR_OPENED_TASKS, "sidebarOpenedTasks"),
} as const;

/** No group folded, and no parent opened. */
const NONE: readonly never[] = [];

/** Keeps `value` as `fold`, in the defaults for the next launch and in memory for every screen reading it. */
function keepFold<Key extends ViewChoiceKey>(
  fold: DeviceFold<Key>,
  value: ViewChoiceValue<Key>,
): void {
  Settings.set({ [fold.name]: Schema.encodeSync(fold.schema)(value) });
  fold.held.set(value);
}

/** What the tree holds of its own reading: the groups folded shut, Managers among them, and the parents opened. */
export interface TreeHold {
  readonly folded: (group: TaskTreeGroup) => boolean;
  readonly setFolded: (group: TaskTreeGroup, folded: boolean) => void;
  readonly managersFolded: boolean;
  readonly setManagersFolded: (folded: boolean) => void;
  /** Whether My tasks stands folded, the sidebar's Tasks head, which folds the member's sections and the groups under it together. */
  readonly tasksFolded: boolean;
  readonly setTasksFolded: (folded: boolean) => void;
  /** The parents whose sub-tasks stand open, by id. */
  readonly opened: ReadonlySet<string>;
  readonly toggleParent: (taskId: string) => void;
}

/**
 * One of the sidebar's folds as this phone keeps it, `initial` where it
 * keeps none, and the press that makes another over the fold standing as
 * it is pressed. Note that a phone keeping none of it yet draws the
 * account's meanwhile and, once the account's choices are read, keeps that
 * (or `initial`, where the account keeps none) here, so nothing folded
 * before folds left the account stands open again; from then on the
 * account's is neither read nor written.
 */
function useDeviceFold<Key extends ViewChoiceKey>(
  fold: DeviceFold<Key>,
  initial: ViewChoiceValue<Key>,
): readonly [
  ViewChoiceValue<Key>,
  (changed: (standing: ViewChoiceValue<Key>) => ViewChoiceValue<Key>) => void,
] {
  const onDevice = useHeldValue(fold.held);
  const unseeded = onDevice === undefined;
  const account = useViewChoice(fold.key, unseeded ? null : undefined, FOLD_REFUSED);
  const seed = unseeded ? Option.getOrUndefined(account.value) : undefined;
  const { answered } = account;

  useEffect(() => {
    if (!unseeded || !answered || fold.held.read() !== undefined) return;
    keepFold(fold, seed ?? initial);
  }, [unseeded, answered, seed, initial, fold]);

  const change = (changed: (standing: ViewChoiceValue<Key>) => ViewChoiceValue<Key>) =>
    keepFold(fold, changed(fold.held.read() ?? seed ?? initial));

  return [onDevice ?? seed ?? initial, change];
}

/** `ids` with `id` folded in, last, or out. */
function pressed<Id>(id: Id, on: boolean): (ids: readonly Id[]) => readonly Id[] {
  return (ids) => foldsPressed(ids, [{ id, on }]);
}

/** The repository a group folds by, as the sidebar keeps it: its full name, or null for the tasks with none. */
function repositoryOf(group: TaskTreeGroup): string | null {
  return group.key === NO_REPOSITORY_KEY ? null : group.key;
}

/**
 * The tree's hold, this phone's sidebar folds and the parents it opened.
 * Note that it is held above the rows, since a recycled row draws another
 * task once scrolled past and a folded section drops its rows, and above
 * the Tasks tab's two layouts, since a fold or an unfold of the iPhone Duo,
 * or a rotation across the split's cutoff, swaps one layout for the other.
 */
export function useTreeHold(): TreeHold {
  const [pinned, changePinned] = useDeviceFold(FOLD.PINNED, false);
  const [following, changeFollowing] = useDeviceFold(FOLD.FOLLOWING, false);
  const [tasks, changeTasks] = useDeviceFold(FOLD.TASKS, false);
  const [managers, changeManagers] = useDeviceFold(FOLD.MANAGERS, false);
  const [sections, changeSections] = useDeviceFold(FOLD.SECTIONS, NONE);
  const [groups, changeGroups] = useDeviceFold(FOLD.GROUPS, NONE);
  const [opened, changeOpened] = useDeviceFold(FOLD.OPENED, NONE);
  const openedSet = useMemo(() => new Set(opened), [opened]);
  const keepTasks = (shut: boolean) => changeTasks(() => shut);

  const folded = (group: TaskTreeGroup): boolean => {
    if (group.title === undefined) return tasks;

    switch (group.kind) {
      case TASK_TREE_GROUP.PINNED:
        return pinned;
      case TASK_TREE_GROUP.FOLLOWING:
        return following;
      case TASK_TREE_GROUP.SECTION:
        return sections.includes(group.key);
      case TASK_TREE_GROUP.REPOSITORY:
        return groups.includes(repositoryOf(group));
      case TASK_TREE_GROUP.ALL:
        return tasks;
    }
  };

  const setFolded = (group: TaskTreeGroup, shut: boolean): void => {
    if (group.title === undefined) {
      keepTasks(shut);

      return;
    }

    switch (group.kind) {
      case TASK_TREE_GROUP.PINNED:
        changePinned(() => shut);
        break;
      case TASK_TREE_GROUP.FOLLOWING:
        changeFollowing(() => shut);
        break;
      case TASK_TREE_GROUP.SECTION:
        changeSections(pressed(group.key, shut));
        break;
      case TASK_TREE_GROUP.REPOSITORY:
        changeGroups(pressed(repositoryOf(group), shut));
        break;
      case TASK_TREE_GROUP.ALL:
        keepTasks(shut);
    }
  };

  return {
    folded,
    setFolded,
    managersFolded: managers,
    setManagersFolded: (shut) => changeManagers(() => shut),
    tasksFolded: tasks,
    setTasksFolded: keepTasks,
    opened: openedSet,
    toggleParent: (taskId) =>
      changeOpened((ids) => openedTasksBounded(pressed(taskId, !ids.includes(taskId))(ids))),
  };
}
