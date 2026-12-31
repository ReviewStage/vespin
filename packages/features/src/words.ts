import { madeOnUse } from "./made-on-use.js";
import { formatCount } from "./number-format.js";
import { PRODUCT_NAME } from "./product-name.js";

export interface Noun {
  readonly one: string;
  readonly many: string;
}

export const TERM = {
  TASK: { one: "task", many: "tasks" },
  PAGE: { one: "page", many: "pages" },
  AGENT: { one: "agent", many: "agents" },
  MANAGER: { one: "Manager", many: "Managers" },
  WORKER: { one: "worker", many: "workers" },
  INBOX_ITEM: { one: "item", many: "items" },
  MEMBER: { one: "member", many: "members" },
  PULL_REQUEST: { one: "pull request", many: "pull requests" },
  REPOSITORY: { one: "repository", many: "repositories" },
  SKILL: { one: "skill", many: "skills" },
  INTEGRATION: { one: "integration", many: "integrations" },
  RESULT: { one: "result", many: "results" },
  SECTION: { one: "section", many: "sections" },
  FILE: { one: "file", many: "files" },
  COMMENT: { one: "comment", many: "comments" },
  COMMIT: { one: "commit", many: "commits" },
  MEMORY: { one: "memory", many: "memories" },
  CHANNEL: { one: "channel", many: "channels" },
  AUTOMATION: { one: "automation", many: "automations" },
  MACHINE: { one: "machine", many: "machines" },
  RUN: { one: "run", many: "runs" },
  REPLY: { one: "reply", many: "replies" },
  MESSAGE: { one: "message", many: "messages" },
  STEP: { one: "step", many: "steps" },
  PICK: { one: "pick", many: "picks" },
  OPTION: { one: "option", many: "options" },
  FIELD: { one: "field", many: "fields" },
  THREAD: { one: "thread", many: "threads" },
  CHECK: { one: "check", many: "checks" },
  TURN: { one: "turn", many: "turns" },
  UPDATE: { one: "update", many: "updates" },
} as const satisfies Record<string, Noun>;

export const MOVE_WORDS = {
  UP: "Move up",
  DOWN: "Move down",
} as const;

export const VERB = {
  SIGN_OUT: "Sign out",
  TRY_AGAIN: "Try again",
  RECONNECT: "Reconnect",
  OPEN: "Open",
  OPEN_IN_BROWSER: "Open in browser",
  COPY: "Copy",
  RESET_TO_DEFAULTS: "Reset to defaults",
} as const;

export const MCP_SERVER_LABEL = {
  one: "MCP server",
  many: "MCP servers",
} as const satisfies Noun;

export const FIELD_WORDS = {
  OPTIONAL: "Optional",
  REQUIRED: "Required",
  SAVED: "Saved",
  SHOW: "Show",
  HIDE: "Hide",
  CLEAR: "Clear",
  COPY: "Copy",
  COPIED: "Copied",
} as const;

export const IRREVERSIBLE_WORDS = "This cannot be undone.";

const PLURAL = madeOnUse(() => new Intl.PluralRules("en-US"));

const AND = madeOnUse(() => new Intl.ListFormat("en-US", { style: "long", type: "conjunction" }));

const OR = madeOnUse(() => new Intl.ListFormat("en-US", { style: "long", type: "disjunction" }));

function nounFor(count: number, noun: Noun): string {
  return PLURAL().select(count) === "one" ? noun.one : noun.many;
}

export function countWords(
  count: number,
  noun: Noun,
  options: { readonly grouped?: boolean } = {},
): string {
  return `${options.grouped === true ? formatCount(count) : count} ${nounFor(count, noun)}`;
}

export function andList(names: readonly string[]): string {
  return AND().format(names);
}

export function orList(names: readonly string[]): string {
  return OR().format(names);
}

type ListPart = { readonly item: number } | { readonly words: string };

function listParts(format: Intl.ListFormat, count: number): readonly ListPart[] {
  const keys = Array.from({ length: count }, (_, index) => String(index));

  return format
    .formatToParts(keys)
    .map((part) =>
      part.type === "element" ? { item: Number(part.value) } : { words: part.value },
    );
}

export function andListParts(count: number): readonly ListPart[] {
  return listParts(AND(), count);
}

export function orListParts(count: number): readonly ListPart[] {
  return listParts(OR(), count);
}

export const SIGNED_OUT_WORDS = "Sign in to use this page.";

export const BUILD_TOO_OLD_WORDS = `This ${PRODUCT_NAME} is older than the one now live`;

export function loadingWords(things: string): string {
  return `Loading ${things}`;
}

export function backToWords(place: string): string {
  return `Back to ${place}`;
}

export function noMatchWords(noun: Noun): string {
  return `No ${noun.many} match`;
}

export function noResultsForWords(query: string): string {
  return `No ${TERM.RESULT.many} for “${query.trim()}”`;
}

export const NO_RESULTS_HINT = "Check the spelling or try a new search.";

export function noneYetWords(noun: Noun): string {
  return `No ${noun.many} yet`;
}

export function readFailedWords(thing: string): string {
  return `Couldn't load ${thing}.`;
}

export function pasteCutWords(limit: number): string {
  return `Your paste was cut to fit the ${formatCount(limit)}-character limit.`;
}

export function showMoreWords(count: number): string {
  return `Show ${formatCount(count)} more`;
}

export function noSelectionWords(noun: Noun): string {
  return `No ${noun.one} selected`;
}

export const SHOW_MORE_WORDS = "Show more";

export const SHOW_LESS_WORDS = "Show less";

export const SELECTION_WORDS = {
  SELECTED: "Selected",
  CLEAR: "Clear",
  CLEAR_SELECTION: "Clear selection",
  SELECT_ALL: "Select all",
  SELECT_NONE: "Select none",
  DESELECT_ALL: "Deselect all",
  SELECT_ITEMS: "Select items",
} as const;

export const DISCARD_CHANGES_WORDS = {
  QUESTION: "Discard changes?",
  DISCARD: "Discard changes",
} as const;

const NEW_INBOX_ITEM: Noun = {
  one: `new ${TERM.INBOX_ITEM.one}`,
  many: `new ${TERM.INBOX_ITEM.many}`,
};

export function inboxArrivalWords(said: readonly string[]): string {
  const [only] = said;

  if (said.length === 1 && only !== undefined) return `New in your inbox: ${only}`;

  return `${countWords(said.length, NEW_INBOX_ITEM)} in your inbox`;
}

export function replyFromWords(agent: string, lead?: string): string {
  return lead === undefined || lead === "" ? `Reply from ${agent}` : `Reply from ${agent}: ${lead}`;
}

export const REFRESH_FAILED_WORDS = "Could not refresh";

export function offlineRefusedWords(count: number): string {
  return `Could not save ${countWords(count, { one: "change", many: "changes" })} you made offline.`;
}

export const ACT_UNREACHED_WORDS =
  "Could not connect. Check your internet connection and try again.";

export const SIGN_IN_FAILURE = {
  TIMED_OUT: "timed-out",
  BROWSER: "browser",
  ALREADY_WAITING: "already-waiting",
  REFUSED: "refused",
  OFFLINE: "offline",
  UNFINISHED: "unfinished",
} as const;

export type SignInFailure = (typeof SIGN_IN_FAILURE)[keyof typeof SIGN_IN_FAILURE];

export const SIGN_IN_FAILURE_WORDS = {
  [SIGN_IN_FAILURE.TIMED_OUT]: "Sign-in timed out waiting for your browser. Try again.",
  [SIGN_IN_FAILURE.BROWSER]: "Couldn't open the sign-in page in your browser. Try again.",
  [SIGN_IN_FAILURE.ALREADY_WAITING]:
    "A sign-in is already waiting in your browser. Finish it there, or try again later.",
  [SIGN_IN_FAILURE.REFUSED]: "The sign-in was declined in your browser. Try again.",
  [SIGN_IN_FAILURE.OFFLINE]: "You're offline. Connect to the internet, then sign in.",
  [SIGN_IN_FAILURE.UNFINISHED]: "Sign-in didn't finish. Try again.",
} as const satisfies Record<SignInFailure, string>;

export const CHIEF_OF_STAFF_WORDS = {
  MESSAGE: "Message Chief of Staff",
  ASK_TO_START: "Ask your Chief of Staff to start work.",
} as const;

export const PATH_OPENS = { TASK: "Open task", AGENT: "Open agent" } as const;
