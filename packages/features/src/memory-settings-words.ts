import { DAY_MS } from "@repo/runtime/vocabulary";
import { MEMORY_SAVE_FAILURE, type MemorySaveAnswerView } from "./agent-view.js";
import { MEMORY_BOUNDS, MEMORY_RECALL_WINDOW_DAYS, type MemorySummary } from "./memory-wire.js";
import { PRODUCT_NAME } from "./product-name.js";
import { countWords, loadingWords, readFailedWords, TERM } from "./words.js";

export const MEMORY_PAGE_WORDS = {
  READING: loadingWords(`${PRODUCT_NAME}'s memory`),
  FAILED: readFailedWords(`${PRODUCT_NAME}'s memory`),
  EMPTY: `${PRODUCT_NAME} hasn't remembered anything yet.`,
  FORGET_FAILED: "The memory could not be deleted. Try again.",
  NO_MATCH: "No memories match",
  SEARCH: "Search memories",
} as const;

export const MEMORY_SCOPE = {
  WORKSPACE: "workspace",
  MANAGER: "manager",
} as const;

export type MemoryScopeKind = (typeof MEMORY_SCOPE)[keyof typeof MEMORY_SCOPE];

export const MANAGER_MEMORY_WORDS = {
  CAPTION: "Only this Manager recalls these, including any you add here.",
  EMPTY: "This Manager hasn't remembered anything yet.",
} as const;

export const MEMORY_ACT = {
  EDIT: "Edit",
  FORGET: "Delete",
  COPY: "Copy text",
  PIN: "Pin",
  UNPIN: "Unpin",
} as const;

export const MEMORY_PINNED = "Pinned";

export const MEMORY_PINS_FULL = `This workspace already has ${MEMORY_BOUNDS.MAX_PINNED} pinned memories. Unpin one first.`;

export const ADD_MEMORY = "Add memory";

export const MEMORY_EDITOR_WORDS = {
  EDIT: "Edit memory",
  ADD: "New memory",
  PLACEHOLDER: "A fact your agents should remember",
  SAVE: "Save",
  GONE: "This memory no longer exists.",
  WORKSPACE_GONE: "That workspace is gone, or you're no longer a member of it.",
  TOO_LONG: `A memory holds at most ${MEMORY_BOUNDS.MAX_CHARS.toLocaleString("en-US")} characters.`,
} as const;

export const MEMORY_SAVE_FAILED = "The memory could not be saved. Try again.";

const MEMORY_SAVE_REFUSAL = {
  [MEMORY_SAVE_FAILURE.MEMORY_OFF]: "Memory isn't available in this workspace.",
  [MEMORY_SAVE_FAILURE.NOT_FOUND]: MEMORY_EDITOR_WORDS.GONE,
  [MEMORY_SAVE_FAILURE.MEMORY_CREDENTIAL]:
    "That looks like it holds a credential, which a memory never keeps.",
  [MEMORY_SAVE_FAILURE.MEMORY_FULL]: `This workspace holds ${MEMORY_BOUNDS.MAX_MEMORIES.toLocaleString("en-US")} memories, the most it can. Delete one first.`,
  [MEMORY_SAVE_FAILURE.UNANSWERED]: MEMORY_SAVE_FAILED,
  [MEMORY_SAVE_FAILURE.METHOD_NOT_ALLOWED]: MEMORY_SAVE_FAILED,
  [MEMORY_SAVE_FAILURE.ID_TAKEN]: MEMORY_SAVE_FAILED,
} as const satisfies Record<(typeof MEMORY_SAVE_FAILURE)[keyof typeof MEMORY_SAVE_FAILURE], string>;

export function memorySaveRefusal(
  answer: MemorySaveAnswerView,
  pinning = false,
): string | undefined {
  if (!("failure" in answer)) return undefined;

  return pinning && answer.failure === MEMORY_SAVE_FAILURE.MEMORY_FULL
    ? MEMORY_PINS_FULL
    : MEMORY_SAVE_REFUSAL[answer.failure];
}

export const MEMORY_UNRECALLED_WORDS = {
  NONE: "No recalls",
  LAST: "Last",
  NEVER: "Never recalled",
} as const;

export const MEMORY_RECALLS_WORDS = `Recalls count the last ${MEMORY_RECALL_WINDOW_DAYS} days`;

export const MEMORY_SAVED_WORDS = {
  SAVED: "Saved",
  BY: "by",
  FROM: "from",
  VIA: "via",
} as const;

export function recallsText(recalls: number): string {
  return countWords(recalls, { one: "recall", many: "recalls" }, { grouped: true });
}

export function memoriesByUse(memories: readonly MemorySummary[]): readonly MemorySummary[] {
  return [...memories].sort(
    (one, other) => other.recalls30d - one.recalls30d || other.updatedAt - one.updatedAt,
  );
}

export const MEMORY_VIEW = {
  ALL: "all",
  NEW: "new",
  UNUSED: "unused",
} as const;

export type MemoryView = (typeof MEMORY_VIEW)[keyof typeof MEMORY_VIEW];

export const MEMORY_VIEWS: readonly MemoryView[] = [
  MEMORY_VIEW.ALL,
  MEMORY_VIEW.NEW,
  MEMORY_VIEW.UNUSED,
];

export const MEMORY_VIEW_WORDS = {
  [MEMORY_VIEW.ALL]: "All",
  [MEMORY_VIEW.NEW]: "New",
  [MEMORY_VIEW.UNUSED]: "Unused",
} as const satisfies Record<MemoryView, string>;

const MEMORY_NEW_DAYS = 7;

function inView(memory: MemorySummary, view: MemoryView, now: number): boolean {
  if (view === MEMORY_VIEW.NEW) return memory.createdAt > now - MEMORY_NEW_DAYS * DAY_MS;

  if (view === MEMORY_VIEW.UNUSED) {
    return memory.recalls30d === 0 && memory.createdAt <= now - MEMORY_RECALL_WINDOW_DAYS * DAY_MS;
  }

  return true;
}

function lastUsed(memory: MemorySummary): number {
  return memory.lastRecalledAt ?? memory.createdAt;
}

function viewOrdered(
  memories: readonly MemorySummary[],
  view: MemoryView,
  now: number,
): readonly MemorySummary[] {
  if (view === MEMORY_VIEW.ALL) return memoriesByUse(memories);
  const listed = memories.filter((memory) => inView(memory, view, now));

  return view === MEMORY_VIEW.NEW
    ? listed.sort((one, other) => other.createdAt - one.createdAt)
    : listed.sort((one, other) => lastUsed(one) - lastUsed(other));
}

export function memoriesInView(
  memories: readonly MemorySummary[],
  view: MemoryView,
  now: number,
): readonly MemorySummary[] {
  const ordered = viewOrdered(memories, view, now);

  return [
    ...ordered.filter((memory) => memory.pinned === true),
    ...ordered.filter((memory) => memory.pinned !== true),
  ];
}

export function selectAllWords(count: number): string {
  return `Select all ${count.toLocaleString("en-US")}`;
}

const MEMORY_VIEW_CAPTION = {
  [MEMORY_VIEW.ALL]: `Most recalled first. Recalls count the last ${MEMORY_RECALL_WINDOW_DAYS} days.`,
  [MEMORY_VIEW.NEW]: `Saved in the last ${MEMORY_NEW_DAYS} days, newest first.`,
  [MEMORY_VIEW.UNUSED]: `No agent recalled these in the last ${MEMORY_RECALL_WINDOW_DAYS} days, the longest unused first.`,
} as const satisfies Record<MemoryView, string>;

const MEMORY_VIEW_PINNED_CAPTION = {
  [MEMORY_VIEW.ALL]: `Pinned first, then most recalled. Recalls count the last ${MEMORY_RECALL_WINDOW_DAYS} days.`,
  [MEMORY_VIEW.NEW]: `Saved in the last ${MEMORY_NEW_DAYS} days, pinned first, then newest.`,
  [MEMORY_VIEW.UNUSED]: `No agent recalled these in the last ${MEMORY_RECALL_WINDOW_DAYS} days, pinned first, then the longest unused.`,
} as const satisfies Record<MemoryView, string>;

export function memoryViewCaption(view: MemoryView, listed: readonly MemorySummary[]): string {
  return listed.some((memory) => memory.pinned === true)
    ? MEMORY_VIEW_PINNED_CAPTION[view]
    : MEMORY_VIEW_CAPTION[view];
}

export const MEMORY_VIEW_EMPTY = {
  [MEMORY_VIEW.ALL]: MEMORY_PAGE_WORDS.EMPTY,
  [MEMORY_VIEW.NEW]: `No memories saved in the last ${MEMORY_NEW_DAYS} days.`,
  [MEMORY_VIEW.UNUSED]: `Every memory older than ${MEMORY_RECALL_WINDOW_DAYS} days was recalled in the last ${MEMORY_RECALL_WINDOW_DAYS}.`,
} as const satisfies Record<MemoryView, string>;

export function forgetQuestion(
  count: number,
  left: number,
  scope: MemoryScopeKind = MEMORY_SCOPE.WORKSPACE,
) {
  const one = count === 1;
  const them = one ? "it" : "them";

  const body =
    scope === MEMORY_SCOPE.MANAGER
      ? `This Manager will no longer recall ${them}.`
      : `No agent will recall ${them} in any later task in this workspace, for anyone.`;

  const kept =
    left === 0
      ? ""
      : ` ${countWords(left, TERM.MEMORY)} you may not delete ${left === 1 ? "stays" : "stay"}.`;

  return {
    title: one ? "Delete this memory?" : `Delete ${countWords(count, TERM.MEMORY)}?`,
    body: `${body}${kept}`,
    verb: `${MEMORY_ACT.FORGET} ${one ? TERM.MEMORY.one : TERM.MEMORY.many}`,
    running: "Deleting",
  } as const;
}
