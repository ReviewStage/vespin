import type { NumberedAddress } from "@repo/features/link-grammar";
import { Predicate, Schema } from "effect";

export const TAB_WORDS = {
  INBOX: "Inbox",
  THREAD: "Thread",
  OVERVIEW: "Overview",
  NEW_AGENT: "New agent",
  AGENT: "Agent",
  PULL_REQUEST: "Pull request",
  TURN_CHANGES: "Turn changes",
  BROWSER: "Browser",
} as const;

export function pullRequestLabelOf(pullRequest: {
  readonly number: number;
  readonly title: string;
}): string {
  return `#${pullRequest.number} ${pullRequest.title}`;
}

export const STRIP_TAB_KIND = {
  WORD: "word",
  AGENT: "agent",
  TRANSCRIPT: "transcript",
  DRAFT: "draft",
  SUBAGENT: "subagent",
  FILE: "file",
  CHANGES: "changes",
  TURN_CHANGES: "turnChanges",
  TERMINAL: "terminal",
  LOCAL: "local",
  PAGE: "page",
  CLOUD_BROWSER: "cloudBrowser",
  THREAD: "thread",
  INBOX_THREAD: "inboxThread",
} as const;

export type StripTabKind = (typeof STRIP_TAB_KIND)[keyof typeof STRIP_TAB_KIND];

type ObjectStripTabKind = Exclude<StripTabKind, typeof STRIP_TAB_KIND.WORD>;

const OBJECT_STRIP_TAB_KINDS: readonly ObjectStripTabKind[] = Object.values(STRIP_TAB_KIND).filter(
  (kind): kind is ObjectStripTabKind => kind !== STRIP_TAB_KIND.WORD,
);

export interface AgentStripTab {
  readonly kind: typeof STRIP_TAB_KIND.AGENT;
  readonly agent: string;
}

export interface DraftStripTab {
  readonly kind: typeof STRIP_TAB_KIND.DRAFT;
  readonly draft: string;
}

interface SubagentDelegation {
  readonly agent: string;
  readonly task: string;
}

export interface SubagentStripTab {
  readonly kind: typeof STRIP_TAB_KIND.SUBAGENT;
  readonly subagent: string;
  readonly delegation?: SubagentDelegation;
}

export interface FileStripTab {
  readonly kind: typeof STRIP_TAB_KIND.FILE;
  readonly file: string;
}

export interface ChangesStripTab {
  readonly kind: typeof STRIP_TAB_KIND.CHANGES;
  readonly changes: NumberedAddress;
}

export interface TurnChangesStripTab {
  readonly kind: typeof STRIP_TAB_KIND.TURN_CHANGES;
  readonly turnChanges: string;
  readonly turn: string;
}

export interface TerminalStripTab {
  readonly kind: typeof STRIP_TAB_KIND.TERMINAL;
  readonly terminal: string;
  readonly shell: string;
  readonly title: string;
}

export interface LocalStripTab {
  readonly kind: typeof STRIP_TAB_KIND.LOCAL;
  readonly local: string;
  readonly shell: string;
  readonly title: string;
}

export interface PageStripTab {
  readonly kind: typeof STRIP_TAB_KIND.PAGE;
  readonly page: string;
}

export interface CloudBrowserStripTab {
  readonly kind: typeof STRIP_TAB_KIND.CLOUD_BROWSER;
  readonly cloudBrowser: string;
}

export interface TranscriptStripTab {
  readonly kind: typeof STRIP_TAB_KIND.TRANSCRIPT;
  readonly transcript: string;
}

export interface ThreadStripTab {
  readonly kind: typeof STRIP_TAB_KIND.THREAD;
  readonly thread: string;
  readonly manager: string;
}

export interface InboxThreadStripTab {
  readonly kind: typeof STRIP_TAB_KIND.INBOX_THREAD;
  readonly inboxThread: string;
  readonly agent: string;
}

type ObjectStripTab =
  | AgentStripTab
  | TranscriptStripTab
  | DraftStripTab
  | SubagentStripTab
  | FileStripTab
  | ChangesStripTab
  | TurnChangesStripTab
  | TerminalStripTab
  | LocalStripTab
  | PageStripTab
  | CloudBrowserStripTab
  | ThreadStripTab
  | InboxThreadStripTab;

export type StripTab = string | ObjectStripTab;

type StripTabOf<K extends StripTabKind> = K extends typeof STRIP_TAB_KIND.WORD
  ? string
  : Extract<ObjectStripTab, { readonly kind: K }>;

export type UntaggedStripTab<T extends StripTab = StripTab> = T extends ObjectStripTab
  ? Omit<T, "kind">
  : T;

export function agentTab(agent: string): AgentStripTab {
  return { kind: STRIP_TAB_KIND.AGENT, agent };
}

export function draftTab(draft: string): DraftStripTab {
  return { kind: STRIP_TAB_KIND.DRAFT, draft };
}

export function subagentTab(subagent: string, delegation?: SubagentDelegation): SubagentStripTab {
  return delegation === undefined
    ? { kind: STRIP_TAB_KIND.SUBAGENT, subagent }
    : { kind: STRIP_TAB_KIND.SUBAGENT, subagent, delegation };
}

export function fileTab(file: string): FileStripTab {
  return { kind: STRIP_TAB_KIND.FILE, file };
}

export function samePullRequestAddress(a: NumberedAddress, b: NumberedAddress): boolean {
  return a.number === b.number && a.repository.toLowerCase() === b.repository.toLowerCase();
}

export function changesTab(pullRequest: NumberedAddress): ChangesStripTab {
  return {
    kind: STRIP_TAB_KIND.CHANGES,
    changes: { repository: pullRequest.repository, number: pullRequest.number },
  };
}

export function turnChangesTab(turnChanges: string, turn: string): TurnChangesStripTab {
  return { kind: STRIP_TAB_KIND.TURN_CHANGES, turnChanges, turn };
}

export function terminalTab(terminal: string, shell: string, title: string): TerminalStripTab {
  return { kind: STRIP_TAB_KIND.TERMINAL, terminal, shell, title };
}

export function localTab(local: string, shell: string, title: string): LocalStripTab {
  return { kind: STRIP_TAB_KIND.LOCAL, local, shell, title };
}

export function pageTab(page: string): PageStripTab {
  return { kind: STRIP_TAB_KIND.PAGE, page };
}

export function cloudBrowserTab(cloudBrowser: string): CloudBrowserStripTab {
  return { kind: STRIP_TAB_KIND.CLOUD_BROWSER, cloudBrowser };
}

export function threadTab(thread: string, manager: string): ThreadStripTab {
  return { kind: STRIP_TAB_KIND.THREAD, thread, manager };
}

export function inboxThreadTab(inboxThread: string, agent: string): InboxThreadStripTab {
  return { kind: STRIP_TAB_KIND.INBOX_THREAD, inboxThread, agent };
}

export function stripTabKind(tab: StripTab): StripTabKind {
  return Predicate.isString(tab) ? STRIP_TAB_KIND.WORD : tab.kind;
}

export function taggedStripTab<T extends StripTab>(tab: T | UntaggedStripTab<T>): T | undefined {
  // SAFETY: a tab is a StripTab or an untagged one, whatever its `T`.
  const held = tab as StripTab | UntaggedStripTab;

  if (Predicate.isString(held) || "kind" in held) {
    // SAFETY: a word, or a tab already tagged, is the `T` it was handed as.
    return tab as T;
  }

  const kind = OBJECT_STRIP_TAB_KINDS.find((each) => each in held);

  // SAFETY: a tab keeps its kind of `T` through the tag, the field it was found to hold, which the compiler cannot follow.
  return kind === undefined ? undefined : ({ kind, ...held } as T);
}

export function storedStripTab<K extends ObjectStripTabKind, F extends Schema.Struct.Fields>(
  kind: K,
  fields: F,
) {
  return Schema.Struct({ kind: Schema.tagDefaultOmit(kind), ...fields });
}

export function followedAgent(
  tab: StripTab | undefined,
  column: { readonly shown: boolean; readonly covered: boolean },
): string | undefined {
  return column.shown &&
    !column.covered &&
    tab !== undefined &&
    !Predicate.isString(tab) &&
    tab.kind === STRIP_TAB_KIND.AGENT
    ? tab.agent
    : undefined;
}

const transcriptKeys = new Map<string, string>();

function transcriptKey(agentId: string): string {
  const held = transcriptKeys.get(agentId);

  if (held !== undefined) return held;
  const made = crypto.randomUUID();
  transcriptKeys.set(agentId, made);

  return made;
}

const pullRequestKeys = new Map<string, Map<number, string>>();

function pullRequestKey(pullRequest: NumberedAddress): string {
  const repository = pullRequest.repository.toLowerCase();
  const ofRepository = pullRequestKeys.get(repository) ?? new Map<number, string>();
  pullRequestKeys.set(repository, ofRepository);
  const held = ofRepository.get(pullRequest.number);

  if (held !== undefined) return held;
  const made = crypto.randomUUID();
  ofRepository.set(pullRequest.number, made);

  return made;
}

const turnKeys = new Map<string, Map<string, string>>();

function turnKey(agentId: string, turn: string): string {
  const ofAgent = turnKeys.get(agentId) ?? new Map<string, string>();
  turnKeys.set(agentId, ofAgent);
  const held = ofAgent.get(turn);

  if (held !== undefined) return held;
  const made = crypto.randomUUID();
  ofAgent.set(turn, made);

  return made;
}

interface TabIdentity<T extends StripTab> {
  readonly same: (a: T, b: T) => boolean;
  readonly key: (tab: T) => string;
  readonly agent: (tab: T) => string | undefined;
}

const NO_AGENT = (): undefined => undefined;

const TAB_IDENTITY = {
  [STRIP_TAB_KIND.WORD]: { same: (a, b) => a === b, key: (tab) => tab, agent: NO_AGENT },
  [STRIP_TAB_KIND.AGENT]: {
    same: (a, b) => a.agent === b.agent,
    key: (tab) => tab.agent,
    agent: (tab) => tab.agent,
  },
  [STRIP_TAB_KIND.TRANSCRIPT]: {
    same: (a, b) => a.transcript === b.transcript,
    key: (tab) => transcriptKey(tab.transcript),
    agent: NO_AGENT,
  },
  [STRIP_TAB_KIND.DRAFT]: {
    same: (a, b) => a.draft === b.draft,
    key: (tab) => tab.draft,
    agent: NO_AGENT,
  },
  [STRIP_TAB_KIND.SUBAGENT]: {
    same: (a, b) => a.subagent === b.subagent && a.delegation?.agent === b.delegation?.agent,
    key: (tab) => tab.subagent,
    agent: NO_AGENT,
  },
  [STRIP_TAB_KIND.FILE]: {
    same: (a, b) => a.file === b.file,
    key: (tab) => tab.file,
    agent: NO_AGENT,
  },
  [STRIP_TAB_KIND.CHANGES]: {
    same: (a, b) => samePullRequestAddress(a.changes, b.changes),
    key: (tab) => pullRequestKey(tab.changes),
    agent: NO_AGENT,
  },
  [STRIP_TAB_KIND.TURN_CHANGES]: {
    same: (a, b) => a.turnChanges === b.turnChanges && a.turn === b.turn,
    key: (tab) => turnKey(tab.turnChanges, tab.turn),
    agent: (tab) => tab.turnChanges,
  },
  [STRIP_TAB_KIND.TERMINAL]: {
    same: (a, b) => a.terminal === b.terminal && a.shell === b.shell,
    key: (tab) => tab.shell,
    agent: (tab) => tab.terminal,
  },
  [STRIP_TAB_KIND.LOCAL]: {
    same: (a, b) => a.local === b.local && a.shell === b.shell,
    key: (tab) => tab.shell,
    agent: (tab) => tab.local,
  },
  [STRIP_TAB_KIND.PAGE]: {
    same: (a, b) => a.page === b.page,
    key: (tab) => tab.page,
    agent: NO_AGENT,
  },
  [STRIP_TAB_KIND.CLOUD_BROWSER]: {
    same: (a, b) => a.cloudBrowser === b.cloudBrowser,
    key: (tab) => tab.cloudBrowser,
    agent: NO_AGENT,
  },
  [STRIP_TAB_KIND.THREAD]: {
    same: (a, b) => a.thread === b.thread && a.manager === b.manager,
    key: (tab) => tab.thread,
    agent: NO_AGENT,
  },
  [STRIP_TAB_KIND.INBOX_THREAD]: {
    same: (a, b) => a.inboxThread === b.inboxThread && a.agent === b.agent,
    key: (tab) => tab.inboxThread,
    agent: NO_AGENT,
  },
} as const satisfies { readonly [K in StripTabKind]: TabIdentity<StripTabOf<K>> };

function identityOf(tab: StripTab): TabIdentity<StripTab> {
  // SAFETY: each entry is read only with a tab of its own kind, which is what makes the widening sound.
  return TAB_IDENTITY[stripTabKind(tab)] as TabIdentity<StripTab>;
}

export function agentOfTab(tab: StripTab | undefined): string | undefined {
  return tab === undefined ? undefined : identityOf(tab).agent(tab);
}

export function sameTab(a: StripTab | undefined, b: StripTab | undefined): boolean {
  if (a === undefined || b === undefined) return false;

  return stripTabKind(a) === stripTabKind(b) && identityOf(a).same(a, b);
}

export function tabKey(tab: StripTab): string {
  return identityOf(tab).key(tab);
}

export function inTaskOrder<T>(
  drawn: readonly T[],
  order: readonly StripTab[],
  tabOf: (each: T) => StripTab,
): T[] {
  const placed = order.flatMap((tab) => drawn.filter((each) => sameTab(tabOf(each), tab)));

  return [...placed, ...drawn.filter((each) => !placed.includes(each))];
}

function wholeOrder<T extends StripTab>(was: readonly T[], strip: readonly T[]): T[] {
  return [...was, ...strip.filter((each) => !was.some((other) => sameTab(other, each)))];
}

export function openedOrder<T extends StripTab>(
  was: readonly T[],
  strip: readonly T[],
  tab: T,
): readonly T[] | undefined {
  if (strip.some((other) => sameTab(other, tab))) return undefined;

  return [...wholeOrder(was, strip).filter((other) => !sameTab(other, tab)), tab];
}

export function movedOrder<T extends StripTab>(
  was: readonly T[],
  strip: readonly T[],
  tab: T,
  to: number,
): readonly T[] | undefined {
  const all = wholeOrder(was, strip);
  const at = strip.findIndex((other) => sameTab(other, tab));
  const own = all.find((other) => sameTab(other, tab));

  if (at < 0 || to === at || own === undefined) return undefined;
  const before = strip.filter((other) => !sameTab(other, tab))[Math.max(0, to)];
  const rest = all.filter((other) => !sameTab(other, tab));
  const place = before === undefined ? -1 : rest.findIndex((other) => sameTab(other, before));

  return place < 0 ? [...rest, own] : [...rest.slice(0, place), own, ...rest.slice(place)];
}

export function viewedLast<T extends StripTab>(
  before: readonly T[],
  viewed: readonly T[],
  kept: number,
): readonly T[] | undefined {
  const others = before.filter((each) => !viewed.some((tab) => sameTab(tab, each)));
  const recent = [...others, ...viewed].slice(-kept);

  const same =
    recent.length === before.length &&
    recent.every((tab, at) => before[at] !== undefined && sameTab(tab, before[at]));

  return same ? undefined : recent;
}

export function replacementOf<T extends StripTab>(
  standing: readonly T[],
  recent: readonly T[],
  strip: readonly T[],
  tab: T,
): T | undefined {
  const viewed = recent.findLast((each) => standing.some((other) => sameTab(other, each)));

  if (viewed !== undefined) return viewed;
  const place = strip.findIndex((other) => sameTab(other, tab));

  return strip[place + 1] ?? strip[place - 1];
}

export interface ViewedAt<T extends StripTab> {
  readonly tab: T;
  readonly at: number;
}

export function viewedAtOf<T extends StripTab>(
  stamps: readonly ViewedAt<T>[],
  tab: T,
): number | undefined {
  return stamps.find((each) => sameTab(each.tab, tab))?.at;
}

export function stampedViewed<T extends StripTab>(
  before: readonly ViewedAt<T>[],
  viewed: readonly T[],
  standing: readonly T[],
  at: number,
  kept: number,
): readonly ViewedAt<T>[] | undefined {
  const unstamped = standing.filter((tab) => viewedAtOf(before, tab) === undefined);

  const fresh = [...viewed, ...unstamped].filter(
    (tab, place, all) =>
      viewedAtOf(before, tab) !== at && all.findIndex((other) => sameTab(other, tab)) === place,
  );

  if (fresh.length === 0) return undefined;
  const others = before.filter((each) => !fresh.some((tab) => sameTab(tab, each.tab)));
  const all = [...others, ...fresh.map((tab) => ({ tab, at }))];

  const loose = all
    .filter((each) => !standing.some((tab) => sameTab(tab, each.tab)))
    .slice(0, Math.max(0, all.length - kept));

  return all.filter((each) => !loose.includes(each));
}

export function withoutViewedAt<T extends StripTab>(
  stamps: readonly ViewedAt<T>[],
  tab: T,
): readonly ViewedAt<T>[] {
  return stamps.some((each) => sameTab(each.tab, tab))
    ? stamps.filter((each) => !sameTab(each.tab, tab))
    : stamps;
}

export function idleTabs<T extends StripTab>(
  strip: readonly T[],
  stamps: readonly ViewedAt<T>[],
  now: number,
  idle: number,
  keeps: (tab: T) => boolean,
): readonly T[] {
  return strip
    .filter((tab) => {
      const at = viewedAtOf(stamps, tab);

      return at !== undefined && now - at >= idle && !keeps(tab);
    })
    .toReversed();
}
