import { INBOX_FEED_WORDS } from "./inbox-feed-model.js";
import { LATER_LIST_WORDS } from "./later-list-words.js";

export const IOS_PLACE_WORDS = {
  DMS: "DMs",
  ACTIVITY: "Activity",
  INBOX: "Inbox",
  HOME: "Home",
  MORE: "More",
  TASKS: "Tasks",
  AUTOMATIONS: "Automations",
  SEARCH: "Search",
  CALL: "Call",
} as const;

export const ACTIVITY_SCOPE = {
  NEEDS_YOU: "needs-you",
  ALL: "all",
  LATER: "later",
} as const;

export type ActivityScope = (typeof ACTIVITY_SCOPE)[keyof typeof ACTIVITY_SCOPE];

export const ACTIVITY_SCOPE_ORDER = [
  ACTIVITY_SCOPE.NEEDS_YOU,
  ACTIVITY_SCOPE.ALL,
  ACTIVITY_SCOPE.LATER,
] as const satisfies readonly ActivityScope[];

export const ACTIVITY_SCOPE_WORDS = {
  LABEL: "Activity scopes",
  [ACTIVITY_SCOPE.NEEDS_YOU]: INBOX_FEED_WORDS.NEEDS_YOU,
  [ACTIVITY_SCOPE.ALL]: "All",
  [ACTIVITY_SCOPE.LATER]: LATER_LIST_WORDS.TITLE,
} as const;
