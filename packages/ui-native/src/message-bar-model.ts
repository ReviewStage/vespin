import { CHAT_THREAD_WORDS } from "@repo/features/manager-chat-view";
import { filledGroups, isSubmenu, type LongPressGroup, type RowAction } from "./row-menu-model.js";

export const COPY_MESSAGE = "Copy message";

const QUICK_LABELS: readonly string[] = [CHAT_THREAD_WORDS.REPLY, COPY_MESSAGE];

export interface MessageBarActs {
  readonly quick: readonly RowAction[];
  readonly more: readonly LongPressGroup[];
}

export function messageBarActs(groups: readonly LongPressGroup[]): MessageBarActs {
  const acts = groups.flat().filter((item): item is RowAction => !isSubmenu(item));

  const quick = QUICK_LABELS.flatMap((label) => acts.find((act) => act.label === label) ?? []);
  const promoted = new Set<LongPressGroup[number]>(quick);

  return {
    quick,
    more: filledGroups(groups.map((group) => group.filter((item) => !promoted.has(item)))),
  };
}
