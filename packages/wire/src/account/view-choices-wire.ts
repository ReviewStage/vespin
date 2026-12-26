import { Schema } from "effect";
import { WireValueSchema } from "../json.js";
import { workspaceIdSchema } from "../tasks/task-wire.js";
import { wireUuidSchema } from "../wire-uuid.js";

export const VIEW_CHOICE_KEY = {
  MANAGER_SORT: "managerSort",
  SIDEBAR_TASK_VIEW: "sidebarTaskView",
  SIDEBAR_FOLDED_GROUPS: "sidebarFoldedGroups",
  SIDEBAR_PINNED_FOLDED: "sidebarPinnedFolded",
  SIDEBAR_FOLLOWING_FOLDED: "sidebarFollowingFolded",
  SIDEBAR_TASKS_FOLDED: "sidebarTasksFolded",
  SIDEBAR_MANAGERS_FOLDED: "sidebarManagersFolded",
  SIDEBAR_FOLDED_SECTIONS: "sidebarFoldedSections",
  SIDEBAR_OPENED_TASKS: "sidebarOpenedTasks",
  SIDEBAR_OPENED_MANAGERS: "sidebarOpenedManagers",
  INBOX_SHOW: "inboxShow",
  INBOX_WHOSE: "inboxWhose",
  INBOX_PINNED_FIRST: "inboxPinnedFirst",
  INBOX_FOLDED_RUNS: "inboxFoldedRuns",
  AUTOMATIONS_FOLDED: "automationsFolded",
  TASKS_FILTER: "tasksFilter",
  TASKS_PAGE_VIEW: "tasksPageView",
  TASKS_LIST_DISPLAY: "tasksListDisplay",
  TASKS_BOARD_DISPLAY: "tasksBoardDisplay",
  TASKS_LIST_FOLDS: "tasksListFolds",
  AUTOMATIONS_ORDER: "automationsOrder",
  ARCHIVED_AGENTS_OPEN: "archivedAgentsOpen",
  CONVERSATION_FILTERS: "conversationFilters",
  FIND_DETAILS: "findDetails",
  MERGE_METHODS: "mergeMethods",
  FOLLOW_OFFERS_DECLINED: "followOffersDeclined",
  FAILED_RUNS_SEEN: "failedRunsSeen",
  RECENT_SECTION_ICONS: "recentSectionIcons",
  RECENT_MANAGER_FACES: "recentManagerFaces",
  EMOJI_SKIN_TONE: "emojiSkinTone",
} as const;

export type ViewChoiceKey = (typeof VIEW_CHOICE_KEY)[keyof typeof VIEW_CHOICE_KEY];

export const VIEW_CHOICE_BOUNDS = {
  MAX_VALUE_CHARS: 16_384,
} as const;

export const viewChoiceWriteSchema = Schema.Struct({
  id: wireUuidSchema,
  key: Schema.Literals(Object.values(VIEW_CHOICE_KEY)),
  workspaceId: Schema.NullOr(workspaceIdSchema),
  value: WireValueSchema,
});

export type ViewChoiceWrite = typeof viewChoiceWriteSchema.Type;

export const viewChoiceWrittenSchema = Schema.Struct({
  txid: Schema.optionalKey(Schema.String),
});

export type ViewChoiceWritten = typeof viewChoiceWrittenSchema.Type;
