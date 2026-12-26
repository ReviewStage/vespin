import { type WireValue, WireValueSchema } from "@repo/wire";
import { VIEW_CHOICE_BOUNDS, VIEW_CHOICE_KEY, type ViewChoiceKey } from "@repo/wire/account";
import { Option, Schema } from "effect";
import { AUTOMATIONS_ORDER } from "./automation-list-model.js";
import { AUTOMATION_LIST_GROUP } from "./automation-wire.js";
import { EMOJI_SKIN_TONE, EMOJI_TONES_MOST } from "./emoji-model.js";
import { emojiSchema } from "./emoji-wire.js";
import { INBOX_RUNS, INBOX_SHOW, INBOX_WHOSE } from "./inbox-list-model.js";
import { managerFaceSchema } from "./manager-face.js";
import { mergeMethodSchema } from "./pull-request-write-wire.js";
import { ASSIGNED_TO } from "./task-list-model.js";
import { taskSectionIconSchema } from "./task-section-wire.js";
import { TASK_PRIORITY_ORDER, TASK_STATUS, TASK_STATUS_ORDER } from "./task-wire.js";
import {
  COMPLETED_WINDOW,
  RETIRED_REPOSITORY,
  TASK_MAKER_ORDER,
  TASK_PROPERTY_ORDER,
  TASKS_GROUPING,
  TASKS_ORDER,
  TASKS_PAGE_VIEW,
} from "./tasks-page-model.js";
import { MANAGER_SORT } from "./workspace-managers-model.js";

export {
  VIEW_CHOICE_KEY,
  type ViewChoiceKey,
  type ViewChoiceWrite,
  type ViewChoiceWritten,
  viewChoiceWriteSchema,
} from "@repo/wire/account";

const VIEW_CHOICE_SCOPE = {
  ACCOUNT: "account",
  WORKSPACE: "workspace",
} as const;

type ViewChoiceScope = (typeof VIEW_CHOICE_SCOPE)[keyof typeof VIEW_CHOICE_SCOPE];

type ViewChoiceSchema = Schema.Codec<unknown, unknown>;

export interface ViewChoice<S extends ViewChoiceSchema> {
  readonly key: ViewChoiceKey;
  readonly scope: ViewChoiceScope;
  readonly schema: S;
}

function viewChoice<S extends ViewChoiceSchema>(
  key: ViewChoiceKey,
  scope: ViewChoiceScope,
  schema: S,
): ViewChoice<S> {
  return { key, scope, schema };
}

const MAX_OPENED = 200;

export function openedBounded(opened: readonly string[]): readonly string[] {
  return opened.length > MAX_OPENED ? opened.slice(-MAX_OPENED) : opened;
}

export function openedToggled(opened: readonly string[], id: string): readonly string[] {
  return opened.includes(id)
    ? opened.filter((each) => each !== id)
    : openedBounded([...opened, id]);
}

const assignedToSchema = Schema.Union([
  Schema.Struct({ kind: Schema.Literal(ASSIGNED_TO.ME) }),
  Schema.Struct({ kind: Schema.Literal(ASSIGNED_TO.FOLLOWING) }),
  Schema.Struct({ kind: Schema.Literal(ASSIGNED_TO.ANYONE) }),
  Schema.Struct({ kind: Schema.Literal(ASSIGNED_TO.MEMBER), userId: Schema.String }),
]);

const inboxWhoseSchema = Schema.Union([
  Schema.Struct({ kind: Schema.Literal(INBOX_WHOSE.EVERYONE) }),
  Schema.Struct({ kind: Schema.Literal(INBOX_WHOSE.MINE) }),
  Schema.Struct({
    kind: Schema.Literal(INBOX_WHOSE.PERSON),
    userId: Schema.String,
    name: Schema.String,
  }),
]);

export const SIDEBAR_TASK_GROUPING = {
  REPOSITORY: RETIRED_REPOSITORY,
  NONE: "none",
} as const;

const foldedSchema = Schema.Boolean;

const idsSchema = Schema.Array(Schema.String);

export const keptTasksFilterSchema = Schema.Struct({
  status: Schema.optionalKey(Schema.Array(Schema.Literals(Object.values(TASK_STATUS)))),
  priority: Schema.optionalKey(Schema.Array(Schema.Literals(TASK_PRIORITY_ORDER))),
  assignee: Schema.optionalKey(Schema.Array(Schema.NullOr(Schema.String))),
  manager: Schema.optionalKey(Schema.Array(Schema.NullOr(Schema.String))),
  creator: Schema.optionalKey(Schema.Array(Schema.NullOr(Schema.String))),
  follower: Schema.optionalKey(Schema.Array(Schema.String)),
  madeBy: Schema.optionalKey(Schema.Array(Schema.Literals(TASK_MAKER_ORDER))),
  repository: Schema.optionalKey(Schema.Array(Schema.NullOr(Schema.String))),
});

const KEPT_TASK_PROPERTIES = [...TASK_PROPERTY_ORDER, RETIRED_REPOSITORY] as const;

export const keptTasksDisplaySchema = Schema.Struct({
  grouping: Schema.optionalKey(
    Schema.Literals([...Object.values(TASKS_GROUPING), RETIRED_REPOSITORY]),
  ),
  order: Schema.optionalKey(Schema.Literals(Object.values(TASKS_ORDER))),
  emptyGroups: Schema.optionalKey(Schema.Boolean),
  completed: Schema.optionalKey(Schema.Literals(Object.values(COMPLETED_WINDOW))),
  pinnedFirst: Schema.optionalKey(Schema.Boolean),
  subTasks: Schema.optionalKey(Schema.Boolean),
  properties: Schema.optionalKey(Schema.Array(Schema.Literals(KEPT_TASK_PROPERTIES))),
  offered: Schema.optionalKey(Schema.Array(Schema.Literals(KEPT_TASK_PROPERTIES))),
});

export const tasksListFoldsSchema = Schema.Struct({
  pinned: Schema.optionalKey(Schema.Boolean),
  sections: Schema.optionalKey(Schema.Array(Schema.String)),
  status: Schema.optionalKey(Schema.Array(Schema.Literals(TASK_STATUS_ORDER))),
  priority: Schema.optionalKey(Schema.Array(Schema.Literals(TASK_PRIORITY_ORDER))),
  repository: Schema.optionalKey(Schema.Array(Schema.NullOr(Schema.String))),
  assignee: Schema.optionalKey(Schema.Array(Schema.NullOr(Schema.String))),
  manager: Schema.optionalKey(Schema.Array(Schema.NullOr(Schema.String))),
  creator: Schema.optionalKey(Schema.Array(Schema.NullOr(Schema.String))),
});

export const VIEW_CHOICE_LIST_BOUNDS = {
  MERGE_REPOSITORIES: 50,
  DECLINED_TASKS: 30,
  DECLINED_PEOPLE: 10,
  RECENT: 10,
} as const;

function listOf<S extends Schema.Top>(item: S, most: number) {
  return Schema.Array(item).check(Schema.isMaxLength(most));
}

export const VIEW_CHOICE = {
  [VIEW_CHOICE_KEY.MANAGER_SORT]: viewChoice(
    VIEW_CHOICE_KEY.MANAGER_SORT,
    VIEW_CHOICE_SCOPE.WORKSPACE,
    Schema.Literals(Object.values(MANAGER_SORT)),
  ),
  [VIEW_CHOICE_KEY.SIDEBAR_TASK_VIEW]: viewChoice(
    VIEW_CHOICE_KEY.SIDEBAR_TASK_VIEW,
    VIEW_CHOICE_SCOPE.WORKSPACE,
    Schema.Struct({
      grouping: Schema.Literals(Object.values(SIDEBAR_TASK_GROUPING)),
      assignedTo: assignedToSchema,
      finishedSubTasks: Schema.Boolean,
    }),
  ),
  [VIEW_CHOICE_KEY.SIDEBAR_FOLDED_GROUPS]: viewChoice(
    VIEW_CHOICE_KEY.SIDEBAR_FOLDED_GROUPS,
    VIEW_CHOICE_SCOPE.ACCOUNT,
    Schema.Array(Schema.NullOr(Schema.String)),
  ),
  [VIEW_CHOICE_KEY.SIDEBAR_PINNED_FOLDED]: viewChoice(
    VIEW_CHOICE_KEY.SIDEBAR_PINNED_FOLDED,
    VIEW_CHOICE_SCOPE.ACCOUNT,
    foldedSchema,
  ),
  [VIEW_CHOICE_KEY.SIDEBAR_FOLLOWING_FOLDED]: viewChoice(
    VIEW_CHOICE_KEY.SIDEBAR_FOLLOWING_FOLDED,
    VIEW_CHOICE_SCOPE.ACCOUNT,
    foldedSchema,
  ),
  [VIEW_CHOICE_KEY.SIDEBAR_TASKS_FOLDED]: viewChoice(
    VIEW_CHOICE_KEY.SIDEBAR_TASKS_FOLDED,
    VIEW_CHOICE_SCOPE.ACCOUNT,
    foldedSchema,
  ),
  [VIEW_CHOICE_KEY.SIDEBAR_MANAGERS_FOLDED]: viewChoice(
    VIEW_CHOICE_KEY.SIDEBAR_MANAGERS_FOLDED,
    VIEW_CHOICE_SCOPE.ACCOUNT,
    foldedSchema,
  ),
  [VIEW_CHOICE_KEY.SIDEBAR_FOLDED_SECTIONS]: viewChoice(
    VIEW_CHOICE_KEY.SIDEBAR_FOLDED_SECTIONS,
    VIEW_CHOICE_SCOPE.ACCOUNT,
    idsSchema,
  ),
  [VIEW_CHOICE_KEY.SIDEBAR_OPENED_TASKS]: viewChoice(
    VIEW_CHOICE_KEY.SIDEBAR_OPENED_TASKS,
    VIEW_CHOICE_SCOPE.ACCOUNT,
    idsSchema.check(Schema.isMaxLength(MAX_OPENED)),
  ),
  [VIEW_CHOICE_KEY.SIDEBAR_OPENED_MANAGERS]: viewChoice(
    VIEW_CHOICE_KEY.SIDEBAR_OPENED_MANAGERS,
    VIEW_CHOICE_SCOPE.ACCOUNT,
    idsSchema.check(Schema.isMaxLength(MAX_OPENED)),
  ),
  [VIEW_CHOICE_KEY.INBOX_SHOW]: viewChoice(
    VIEW_CHOICE_KEY.INBOX_SHOW,
    VIEW_CHOICE_SCOPE.ACCOUNT,
    Schema.Literals(Object.values(INBOX_SHOW)),
  ),
  [VIEW_CHOICE_KEY.INBOX_WHOSE]: viewChoice(
    VIEW_CHOICE_KEY.INBOX_WHOSE,
    VIEW_CHOICE_SCOPE.ACCOUNT,
    inboxWhoseSchema,
  ),
  [VIEW_CHOICE_KEY.INBOX_PINNED_FIRST]: viewChoice(
    VIEW_CHOICE_KEY.INBOX_PINNED_FIRST,
    VIEW_CHOICE_SCOPE.ACCOUNT,
    Schema.Boolean,
  ),
  [VIEW_CHOICE_KEY.INBOX_FOLDED_RUNS]: viewChoice(
    VIEW_CHOICE_KEY.INBOX_FOLDED_RUNS,
    VIEW_CHOICE_SCOPE.ACCOUNT,
    Schema.Array(Schema.Literals(INBOX_RUNS)),
  ),
  [VIEW_CHOICE_KEY.AUTOMATIONS_FOLDED]: viewChoice(
    VIEW_CHOICE_KEY.AUTOMATIONS_FOLDED,
    VIEW_CHOICE_SCOPE.ACCOUNT,
    Schema.Array(Schema.Literals(Object.values(AUTOMATION_LIST_GROUP))),
  ),
  [VIEW_CHOICE_KEY.TASKS_FILTER]: viewChoice(
    VIEW_CHOICE_KEY.TASKS_FILTER,
    VIEW_CHOICE_SCOPE.WORKSPACE,
    keptTasksFilterSchema,
  ),
  [VIEW_CHOICE_KEY.TASKS_PAGE_VIEW]: viewChoice(
    VIEW_CHOICE_KEY.TASKS_PAGE_VIEW,
    VIEW_CHOICE_SCOPE.ACCOUNT,
    Schema.Literals(Object.values(TASKS_PAGE_VIEW)),
  ),
  [VIEW_CHOICE_KEY.TASKS_LIST_DISPLAY]: viewChoice(
    VIEW_CHOICE_KEY.TASKS_LIST_DISPLAY,
    VIEW_CHOICE_SCOPE.ACCOUNT,
    keptTasksDisplaySchema,
  ),
  [VIEW_CHOICE_KEY.TASKS_BOARD_DISPLAY]: viewChoice(
    VIEW_CHOICE_KEY.TASKS_BOARD_DISPLAY,
    VIEW_CHOICE_SCOPE.ACCOUNT,
    keptTasksDisplaySchema,
  ),
  [VIEW_CHOICE_KEY.TASKS_LIST_FOLDS]: viewChoice(
    VIEW_CHOICE_KEY.TASKS_LIST_FOLDS,
    VIEW_CHOICE_SCOPE.ACCOUNT,
    tasksListFoldsSchema,
  ),
  [VIEW_CHOICE_KEY.AUTOMATIONS_ORDER]: viewChoice(
    VIEW_CHOICE_KEY.AUTOMATIONS_ORDER,
    VIEW_CHOICE_SCOPE.ACCOUNT,
    Schema.Literals(Object.values(AUTOMATIONS_ORDER)),
  ),
  [VIEW_CHOICE_KEY.ARCHIVED_AGENTS_OPEN]: viewChoice(
    VIEW_CHOICE_KEY.ARCHIVED_AGENTS_OPEN,
    VIEW_CHOICE_SCOPE.ACCOUNT,
    Schema.Boolean,
  ),
  [VIEW_CHOICE_KEY.CONVERSATION_FILTERS]: viewChoice(
    VIEW_CHOICE_KEY.CONVERSATION_FILTERS,
    VIEW_CHOICE_SCOPE.ACCOUNT,
    Schema.Struct({
      hideBots: Schema.Boolean,
      hideResolved: Schema.Boolean,
      descriptionOpen: Schema.Boolean,
      conversationOpen: Schema.Boolean,
    }),
  ),
  [VIEW_CHOICE_KEY.FIND_DETAILS]: viewChoice(
    VIEW_CHOICE_KEY.FIND_DETAILS,
    VIEW_CHOICE_SCOPE.ACCOUNT,
    Schema.Boolean,
  ),
  [VIEW_CHOICE_KEY.MERGE_METHODS]: viewChoice(
    VIEW_CHOICE_KEY.MERGE_METHODS,
    VIEW_CHOICE_SCOPE.ACCOUNT,
    listOf(
      Schema.Struct({ repository: Schema.String, method: mergeMethodSchema }),
      VIEW_CHOICE_LIST_BOUNDS.MERGE_REPOSITORIES,
    ),
  ),
  [VIEW_CHOICE_KEY.FOLLOW_OFFERS_DECLINED]: viewChoice(
    VIEW_CHOICE_KEY.FOLLOW_OFFERS_DECLINED,
    VIEW_CHOICE_SCOPE.ACCOUNT,
    listOf(
      Schema.Struct({
        taskId: Schema.String,
        userIds: listOf(Schema.String, VIEW_CHOICE_LIST_BOUNDS.DECLINED_PEOPLE),
      }),
      VIEW_CHOICE_LIST_BOUNDS.DECLINED_TASKS,
    ),
  ),
  [VIEW_CHOICE_KEY.FAILED_RUNS_SEEN]: viewChoice(
    VIEW_CHOICE_KEY.FAILED_RUNS_SEEN,
    VIEW_CHOICE_SCOPE.ACCOUNT,
    Schema.Record(Schema.String, Schema.String),
  ),
  [VIEW_CHOICE_KEY.RECENT_SECTION_ICONS]: viewChoice(
    VIEW_CHOICE_KEY.RECENT_SECTION_ICONS,
    VIEW_CHOICE_SCOPE.ACCOUNT,
    listOf(taskSectionIconSchema, VIEW_CHOICE_LIST_BOUNDS.RECENT),
  ),
  [VIEW_CHOICE_KEY.RECENT_MANAGER_FACES]: viewChoice(
    VIEW_CHOICE_KEY.RECENT_MANAGER_FACES,
    VIEW_CHOICE_SCOPE.ACCOUNT,
    listOf(managerFaceSchema, VIEW_CHOICE_LIST_BOUNDS.RECENT),
  ),
  [VIEW_CHOICE_KEY.EMOJI_TONES]: viewChoice(
    VIEW_CHOICE_KEY.EMOJI_TONES,
    VIEW_CHOICE_SCOPE.ACCOUNT,
    listOf(
      Schema.Struct({
        emoji: emojiSchema,
        tone: Schema.Literals(Object.values(EMOJI_SKIN_TONE)),
      }),
      EMOJI_TONES_MOST,
    ),
  ),
} as const satisfies { readonly [Key in ViewChoiceKey]: ViewChoice<ViewChoiceSchema> };

export type ViewChoiceValue<Key extends ViewChoiceKey> =
  (typeof VIEW_CHOICE)[Key]["schema"]["Type"];

export function viewChoicePlaced(key: ViewChoiceKey, workspaceId: string | null): boolean {
  return (VIEW_CHOICE[key].scope === VIEW_CHOICE_SCOPE.WORKSPACE) === (workspaceId !== null);
}

export function viewChoiceStored(key: ViewChoiceKey, value: WireValue): WireValue | undefined {
  const schema: ViewChoiceSchema = VIEW_CHOICE[key].schema;

  const stored = Schema.decodeUnknownOption(schema)(value).pipe(
    Option.flatMap(Schema.encodeUnknownOption(schema)),
    Option.flatMap(Schema.decodeUnknownOption(WireValueSchema)),
    Option.filter((json) => JSON.stringify(json).length <= VIEW_CHOICE_BOUNDS.MAX_VALUE_CHARS),
  );

  return Option.getOrUndefined(stored);
}
