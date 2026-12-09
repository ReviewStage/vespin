import { type PagePlace, pagePlaceId, pagePlaceSchema } from "@repo/features/page-wire";
import type { CodeRef } from "@repo/features/task-wire";
import { CommentsIcon, DocumentIcon } from "@repo/ui";
import {
  type AgentStripTab,
  type ChangesStripTab,
  type CloudBrowserStripTab,
  cloudBrowserTab,
  type FileStripTab,
  fileTab,
  type InboxThreadStripTab,
  inTaskOrder,
  type LocalStripTab,
  movedOrder,
  openedOrder,
  type PageStripTab,
  replacementOf,
  STRIP_TAB_KIND,
  type StripTab,
  type SubagentStripTab,
  sameTab,
  stampedViewed,
  storedStripTab,
  TAB_WORDS,
  type TerminalStripTab,
  type ThreadStripTab,
  type TranscriptStripTab,
  type TurnChangesStripTab,
  type ViewedAt,
  viewedLast,
  withoutViewedAt,
} from "@repo/ui/tab-strip-model";
import { absurd, Option, Predicate, Schema, SchemaTransformation } from "effect";
import { InboxIcon } from "lucide-react";
import {
  useCallback,
  useContext,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import { SHELL_ROOM, type ShellRoom } from "../shell-room.js";
import {
  type ByPullRequest,
  NO_PULL_REQUESTS_KEPT,
  ofPullRequest,
  withPullRequest,
} from "./by-pull-request.js";
import { readSidePanelSession, writeSidePanelSession } from "./side-panel-session.js";
import {
  stripTabExpands,
  stripTabKept,
  stripTabPin,
  stripTabReopens,
  TAB_PIN,
  // oxlint-disable-next-line import/no-cycle -- held in tools/oxlint/vespin/cycle-baseline.json
} from "./strip-tab-kinds.js";
import {
  type FixedSidePanelTab,
  type PullRequestView,
  SIDE_PANEL_TAB,
  SIDE_PANEL_TABS,
  SIDE_PANEL_WIDTH,
} from "./task-tab-model.js";
import { type HeldShells, holdsShell, useOwnedShells } from "./terminal-held.js";
import { TERMINAL_KIND } from "./terminal-session.js";
import { TerminalsContext } from "./use-terminal-session.js";
import { useWindowAccount } from "./window-account.js";

export type SidePanelTab =
  | FixedSidePanelTab
  | TranscriptStripTab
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

export type ChangesKindTab = ChangesStripTab | TurnChangesStripTab;

export type FileReadPlace =
  | { readonly taskId: string }
  | { readonly workspaceId: string; readonly repository: string };

export interface FileReads {
  readonly place: FileReadPlace;
  readonly repository: string | null;
}

export interface OpenFile {
  readonly path: string;
  readonly range: { readonly startLine: number; readonly endLine: number } | undefined;
  readonly opened: number;
  readonly browsedOn?: string | undefined;
  readonly reads?: FileReads | undefined;
  readonly commit?: string | undefined;
  readonly back?: readonly FileVisit[];
  readonly forward?: readonly FileVisit[];
}

type FileVisit = Pick<OpenFile, "path" | "range" | "browsedOn" | "reads" | "commit">;

export const FILE_HISTORY_STEP = {
  BACK: "back",
  FORWARD: "forward",
} as const;

export type FileHistoryStep = (typeof FILE_HISTORY_STEP)[keyof typeof FILE_HISTORY_STEP];

interface SidePanelTabKind {
  label: string;
  icon: React.ComponentType;
}

export const SIDE_PANEL_TAB_KIND = {
  [SIDE_PANEL_TAB.DESCRIPTION]: { label: "Description", icon: DocumentIcon },
  [SIDE_PANEL_TAB.INBOX]: { label: TAB_WORDS.INBOX, icon: InboxIcon },
  [SIDE_PANEL_TAB.COMMENTS]: { label: "Comments", icon: CommentsIcon },
} as const satisfies Record<FixedSidePanelTab, SidePanelTabKind>;

const FIXED_TABS: ReadonlySet<StripTab> = new Set(SIDE_PANEL_TABS);

const RETIRED_KINDS: readonly FixedSidePanelTab[] = [SIDE_PANEL_TAB.INBOX, SIDE_PANEL_TAB.COMMENTS];

export const DRAWN_KINDS: readonly FixedSidePanelTab[] = SIDE_PANEL_TABS.filter(
  (kind) => kind !== SIDE_PANEL_TAB.DESCRIPTION && !RETIRED_KINDS.includes(kind),
);

function retiredKind(tab: SidePanelTab): boolean {
  return RETIRED_KINDS.some((kind) => kind === tab);
}

function isFixedTab(tab: SidePanelTab): tab is FixedSidePanelTab {
  return FIXED_TABS.has(tab);
}

const STORAGE_KEY = "app.sidePanel";

const RECENT_KEPT = 20;

const TASKS_KEPT = 500;

const VIEWED_KEPT = 50;

const sidePanelTabSchema = Schema.Literals(SIDE_PANEL_TABS);

function keptList<Item extends Schema.Codec<unknown, unknown>>(item: Item) {
  const reads = Schema.decodeUnknownOption(item);

  return Schema.Array(Schema.Unknown).pipe(
    Schema.decodeTo(
      Schema.Array(item),
      SchemaTransformation.transform({
        decode: (entries) =>
          // SAFETY: an entry is kept only where it decoded as `item`, so it stands in `item`'s encoded form.
          entries.filter((entry) => Option.isSome(reads(entry))) as readonly Item["Encoded"][],
        encode: (entries) => entries,
      }),
    ),
  );
}

function keptOne<Item extends Schema.Codec<unknown, unknown>>(item: Item) {
  const reads = Schema.decodeUnknownOption(item);

  return Schema.Unknown.pipe(
    Schema.decodeTo(
      Schema.UndefinedOr(item),
      SchemaTransformation.transform({
        decode: (entry) =>
          // SAFETY: the entry is kept only where it decoded as `item`, so it stands in `item`'s encoded form.
          (Option.isSome(reads(entry)) ? entry : undefined) as Item["Encoded"] | undefined,
        encode: (entry) => entry,
      }),
    ),
  );
}

const changesTabSchema = storedStripTab(STRIP_TAB_KIND.CHANGES, {
  changes: Schema.Struct({
    repository: Schema.String,
    number: Schema.Int.check(Schema.isGreaterThanOrEqualTo(1)),
  }),
});

const turnChangesTabSchema = storedStripTab(STRIP_TAB_KIND.TURN_CHANGES, {
  turnChanges: Schema.String,
  turn: Schema.String,
});

const changesKindTabSchema = Schema.Union([changesTabSchema, turnChangesTabSchema]);

const fileTabSchema = storedStripTab(STRIP_TAB_KIND.FILE, { file: Schema.String });

const transcriptTabSchema = storedStripTab(STRIP_TAB_KIND.TRANSCRIPT, {
  transcript: Schema.String,
});

const subagentTabSchema = storedStripTab(STRIP_TAB_KIND.SUBAGENT, {
  subagent: Schema.String,
  delegation: Schema.optionalKey(Schema.Struct({ agent: Schema.String, task: Schema.String })),
});

const threadTabSchema = storedStripTab(STRIP_TAB_KIND.THREAD, {
  thread: Schema.String,
  manager: Schema.String,
});

const inboxThreadTabSchema = storedStripTab(STRIP_TAB_KIND.INBOX_THREAD, {
  inboxThread: Schema.String,
  agent: Schema.String,
});

const openPageSchema = storedStripTab(STRIP_TAB_KIND.PAGE, {
  page: Schema.String,
  place: Schema.optional(pagePlaceSchema),
  shownOn: Schema.optional(Schema.String),
});

const fileVisitFields = {
  path: Schema.String,
  range: Schema.optional(Schema.Struct({ startLine: Schema.Number, endLine: Schema.Number })),
  browsedOn: Schema.optional(Schema.String),
  reads: Schema.optional(
    Schema.Struct({
      place: Schema.Union([
        Schema.Struct({ taskId: Schema.String }),
        Schema.Struct({ workspaceId: Schema.String, repository: Schema.String }),
      ]),
      repository: Schema.NullOr(Schema.String),
    }),
  ),
  commit: Schema.optional(Schema.String),
};

const fileVisitSchema = Schema.Struct(fileVisitFields);

const openFileSchema = Schema.Struct({
  ...fileVisitFields,
  opened: Schema.Number,
  back: Schema.optional(Schema.Array(fileVisitSchema)),
  forward: Schema.optional(Schema.Array(fileVisitSchema)),
});

const anyTabSchema = Schema.Union([sidePanelTabSchema, changesKindTabSchema]);

const reopenedTabSchema = Schema.Union([
  anyTabSchema,
  fileTabSchema,
  transcriptTabSchema,
  subagentTabSchema,
  threadTabSchema,
  inboxThreadTabSchema,
  storedStripTab(STRIP_TAB_KIND.PAGE, { page: Schema.String }),
  storedStripTab(STRIP_TAB_KIND.CLOUD_BROWSER, { cloudBrowser: Schema.String }),
]);

type ReopenedTab = typeof reopenedTabSchema.Type;

const PINS_KEPT = 100;

const pinnableTabSchema = Schema.Union([sidePanelTabSchema, fileTabSchema, changesTabSchema]);

const taskPinSchema = Schema.Struct({
  task: Schema.String,
  tab: pinnableTabSchema,
  label: Schema.String,
  at: Schema.Number,
  position: Schema.optionalKey(Schema.String),
});

type KeptPin = typeof taskPinSchema.Type;

export type PinnableTab = typeof pinnableTabSchema.Type;

export interface PinHolder {
  readonly task: string;
}

export function sameHolder(a: PinHolder, b: PinHolder): boolean {
  return a.task === b.task;
}

interface PinFields {
  readonly tab: PinnableTab;
  readonly label: string;
  readonly at: number;
  readonly position?: string;
}

type PinnedTab = PinFields & PinHolder;

interface AgentPin {
  readonly task: string;
  readonly tab: AgentStripTab;
  readonly label: string;
  readonly at: number;
  readonly position?: string;
  readonly model: string;
}

export type SidebarPin = PinnedTab | AgentPin;

const taskTabsSchema = Schema.Struct({
  opened: Schema.Array(sidePanelTabSchema),
  closed: Schema.Array(sidePanelTabSchema),
  recent: Schema.optional(keptList(anyTabSchema)),
  order: Schema.optional(keptList(anyTabSchema)),
  changes: Schema.optional(keptList(changesKindTabSchema)),
  viewedAt: Schema.optional(keptList(Schema.Struct({ tab: anyTabSchema, at: Schema.Number }))),
  panel: Schema.optional(Schema.Struct({ open: Schema.Boolean, width: Schema.Number })),
});

interface TaskTabs {
  readonly opened: readonly FixedSidePanelTab[];
  readonly closed: readonly FixedSidePanelTab[];
  readonly recent?: readonly SidePanelTab[] | undefined;
  readonly order?: readonly SidePanelTab[] | undefined;
  readonly changes?: readonly ChangesKindTab[] | undefined;
  readonly viewedAt?: readonly ViewedAt<SidePanelTab>[] | undefined;
  readonly owners?: readonly TabOwner[] | undefined;
  readonly panel?: TaskPanel | undefined;
}

interface TaskPanel {
  readonly open: boolean;
  readonly width: number;
}

interface TabOwner {
  readonly tab: SidePanelTab;
  readonly agent: string;
}

const sidePanelStateSchema = Schema.Struct({
  open: Schema.Boolean,
  tabs: Schema.Array(sidePanelTabSchema),
  tab: Schema.optional(keptOne(anyTabSchema)),
  width: Schema.Number,
  tasks: Schema.optional(Schema.Record(Schema.String, taskTabsSchema)),
  pins: Schema.optional(keptList(taskPinSchema)),
});

const sessionTaskTabsSchema = Schema.Struct({
  ...taskTabsSchema.fields,
  recent: Schema.optional(keptList(reopenedTabSchema)),
  order: Schema.optional(keptList(reopenedTabSchema)),
  viewedAt: Schema.optional(keptList(Schema.Struct({ tab: reopenedTabSchema, at: Schema.Number }))),
  owners: Schema.optional(
    keptList(Schema.Struct({ tab: reopenedTabSchema, agent: Schema.String })),
  ),
});

const sessionSidePanelSchema = Schema.Struct({
  ...sidePanelStateSchema.fields,
  tab: Schema.optional(keptOne(reopenedTabSchema)),
  tasks: Schema.optional(Schema.Record(Schema.String, sessionTaskTabsSchema)),
  subagents: Schema.optional(keptList(subagentTabSchema)),
  transcripts: Schema.optional(keptList(transcriptTabSchema)),
  threads: Schema.optional(keptList(threadTabSchema)),
  inboxThreads: Schema.optional(keptList(inboxThreadTabSchema)),
  files: Schema.optional(keptList(openFileSchema)),
  pages: Schema.optional(keptList(openPageSchema)),
  openedCloudBrowsers: Schema.optional(Schema.Array(Schema.String)),
});

export type SidePanelState = typeof sidePanelStateSchema.Type;

type SessionSidePanel = typeof sessionSidePanelSchema.Type;

export interface StagedSidePanel extends Omit<SidePanelState, "tab"> {
  readonly tab?: SidePanelState["tab"] | FileStripTab | PageStripTab | TerminalStripTab;
  readonly files?: readonly OpenFile[];
  readonly pages?: readonly OpenPage[];
  readonly terminals?: readonly TerminalStripTab[];
  readonly pullRequestViews?: ByPullRequest<PullRequestView>;
}

interface HeldState extends Omit<SidePanelState, "tabs" | "tab" | "tasks" | "pins"> {
  readonly tabs: readonly FixedSidePanelTab[];
  readonly tab?: SidePanelTab | undefined;
  readonly subagents: readonly SubagentStripTab[];
  readonly transcripts: readonly TranscriptStripTab[];
  readonly threads: readonly ThreadStripTab[];
  readonly inboxThreads: readonly InboxThreadStripTab[];
  readonly files: readonly OpenFile[];
  readonly pages: readonly OpenPage[];
  readonly terminals: readonly TerminalStripTab[];
  readonly locals: readonly LocalStripTab[];
  readonly openedCloudBrowsers: readonly string[];
  readonly lastTerminals: Readonly<Record<string, string>>;
  readonly pullRequestViews: ByPullRequest<PullRequestView>;
  readonly tasks: Readonly<Record<string, TaskTabs>>;
  readonly pins: readonly PinnedTab[];
}

const NO_CHOICES: TaskTabs = { opened: [], closed: [] };

const storedSidePanel = Schema.fromJsonString(sidePanelStateSchema);
const decodeStored = Schema.decodeUnknownOption(storedSidePanel);
const encodeStored = Schema.encodeSync(storedSidePanel);

const storedSession = Schema.fromJsonString(sessionSidePanelSchema);
const decodeSession = Schema.decodeUnknownOption(storedSession);
const encodeSession = Schema.encodeSync(storedSession);

const FIRST_LAUNCH: SidePanelState = {
  open: false,
  tabs: SIDE_PANEL_TABS,
  width: SIDE_PANEL_WIDTH.DEFAULT,
};

export interface SidePanelControl {
  open: boolean;
  stop: string | undefined;
  besideFeed: boolean;
  toggleAsked: boolean;
  fullScreen: boolean;
  fullScreenOnly: boolean;
  expands: boolean;
  newTabAsked: boolean;
  tabs: readonly FixedSidePanelTab[];
  order: readonly SidePanelTab[];
  closedTabs: readonly FixedSidePanelTab[];
  used: readonly FixedSidePanelTab[];
  pins: readonly PinnedTab[];
  subagents: readonly SubagentStripTab[];
  files: readonly OpenFile[];
  changes: readonly ChangesKindTab[];
  pages: readonly OpenPage[];
  terminals: readonly TerminalStripTab[];
  locals: readonly LocalStripTab[];
  lastTerminal: string | undefined;
  pullRequestViews: ByPullRequest<PullRequestView>;
  onPullRequestView: (tab: ChangesStripTab, view: PullRequestView) => void;
  strip: readonly SidePanelTab[];
  tab: SidePanelTab | undefined;
  width: number;
  opened: number;
  onToggle: () => void;
  onSetOpen: (open: boolean) => void;
  onToggleFullScreen: () => void;
  onNewTab: () => void;
  onToggleAskedAnswered: () => void;
  onNewTabAnswered: () => void;
  onChoose: (tab: SidePanelTab) => void;
  onOpen: (tab: SidePanelTab, place?: PagePlace) => void;
  agent: string | undefined;
  ownerOf: (taskId: string, tab: SidePanelTab) => string | undefined;
  onShow: (taskId: string, tab: SidePanelTab) => void;
  onCarry: () => void;
  onClose: (tab: SidePanelTab) => void;
  onCloseOn: (taskId: string, tab: FixedSidePanelTab) => void;
  onMove: (tab: SidePanelTab, to: number) => void;
  onReopen: (tab: SidePanelTab, at: number, file: OpenFile | undefined) => void;
  onPin: (holder: PinHolder, tab: PinnableTab, label: string) => void;
  onUnpin: (holder: PinHolder, tab: PinnableTab) => void;
  onPlacePins: (places: ReadonlyMap<number, string | undefined>) => void;
  onOpenFile: (ref: CodeRef, commit?: string, reads?: FileReads) => void;
  onBrowseFile: (from: string | undefined, path: string, newTab: boolean) => void;
  onFileHistory: (from: string, step: FileHistoryStep) => void;
  onResize: (width: number) => void;
  viewedAt: readonly ViewedAt<SidePanelTab>[];
  onViewedAt: (
    taskId: string,
    viewed: readonly SidePanelTab[],
    standing: readonly SidePanelTab[],
    at: number,
  ) => void;
}

function clampWidth(width: number): number {
  return Math.max(SIDE_PANEL_WIDTH.MIN, Math.round(width));
}

export type TaskHolds = Partial<Record<FixedSidePanelTab, boolean | undefined>>;

export interface OpenTask {
  id: string | undefined;
  holds: TaskHolds;
  bare?: true | undefined;
  files?: FileReads | undefined;
  pages?: PagePlace | undefined;
  stop?: string | undefined;
  agent?: string | undefined;
  threads?: true | undefined;
}

export interface DrawnTabs {
  task: OpenTask;
  agents: readonly string[] | undefined;
  subagents: readonly string[];
  files: readonly string[];
  pages: readonly string[];
  taskAgents: readonly string[] | undefined;
  heldAgents?: readonly string[] | undefined;
  cloudBrowsers?: readonly string[] | undefined;
  shells?: HeldShells | undefined;
  cloudBrowserAgents?: ReadonlyMap<string, string> | undefined;
}

function placeOf(task: Pick<OpenTask, "id" | "stop">): string | undefined {
  return task.id ?? task.stop;
}

function taskTabs(held: HeldState, taskId: string | undefined): TaskTabs {
  return taskId === undefined ? NO_CHOICES : (held.tasks[taskId] ?? NO_CHOICES);
}

export interface OpenPage extends PageStripTab {
  readonly place?: PagePlace | undefined;
  readonly shownOn?: string | undefined;
}

const NO_PAGES: readonly string[] = [];

const NO_CHANGES: readonly ChangesKindTab[] = [];

const NO_OPEN_FILES: readonly OpenFile[] = [];

const NO_INBOX_THREADS: readonly InboxThreadStripTab[] = [];

const NO_FIXED: readonly FixedSidePanelTab[] = [];

const NO_ORDER: readonly SidePanelTab[] = [];

const NO_STAMPS: readonly ViewedAt<SidePanelTab>[] = [];

function orderOn(held: HeldState, taskId: string | undefined): readonly SidePanelTab[] {
  return taskTabs(held, taskId).order ?? NO_ORDER;
}

function drawnFixed(held: HeldState, task: OpenTask): readonly FixedSidePanelTab[] {
  if (task.bare === true) return NO_FIXED;
  const chosen = taskTabs(held, placeOf(task));

  const open = held.tabs.filter(
    (tab) =>
      DRAWN_KINDS.includes(tab) &&
      (chosen.opened.includes(tab) || (!chosen.closed.includes(tab) && task.holds[tab] === true)),
  );

  return inTaskOrder(open, orderOn(held, placeOf(task)), (tab) => tab);
}

function withTaskTabs(
  held: HeldState,
  taskId: string | undefined,
  change: (was: TaskTabs) => TaskTabs,
): HeldState {
  if (taskId === undefined) return held;
  const was = taskTabs(held, taskId);
  const choice = change(was);

  if (choice === was) return held;
  const kept = Object.entries(held.tasks).filter(([task]) => task !== taskId);

  return {
    ...held,
    tasks: Object.fromEntries([...kept, [taskId, choice] as const].slice(-TASKS_KEPT)),
  };
}

function withPanelKept(held: HeldState, taskId: string): HeldState {
  return withTaskTabs(held, taskId, (was) => {
    const { panel } = was;

    if (panel === undefined && !held.open) return was;

    if (panel?.open === held.open && panel.width === held.width) return was;

    return { ...was, panel: { open: held.open, width: held.width } };
  });
}

function withPanelOf(held: HeldState, taskId: string | undefined): HeldState {
  const panel = taskTabs(held, taskId).panel;
  const open = panel?.open ?? false;
  const width = panel?.width ?? held.width;

  return held.open === open && held.width === width ? held : { ...held, open, width };
}

function withChoice(
  held: HeldState,
  taskId: string | undefined,
  tab: FixedSidePanelTab,
  opened: boolean,
): HeldState {
  return withTaskTabs(held, taskId, (was) => {
    if ((opened ? was.opened : was.closed).includes(tab)) return was;

    const others = {
      ...was,
      opened: was.opened.filter((each) => each !== tab),
      closed: was.closed.filter((each) => each !== tab),
    };

    return opened
      ? { ...others, opened: [...others.opened, tab] }
      : { ...others, closed: [...others.closed, tab] };
  });
}

export function isPinnable(tab: StripTab): tab is PinnableTab {
  return stripTabPin(tab) === TAB_PIN.SIDEBAR;
}

function pinOf(pin: PinnedTab, holder: PinHolder, tab: PinnableTab): boolean {
  return sameHolder(pin, holder) && sameTab(pin.tab, tab);
}

function withPin(
  held: HeldState,
  holder: PinHolder,
  tab: PinnableTab,
  label: string,
  at: number,
): HeldState {
  if (held.pins.some((each) => pinOf(each, holder, tab))) return held;
  const newest = held.pins[0]?.at ?? Number.NEGATIVE_INFINITY;
  const pinned: PinnedTab = { ...holder, tab, label, at: Math.max(at, newest + 1) };

  return { ...held, pins: [pinned, ...held.pins].slice(0, PINS_KEPT) };
}

function withoutPin(held: HeldState, holder: PinHolder, tab: PinnableTab): HeldState {
  if (!held.pins.some((each) => pinOf(each, holder, tab))) return held;

  return { ...held, pins: held.pins.filter((each) => !pinOf(each, holder, tab)) };
}

function withPinsPlaced(
  held: HeldState,
  places: ReadonlyMap<number, string | undefined>,
): HeldState {
  const pins = held.pins.map((pin) => {
    if (!places.has(pin.at)) return pin;
    const position = places.get(pin.at);

    if (position === pin.position) return pin;
    const { position: _placed, ...unplaced } = pin;

    return position === undefined ? unplaced : { ...pin, position };
  });

  return pins.every((pin, at) => pin === held.pins[at]) ? held : { ...held, pins };
}

function withViewed(
  held: HeldState,
  taskId: string | undefined,
  viewed: readonly SidePanelTab[],
): HeldState {
  return withTaskTabs(held, taskId, (was) => {
    const recent = viewedLast(was.recent ?? [], viewed, RECENT_KEPT);

    return recent === undefined ? was : { ...was, recent };
  });
}

function withoutViewed(held: HeldState, taskId: string | undefined, tab: SidePanelTab): HeldState {
  const { recent = [], viewedAt = NO_STAMPS } = taskTabs(held, taskId);
  const stamps = withoutViewedAt(viewedAt, tab);

  if (!recent.some((each) => sameTab(each, tab)) && stamps === viewedAt) return held;

  return withTaskTabs(held, taskId, (was) => ({
    ...was,
    recent: recent.filter((each) => !sameTab(each, tab)),
    ...(stamps === viewedAt ? undefined : { viewedAt: stamps }),
  }));
}

function withViewedAt(
  held: HeldState,
  taskId: string | undefined,
  viewed: readonly SidePanelTab[],
  standing: readonly SidePanelTab[],
  at: number,
): HeldState {
  return withTaskTabs(held, taskId, (was) => {
    const viewedAt = stampedViewed(was.viewedAt ?? NO_STAMPS, viewed, standing, at, VIEWED_KEPT);

    return viewedAt === undefined ? was : { ...was, viewedAt };
  });
}

function withChangesOpened(
  held: HeldState,
  taskId: string | undefined,
  tab: ChangesKindTab,
): HeldState {
  return withTaskTabs(held, taskId, (was) => {
    const open = was.changes ?? NO_CHANGES;

    return open.some((each) => sameTab(each, tab)) ? was : { ...was, changes: [...open, tab] };
  });
}

function withTab(
  held: HeldState,
  tab: SidePanelTab,
  taskId: string | undefined,
  bare = false,
): HeldState {
  const opened = withTabHeld(held, tab, taskId, bare);

  const open =
    !Predicate.isString(tab) && tab.kind === STRIP_TAB_KIND.SUBAGENT
      ? held.subagents.find((each) => sameTab(each, tab))
      : undefined;

  const chosen = open ?? tab;

  return opened === held && chosen === held.tab ? held : { ...opened, tab: chosen };
}

function withTabHeld(
  held: HeldState,
  tab: SidePanelTab,
  taskId: string | undefined,
  bare: boolean,
): HeldState {
  if (isFixedTab(tab)) return bare ? held : withChoice(held, taskId, tab, true);

  switch (tab.kind) {
    case STRIP_TAB_KIND.CHANGES:
    case STRIP_TAB_KIND.TURN_CHANGES:
      return withChangesOpened(held, taskId, tab);
    case STRIP_TAB_KIND.SUBAGENT:
      return held.subagents.some((each) => sameTab(each, tab))
        ? held
        : { ...held, subagents: [...held.subagents, tab] };
    case STRIP_TAB_KIND.FILE:
      return held.files.some((each) => each.path === tab.file)
        ? held
        : {
            ...held,
            files: [
              ...held.files,
              { path: tab.file, range: undefined, opened: 0, browsedOn: taskId },
            ],
          };
    case STRIP_TAB_KIND.PAGE:
      return held.pages.some((each) => sameTab(each, tab))
        ? held
        : { ...held, pages: [...held.pages, tab] };
    case STRIP_TAB_KIND.TRANSCRIPT:
      return held.transcripts.some((each) => sameTab(each, tab))
        ? held
        : { ...held, transcripts: [...held.transcripts, tab] };
    case STRIP_TAB_KIND.THREAD:
      return held.threads.some((each) => sameTab(each, tab))
        ? held
        : { ...held, threads: [...held.threads, tab] };
    case STRIP_TAB_KIND.INBOX_THREAD:
      return held.inboxThreads.some((each) => sameTab(each, tab))
        ? held
        : { ...held, inboxThreads: [...held.inboxThreads, tab] };
    case STRIP_TAB_KIND.TERMINAL: {
      const terminals = held.terminals.some((each) => sameTab(each, tab))
        ? held.terminals
        : [...held.terminals, tab];

      const lastTerminals =
        taskId !== undefined && held.lastTerminals[taskId] !== tab.terminal
          ? { ...held.lastTerminals, [taskId]: tab.terminal }
          : held.lastTerminals;

      return terminals === held.terminals && lastTerminals === held.lastTerminals
        ? held
        : { ...held, terminals, lastTerminals };
    }

    case STRIP_TAB_KIND.LOCAL:
      return held.locals.some((each) => sameTab(each, tab))
        ? held
        : { ...held, locals: [...held.locals, tab] };
    case STRIP_TAB_KIND.CLOUD_BROWSER:
      return held.openedCloudBrowsers.includes(tab.cloudBrowser)
        ? held
        : { ...held, openedCloudBrowsers: [...held.openedCloudBrowsers, tab.cloudBrowser] };
    default:
      return absurd(tab);
  }
}

function withPagePlaced(
  held: HeldState,
  tab: SidePanelTab,
  place: PagePlace | undefined,
  beside?: { readonly place: PagePlace; readonly on: string },
): HeldState {
  if (Predicate.isString(tab) || tab.kind !== STRIP_TAB_KIND.PAGE) return held;

  if (place === undefined && beside === undefined) return held;
  const standing = held.pages.find((each) => sameTab(each, tab));

  if (standing === undefined) return held;

  if (beside !== undefined) {
    const placed = { ...standing, place: beside.place, shownOn: beside.on };

    return { ...held, pages: held.pages.map((each) => (each === standing ? placed : each)) };
  }

  if (standing.place !== undefined) return held;
  const pages = held.pages.map((each) => (each === standing ? { ...each, place } : each));

  return { ...held, pages };
}

function withShownPlaced(
  held: HeldState,
  pagePlace: PagePlace | undefined,
  reads: FileReads | undefined,
): HeldState {
  const { tab } = held;

  if (tab === undefined || isFixedTab(tab)) return held;

  switch (tab.kind) {
    case STRIP_TAB_KIND.PAGE:
      return withPagePlaced(held, tab, pagePlace);
    case STRIP_TAB_KIND.FILE: {
      if (reads === undefined) return held;

      const files = held.files.map((each) =>
        each.path === tab.file && each.reads === undefined ? { ...each, reads } : each,
      );

      return { ...held, files };
    }

    case STRIP_TAB_KIND.TRANSCRIPT:
    case STRIP_TAB_KIND.THREAD:
    case STRIP_TAB_KIND.INBOX_THREAD:
    case STRIP_TAB_KIND.SUBAGENT:
    case STRIP_TAB_KIND.CHANGES:
    case STRIP_TAB_KIND.TURN_CHANGES:
    case STRIP_TAB_KIND.TERMINAL:
    case STRIP_TAB_KIND.LOCAL:
    case STRIP_TAB_KIND.CLOUD_BROWSER:
      return held;
    default:
      return absurd(tab);
  }
}

function withShownCarried(held: HeldState, on: string): HeldState {
  const { tab } = held;

  if (tab === undefined || isFixedTab(tab)) return held;

  switch (tab.kind) {
    case STRIP_TAB_KIND.PAGE: {
      const pages = held.pages.map((each) =>
        sameTab(each, tab) ? { ...each, shownOn: on } : each,
      );

      return { ...held, pages };
    }

    case STRIP_TAB_KIND.FILE: {
      const files = held.files.map((each) =>
        each.path === tab.file ? { ...each, browsedOn: on } : each,
      );

      return { ...held, files };
    }

    case STRIP_TAB_KIND.TRANSCRIPT:
    case STRIP_TAB_KIND.THREAD:
    case STRIP_TAB_KIND.INBOX_THREAD:
    case STRIP_TAB_KIND.SUBAGENT:
    case STRIP_TAB_KIND.CHANGES:
    case STRIP_TAB_KIND.TURN_CHANGES:
    case STRIP_TAB_KIND.TERMINAL:
    case STRIP_TAB_KIND.LOCAL:
    case STRIP_TAB_KIND.CLOUD_BROWSER:
      return held;
    default:
      return absurd(tab);
  }
}

function rangeOf(ref: CodeRef): OpenFile["range"] {
  return ref.startLine === undefined || ref.endLine === undefined
    ? undefined
    : { startLine: ref.startLine, endLine: ref.endLine };
}

function withFileOpened(
  held: HeldState,
  ref: CodeRef,
  commit: string | undefined,
  taskId: string | undefined,
  reads: FileReads | undefined,
): HeldState {
  const standing = held.files.find((each) => each.path === ref.path);

  const opened: OpenFile = {
    path: ref.path,
    range: rangeOf(ref),
    opened: (standing?.opened ?? 0) + 1,
    browsedOn: taskId,
    reads,
    ...(commit === undefined ? undefined : { commit }),
    ...(standing?.back === undefined ? undefined : { back: standing.back }),
    ...(standing?.forward === undefined ? undefined : { forward: standing.forward }),
  };

  const files =
    standing === undefined
      ? [...held.files, opened]
      : held.files.map((each) => (each === standing ? opened : each));

  return { ...held, files, tab: fileTab(ref.path), open: true };
}

function withOpenFileChosen(
  held: HeldState,
  open: OpenFile,
  drawn: DrawnTabs,
  taskId: string | undefined,
  reads: FileReads | undefined,
): HeldState {
  const tab: SidePanelTab = fileTab(open.path);

  const drawnHere = drawn.files.includes(open.path)
    ? held
    : {
        ...held,
        files: held.files.map((each) =>
          each === open ? { ...each, browsedOn: taskId, reads } : each,
        ),
      };

  const chosen = withTabLast(withChosenViewed(drawnHere, tab, drawn), tab, drawn);

  return { ...withTab(chosen, tab, taskId), open: true };
}

function withFileShown(
  held: HeldState,
  path: string,
  drawn: DrawnTabs,
  taskId: string | undefined,
  reads: FileReads | undefined,
): HeldState {
  const open = held.files.find((each) => each.path === path);

  if (open !== undefined) return withOpenFileChosen(held, open, drawn, taskId, reads);
  const tab: SidePanelTab = fileTab(path);
  const placed = withTabLast(withChosenViewed(held, tab, drawn), tab, drawn);

  return withFileBrowsed(placed, taskId, undefined, path, reads);
}

function visitOf(file: OpenFile): FileVisit {
  const { path, range, browsedOn, reads, commit } = file;

  return { path, range, browsedOn, reads, commit };
}

function withFileStepped(
  held: HeldState,
  taskId: string | undefined,
  from: OpenFile,
  step: FileHistoryStep,
): HeldState {
  const back = from.back ?? [];
  const forward = from.forward ?? [];
  const to = step === FILE_HISTORY_STEP.BACK ? back.at(-1) : forward.at(-1);

  if (to === undefined) return held;

  const stepped: OpenFile = {
    ...to,
    opened: 1,
    back: step === FILE_HISTORY_STEP.BACK ? back.slice(0, -1) : [...back, visitOf(from)],
    forward: step === FILE_HISTORY_STEP.BACK ? [...forward, visitOf(from)] : forward.slice(0, -1),
  };

  const files = held.files.map((each) => (each === from ? stepped : each));
  const placed = withFileInPlace(held, taskId, from.path, to.path);

  return { ...placed, files, tab: fileTab(to.path), open: true };
}

function withFileBrowsed(
  held: HeldState,
  taskId: string | undefined,
  from: OpenFile | undefined,
  to: string,
  reads: FileReads | undefined,
): HeldState {
  const browsed: OpenFile = {
    path: to,
    range: undefined,
    opened: 1,
    browsedOn: taskId,
    reads,
    ...(from === undefined ? undefined : { back: [...(from.back ?? []), visitOf(from)] }),
  };

  const files =
    from === undefined
      ? [...held.files, browsed]
      : held.files.map((each) => (each === from ? browsed : each));

  const placed = from === undefined ? held : withFileInPlace(held, taskId, from.path, to);

  return { ...placed, files, tab: fileTab(to), open: true };
}

export function drawsSubagent(
  tab: SubagentStripTab,
  drawn: Pick<DrawnTabs, "agents" | "subagents">,
): boolean {
  if (tab.delegation === undefined) return drawn.subagents.includes(tab.subagent);

  return drawn.agents === undefined || drawn.agents.includes(tab.delegation.agent);
}

export function drawsChanges(
  tab: ChangesKindTab,
  drawn: Pick<DrawnTabs, "taskAgents" | "heldAgents">,
): boolean {
  if (tab.kind === STRIP_TAB_KIND.CHANGES) return true;
  const held = drawn.heldAgents ?? drawn.taskAgents;

  return held === undefined || held.includes(tab.turnChanges);
}

function drawsTranscript(
  tab: TranscriptStripTab,
  drawn: Pick<DrawnTabs, "taskAgents" | "task">,
): boolean {
  return drawn.task.bare === true && drawn.taskAgents?.includes(tab.transcript) === true;
}

function drawsThread(tab: ThreadStripTab, drawn: Pick<DrawnTabs, "task">): boolean {
  return (
    drawsInboxThread(drawn) ||
    (drawn.task.bare === true && drawn.task.id === undefined && drawn.task.stop === tab.manager)
  );
}

function drawsInboxThread(drawn: Pick<DrawnTabs, "task">): boolean {
  return drawn.task.bare === true && drawn.task.threads === true;
}

export function drawsTerminal(
  tab: TerminalStripTab,
  drawn: Pick<DrawnTabs, "taskAgents" | "shells">,
): boolean {
  return (
    drawn.taskAgents?.includes(tab.terminal) === true &&
    (drawn.shells === undefined ||
      holdsShell(drawn.shells, TERMINAL_KIND.CLOUD, tab.terminal, tab.shell))
  );
}

export function drawsLocal(
  tab: LocalStripTab,
  drawn: Pick<DrawnTabs, "taskAgents" | "shells">,
): boolean {
  return (
    drawn.taskAgents?.includes(tab.local) === true &&
    (drawn.shells === undefined ||
      holdsShell(drawn.shells, TERMINAL_KIND.LOCAL, tab.local, tab.shell))
  );
}

function drawnFiles(held: HeldState, drawn: DrawnTabs): readonly string[] {
  return held.files.flatMap((each) => (drawn.files.includes(each.path) ? [each.path] : []));
}

function drawnChanges(held: HeldState, drawn: DrawnTabs): readonly ChangesKindTab[] {
  return (taskTabs(held, placeOf(drawn.task)).changes ?? NO_CHANGES).filter((each) =>
    drawsChanges(each, drawn),
  );
}

const cloudBrowserTabs = new Map<string, CloudBrowserStripTab>();

function cloudBrowserTabOf(id: string): CloudBrowserStripTab {
  const held = cloudBrowserTabs.get(id);

  if (held !== undefined) return held;
  const made = cloudBrowserTab(id);
  cloudBrowserTabs.set(id, made);

  return made;
}

function drawnCloudBrowsers(held: HeldState, drawn: DrawnTabs): readonly CloudBrowserStripTab[] {
  return (drawn.cloudBrowsers ?? [])
    .filter((id) => held.openedCloudBrowsers.includes(id))
    .map(cloudBrowserTabOf);
}

function drawnSubagents(held: HeldState, drawn: DrawnTabs): readonly SubagentStripTab[] {
  return held.subagents.filter((each) => drawsSubagent(each, drawn));
}

function agentOwnerOf(tab: SidePanelTab, drawn: DrawnTabs): string | undefined {
  if (isFixedTab(tab)) return undefined;

  switch (tab.kind) {
    case STRIP_TAB_KIND.TURN_CHANGES:
      return tab.turnChanges;
    case STRIP_TAB_KIND.TERMINAL:
      return tab.terminal;
    case STRIP_TAB_KIND.LOCAL:
      return tab.local;
    case STRIP_TAB_KIND.TRANSCRIPT:
      return tab.transcript;
    case STRIP_TAB_KIND.SUBAGENT:
      return tab.delegation?.agent;
    case STRIP_TAB_KIND.CLOUD_BROWSER:
      return drawn.cloudBrowserAgents?.get(tab.cloudBrowser);
    case STRIP_TAB_KIND.CHANGES:
    case STRIP_TAB_KIND.FILE:
    case STRIP_TAB_KIND.PAGE:
    case STRIP_TAB_KIND.THREAD:
    case STRIP_TAB_KIND.INBOX_THREAD:
      return undefined;
    default:
      return absurd(tab);
  }
}

function ownerOf(held: HeldState, drawn: DrawnTabs, tab: SidePanelTab): string | undefined {
  const opened = (taskTabs(held, placeOf(drawn.task)).owners ?? []).find((each) =>
    sameTab(each.tab, tab),
  );

  return opened?.agent ?? agentOwnerOf(tab, drawn);
}

function ownedHere(held: HeldState, drawn: DrawnTabs, tab: SidePanelTab): boolean {
  const agent = drawn.task.agent;

  if (agent === undefined) return true;
  const owner = ownerOf(held, drawn, tab);

  return owner === undefined || owner === agent;
}

function withOwner(
  held: HeldState,
  drawn: DrawnTabs,
  tab: SidePanelTab,
  agent: string | undefined,
): HeldState {
  if (agent === undefined || ownerOf(held, drawn, tab) === agent) return held;
  const own = agentOwnerOf(tab, drawn) === agent;

  return withTaskTabs(held, placeOf(drawn.task), (was) => {
    const others = (was.owners ?? []).filter((each) => !sameTab(each.tab, tab));

    if (own && others.length === (was.owners ?? []).length) return was;

    return { ...was, owners: own ? others : [...others, { tab, agent }] };
  });
}

function withOwnerMoved(
  held: HeldState,
  taskId: string | undefined,
  from: string,
  to: string,
): HeldState {
  const was = fileTab(from);

  return withTaskTabs(held, taskId, (tabs) =>
    tabs.owners?.some((each) => sameTab(each.tab, was)) === true
      ? {
          ...tabs,
          owners: tabs.owners.map((each) =>
            sameTab(each.tab, was) ? { ...each, tab: fileTab(to) } : each,
          ),
        }
      : tabs,
  );
}

function withoutOwner(held: HeldState, taskId: string | undefined, tab: SidePanelTab): HeldState {
  return withTaskTabs(held, taskId, (was) =>
    was.owners?.some((each) => sameTab(each.tab, tab)) === true
      ? { ...was, owners: was.owners.filter((each) => !sameTab(each.tab, tab)) }
      : was,
  );
}

const DRAWN_OF_KIND: Readonly<
  Record<
    Exclude<SidePanelTab, FixedSidePanelTab>["kind"],
    (held: HeldState, drawn: DrawnTabs) => readonly SidePanelTab[]
  >
> = {
  [STRIP_TAB_KIND.TRANSCRIPT]: (held, drawn) =>
    held.transcripts.filter((each) => drawsTranscript(each, drawn)),
  [STRIP_TAB_KIND.THREAD]: (held, drawn) => held.threads.filter((each) => drawsThread(each, drawn)),
  [STRIP_TAB_KIND.INBOX_THREAD]: (held, drawn) =>
    drawsInboxThread(drawn) ? held.inboxThreads : NO_INBOX_THREADS,
  [STRIP_TAB_KIND.SUBAGENT]: drawnSubagents,
  [STRIP_TAB_KIND.FILE]: (held, drawn) => drawnFiles(held, drawn).map((file) => fileTab(file)),
  [STRIP_TAB_KIND.CHANGES]: (held, drawn) =>
    drawnChanges(held, drawn).filter((each) => each.kind === STRIP_TAB_KIND.CHANGES),
  [STRIP_TAB_KIND.TURN_CHANGES]: (held, drawn) =>
    drawnChanges(held, drawn).filter((each) => each.kind === STRIP_TAB_KIND.TURN_CHANGES),
  [STRIP_TAB_KIND.PAGE]: (held, drawn) =>
    held.pages.filter((each) => drawn.pages.includes(each.page)),
  [STRIP_TAB_KIND.TERMINAL]: (held, drawn) =>
    held.terminals.filter((each) => drawsTerminal(each, drawn)),
  [STRIP_TAB_KIND.LOCAL]: (held, drawn) => held.locals.filter((each) => drawsLocal(each, drawn)),
  [STRIP_TAB_KIND.CLOUD_BROWSER]: drawnCloudBrowsers,
};

function stripOf(held: HeldState, drawn: DrawnTabs): readonly SidePanelTab[] {
  const kinds = [
    ...drawnFixed(held, drawn.task),
    ...Object.values(DRAWN_OF_KIND).flatMap((drawnOf) => drawnOf(held, drawn)),
  ].filter((tab) => ownedHere(held, drawn, tab));

  return inTaskOrder(kinds, orderOn(held, placeOf(drawn.task)), (tab) => tab);
}

function fallbackTabs(held: HeldState, drawn: DrawnTabs): readonly SidePanelTab[] {
  const fixed = drawnFixed(held, drawn.task);
  const strip = stripOf(held, drawn);
  const recent = taskTabs(held, placeOf(drawn.task)).recent ?? [];
  const head = recent.findLast((viewed) => strip.some((tab) => sameTab(tab, viewed))) ?? strip[0];

  const ahead =
    head === undefined || isFixedTab(head)
      ? undefined
      : orderOn(held, placeOf(drawn.task)).find((tab) => sameTab(tab, head));

  return ahead === undefined ? fixed : [ahead, ...fixed];
}

function shownIn(held: HeldState, drawn: DrawnTabs): SidePanelTab | undefined {
  const kept = held.tab !== undefined && ownedHere(held, drawn, held.tab) ? held.tab : undefined;

  return shownTab(kept, fallbackTabs(held, drawn), drawn, drawnChanges(held, drawn));
}

function withChosenViewed(held: HeldState, tab: SidePanelTab, drawn: DrawnTabs): HeldState {
  const shown = shownIn(held, drawn);
  const viewed = shown === undefined || sameTab(shown, tab) ? [tab] : [shown, tab];

  return withViewed(held, placeOf(drawn.task), viewed);
}

function withTabLetGo(held: HeldState, tab: SidePanelTab, drawn: DrawnTabs): HeldState | undefined {
  if (isFixedTab(tab)) {
    if (!drawnFixed(held, drawn.task).includes(tab)) return undefined;

    return drawn.task.bare === true ? held : withChoice(held, placeOf(drawn.task), tab, false);
  }

  switch (tab.kind) {
    case STRIP_TAB_KIND.TRANSCRIPT:
      return { ...held, transcripts: held.transcripts.filter((each) => !sameTab(each, tab)) };
    case STRIP_TAB_KIND.THREAD:
      return { ...held, threads: held.threads.filter((each) => !sameTab(each, tab)) };
    case STRIP_TAB_KIND.INBOX_THREAD:
      return { ...held, inboxThreads: held.inboxThreads.filter((each) => !sameTab(each, tab)) };
    case STRIP_TAB_KIND.SUBAGENT:
      return held.subagents.some((each) => sameTab(each, tab))
        ? { ...held, subagents: held.subagents.filter((each) => !sameTab(each, tab)) }
        : undefined;
    case STRIP_TAB_KIND.CHANGES:
    case STRIP_TAB_KIND.TURN_CHANGES:
      return withTaskTabs(held, placeOf(drawn.task), (was) => ({
        ...was,
        changes: (was.changes ?? NO_CHANGES).filter((each) => !sameTab(each, tab)),
      }));
    case STRIP_TAB_KIND.PAGE:
      return { ...held, pages: held.pages.filter((each) => !sameTab(each, tab)) };
    case STRIP_TAB_KIND.TERMINAL:
      return { ...held, terminals: held.terminals.filter((each) => !sameTab(each, tab)) };
    case STRIP_TAB_KIND.LOCAL:
      return { ...held, locals: held.locals.filter((each) => !sameTab(each, tab)) };
    case STRIP_TAB_KIND.CLOUD_BROWSER:
      return {
        ...held,
        openedCloudBrowsers: held.openedCloudBrowsers.filter((each) => each !== tab.cloudBrowser),
      };
    case STRIP_TAB_KIND.FILE:
      return { ...held, files: held.files.filter((each) => each.path !== tab.file) };
    default:
      return absurd(tab);
  }
}

function withoutTab(held: HeldState, tab: SidePanelTab, drawn: DrawnTabs): HeldState {
  const closed = withTabLetGo(held, tab, drawn);

  if (closed === undefined) return held;
  const place = placeOf(drawn.task);
  const forgotten = withoutOwner(withoutViewed(closed, place, tab), place, tab);
  const left = stripOf(forgotten, drawn);

  const shut =
    drawn.task.agent === undefined && left.length === 0 && stripOf(held, drawn).length > 0;

  const kept = shut ? { ...forgotten, open: false } : forgotten;
  const shown = shownIn(held, drawn);

  if (shown === undefined || !sameTab(shown, tab)) return kept;
  const recent = taskTabs(kept, placeOf(drawn.task)).recent ?? [];
  const replacement = replacementOf(left, recent, stripOf(held, drawn), tab);

  return { ...kept, tab: replacement };
}

function withFileAsked(
  held: HeldState,
  ref: CodeRef,
  commit: string | undefined,
  drawn: DrawnTabs,
  taskId: string | undefined,
  reads: FileReads | undefined,
): HeldState {
  if (ref.startLine === undefined && commit === undefined) {
    return withFileShown(held, ref.path, drawn, taskId, reads);
  }

  const tab: SidePanelTab = fileTab(ref.path);

  return withFileOpened(
    withTabLast(withChosenViewed(held, tab, drawn), tab, drawn),
    ref,
    commit,
    taskId,
    reads,
  );
}

function withTabAt(held: HeldState, tab: SidePanelTab, to: number, drawn: DrawnTabs): HeldState {
  const place = placeOf(drawn.task);
  const order = movedOrder(orderOn(held, place), stripOf(held, drawn), tab, to);

  return order === undefined
    ? held
    : withTaskTabs(held, place, (choices) => ({ ...choices, order }));
}

function withTabLast(held: HeldState, tab: SidePanelTab, drawn: DrawnTabs): HeldState {
  const place = placeOf(drawn.task);
  const order = openedOrder(orderOn(held, place), stripOf(held, drawn), tab);

  return order === undefined
    ? held
    : withTaskTabs(held, place, (choices) => ({ ...choices, order }));
}

function absentOn(held: HeldState, choices: TaskTabs, tab: SidePanelTab): boolean {
  if (isFixedTab(tab)) return choices.closed.includes(tab);

  switch (tab.kind) {
    case STRIP_TAB_KIND.CHANGES:
    case STRIP_TAB_KIND.TURN_CHANGES:
      return !(choices.changes ?? NO_CHANGES).some((each) => sameTab(each, tab));
    case STRIP_TAB_KIND.FILE:
      return !held.files.some((each) => each.path === tab.file);
    case STRIP_TAB_KIND.TRANSCRIPT:
    case STRIP_TAB_KIND.THREAD:
    case STRIP_TAB_KIND.INBOX_THREAD:
    case STRIP_TAB_KIND.SUBAGENT:
    case STRIP_TAB_KIND.PAGE:
    case STRIP_TAB_KIND.TERMINAL:
    case STRIP_TAB_KIND.LOCAL:
    case STRIP_TAB_KIND.CLOUD_BROWSER:
      return false;
    default:
      return absurd(tab);
  }
}

function withTabLastOn(held: HeldState, taskId: string, tab: SidePanelTab): HeldState {
  const choices = taskTabs(held, taskId);

  if (!absentOn(held, choices, tab)) return held;
  const others = held.tabs.filter((each) => !sameTab(each, tab));
  const order = openedOrder(orderOn(held, taskId), others, tab);

  return order === undefined
    ? held
    : withTaskTabs(held, taskId, (choices) => ({ ...choices, order }));
}

function withFileInPlace(
  held: HeldState,
  taskId: string | undefined,
  from: string,
  to: string,
): HeldState {
  const order = orderOn(held, taskId);

  const fileOf = (tab: SidePanelTab) =>
    !Predicate.isString(tab) && tab.kind === STRIP_TAB_KIND.FILE ? tab.file : undefined;

  if (!order.some((tab) => fileOf(tab) === from || fileOf(tab) === to)) return held;
  const others = order.filter((tab) => fileOf(tab) !== to);

  return withTaskTabs(held, taskId, (choices) => ({
    ...choices,
    order: others.map((tab) => (fileOf(tab) === from ? fileTab(to) : tab)),
  }));
}

function currentTasks(tasks: SessionSidePanel["tasks"]): HeldState["tasks"] {
  return Object.fromEntries(
    Object.entries(tasks ?? {}).map(
      ([task, { opened, closed, recent, order, changes, viewedAt, owners, panel }]) => [
        task,
        {
          opened,
          closed,
          ...(owners === undefined ? undefined : { owners }),
          ...(panel === undefined ? undefined : { panel }),
          ...(recent === undefined ? undefined : { recent }),
          ...(order === undefined ? undefined : { order }),
          ...(changes === undefined ? undefined : { changes }),
          ...(viewedAt === undefined
            ? undefined
            : {
                viewedAt,
              }),
        },
      ],
    ),
  );
}

function heldPin(pin: KeptPin): PinnedTab[] {
  const { tab } = pin;

  if (retiredKind(tab)) return [];
  const { label, at, position } = pin;
  const fields = position === undefined ? { tab, label, at } : { tab, label, at, position };

  return [{ ...fields, task: pin.task }];
}

type KeptFile = NonNullable<SessionSidePanel["files"]>[number];

function heldVisit<Visit extends Pick<KeptFile, "range">>(
  visit: Visit,
): Visit & Pick<OpenFile, "range"> {
  return { ...visit, range: visit.range };
}

function heldFile({ back, forward, ...file }: KeptFile): OpenFile {
  return {
    ...heldVisit(file),
    ...(back === undefined ? undefined : { back: back.map(heldVisit) }),
    ...(forward === undefined ? undefined : { forward: forward.map(heldVisit) }),
  };
}

function settled(state: SessionSidePanel): HeldState {
  const { tab } = state;
  const pins: readonly KeptPin[] = state.pins ?? [];

  return {
    ...state,
    tabs: [...new Set([SIDE_PANEL_TAB.DESCRIPTION, ...state.tabs, ...SIDE_PANEL_TABS])],
    tab,
    width: clampWidth(state.width),
    subagents: state.subagents ?? [],
    transcripts: state.transcripts ?? [],
    threads: state.threads ?? [],
    inboxThreads: state.inboxThreads ?? [],
    files: (state.files ?? []).map(heldFile),
    pages: state.pages ?? [],
    terminals: [],
    locals: [],
    openedCloudBrowsers: state.openedCloudBrowsers ?? [],
    lastTerminals: {},
    pullRequestViews: NO_PULL_REQUESTS_KEPT,
    tasks: currentTasks(state.tasks),
    pins: pins.flatMap(heldPin).toSorted((a, b) => b.at - a.at),
  };
}

function stagesOpened(
  tab: NonNullable<StagedSidePanel["tab"]>,
): tab is FileStripTab | PageStripTab | TerminalStripTab {
  if (Predicate.isString(tab)) return false;

  switch (tab.kind) {
    case STRIP_TAB_KIND.FILE:
    case STRIP_TAB_KIND.PAGE:
    case STRIP_TAB_KIND.TERMINAL:
      return true;
    case STRIP_TAB_KIND.CHANGES:
    case STRIP_TAB_KIND.TURN_CHANGES:
      return false;
    default:
      return absurd(tab);
  }
}

function stagedHeld(staged: StagedSidePanel): HeldState {
  const {
    tab,
    files = [],
    pages = [],
    terminals = [],
    pullRequestViews = NO_PULL_REQUESTS_KEPT,
    ...kept
  } = staged;

  const opened = tab !== undefined && stagesOpened(tab);
  const held = settled(opened ? kept : { ...kept, tab });

  return { ...held, ...(opened ? { tab } : undefined), files, pages, terminals, pullRequestViews };
}

function keptChoice(tab: SidePanelTab): tab is FixedSidePanelTab | ChangesKindTab {
  return stripTabKept(tab).sidePanel;
}

function reopensChoice(tab: SidePanelTab): tab is ReopenedTab {
  return stripTabReopens(tab);
}

function storedTasks<Kept extends ReopenedTab>(
  tasks: HeldState["tasks"],
  keeps: (tab: SidePanelTab) => tab is Kept,
) {
  const kept = (tabs: readonly SidePanelTab[]) => {
    const each = tabs.filter(keeps);

    return each.length === 0 ? undefined : each;
  };

  return Object.fromEntries(
    Object.entries(tasks).map(
      ([task, { opened, closed, recent = [], order = [], changes, viewedAt = [], panel }]) => {
        const stamps = viewedAt.flatMap(({ tab, at }) => (keeps(tab) ? [{ tab, at }] : []));

        return [
          task,
          {
            opened,
            closed,
            recent: kept(recent),
            order: kept(order),
            changes: changes === undefined || changes.length === 0 ? undefined : changes,
            viewedAt: stamps.length === 0 ? undefined : stamps,
            panel,
          },
        ] as const;
      },
    ),
  );
}

function stored(state: HeldState): SidePanelState {
  const kept = {
    open: state.open,
    tabs: state.tabs,
    width: state.width,
    tasks: storedTasks(state.tasks, keptChoice),
    pins: state.pins,
  };

  const tab = state.tab;

  return tab !== undefined && keptChoice(tab) ? { ...kept, tab } : kept;
}

function storedForSession(state: HeldState): SessionSidePanel {
  const tasks = Object.fromEntries(
    Object.entries(storedTasks(state.tasks, reopensChoice)).map(([task, tabs]) => {
      const owners = (state.tasks[task]?.owners ?? []).flatMap(({ tab, agent }) =>
        reopensChoice(tab) ? [{ tab, agent }] : [],
      );

      return [task, owners.length === 0 ? tabs : { ...tabs, owners }];
    }),
  );

  const { tab } = state;

  return {
    ...stored(state),
    ...(tab !== undefined && reopensChoice(tab) ? { tab } : undefined),
    tasks,
    subagents: state.subagents,
    transcripts: state.transcripts,
    threads: state.threads,
    inboxThreads: state.inboxThreads,
    files: state.files,
    pages: state.pages,
    openedCloudBrowsers: state.openedCloudBrowsers,
  };
}

function storedText(): string | null {
  try {
    return window.localStorage.getItem(STORAGE_KEY);
  } catch {
    return null;
  }
}

function withSessionTabs(shared: SidePanelState, session: SessionSidePanel): SessionSidePanel {
  const tasks = Object.fromEntries([
    ...Object.entries(session.tasks ?? {}),
    ...Object.entries(shared.tasks ?? {}).map(([task, tabs]) => {
      const own = session.tasks?.[task];

      return [
        task,
        own === undefined
          ? tabs
          : {
              ...tabs,
              recent: own.recent,
              order: own.order,
              viewedAt: own.viewedAt,
              owners: own.owners,
            },
      ] as const;
    }),
  ]);

  const { tab, subagents, transcripts, threads, inboxThreads, files, pages } = session;

  return {
    ...shared,
    ...(tab === undefined ? undefined : { tab }),
    tasks,
    subagents,
    transcripts,
    threads,
    inboxThreads,
    files,
    pages,
    openedCloudBrowsers: session.openedCloudBrowsers,
  };
}

function readStored(): HeldState {
  const shared = Option.getOrElse(decodeStored(storedText()), () => FIRST_LAUNCH);
  const session = decodeSession(readSidePanelSession());

  return settled(
    Option.match(session, {
      onNone: () => shared,
      onSome: (kept) => withSessionTabs(shared, kept),
    }),
  );
}

function shownTab(
  kept: SidePanelTab | undefined,
  tabs: readonly SidePanelTab[],
  drawn: Omit<DrawnTabs, "plan">,
  changes: readonly ChangesKindTab[],
): SidePanelTab | undefined {
  if (kept === undefined) return tabs[0];

  return keptDrawn(kept, tabs, drawn, changes) ? kept : tabs[0];
}

function keptDrawn(
  kept: SidePanelTab,
  tabs: readonly SidePanelTab[],
  drawn: Omit<DrawnTabs, "plan">,
  changes: readonly ChangesKindTab[],
): boolean {
  if (isFixedTab(kept)) return tabs.includes(kept);

  switch (kept.kind) {
    case STRIP_TAB_KIND.FILE:
      return drawn.files.includes(kept.file);
    case STRIP_TAB_KIND.TRANSCRIPT:
      return drawsTranscript(kept, drawn);
    case STRIP_TAB_KIND.THREAD:
      return drawsThread(kept, drawn);
    case STRIP_TAB_KIND.INBOX_THREAD:
      return drawsInboxThread(drawn);
    case STRIP_TAB_KIND.CHANGES:
    case STRIP_TAB_KIND.TURN_CHANGES:
      return changes.some((each) => sameTab(each, kept));
    case STRIP_TAB_KIND.PAGE:
      return drawn.pages.includes(kept.page);
    case STRIP_TAB_KIND.TERMINAL:
      return drawsTerminal(kept, drawn);
    case STRIP_TAB_KIND.LOCAL:
      return drawsLocal(kept, drawn);
    case STRIP_TAB_KIND.CLOUD_BROWSER:
      return drawn.cloudBrowsers === undefined || drawn.cloudBrowsers.includes(kept.cloudBrowser);
    case STRIP_TAB_KIND.SUBAGENT:
      return drawsSubagent(kept, drawn);
    default:
      return absurd(kept);
  }
}

const HELD_KINDS = SIDE_PANEL_TABS.filter((tab) => !retiredKind(tab));

function sameHolds(a: TaskHolds, b: TaskHolds): boolean {
  return SIDE_PANEL_TABS.every((tab) => a[tab] === b[tab]);
}

function arrived(was: TaskHolds, now: TaskHolds): boolean {
  return HELD_KINDS.some((tab) => was[tab] !== true && now[tab] === true);
}

interface PanelAsk {
  task: string;
  tab: SidePanelTab;
  carry: boolean;
  from: string | undefined;
}

interface PanelStand {
  kept: HeldState;
  moved: HeldState | undefined;
  fullScreen: boolean;
  newTabAsked: boolean;
  toggleAskedOn: string | undefined;
  seen: OpenTask;
  asked: PanelAsk | undefined;
  carrying: boolean;
  opened: number;
  standing: string | undefined;
  lastAgents: ReadonlyMap<string, string>;
}

interface PanelArrival {
  task: OpenTask;
  stop: string | undefined;
  place: string | undefined;
  keptOn: string | undefined;
  shownFor: (held: HeldState, holds: TaskHolds) => SidePanelTab | undefined;
}

interface PanelStore {
  now: () => PanelStand;
  told: () => object;
  write: (next: PanelStand) => void;
  settle: (next: PanelStand) => void;
  subscribe: (reader: () => void) => () => void;
}

function makePanelStore(first: PanelStand): PanelStore {
  const readers = new Set<() => void>();
  let stand = first;
  let told = {};

  return {
    now: () => stand,
    told: () => told,
    write: (next) => {
      if (next === stand) return;
      stand = next;
      told = {};

      for (const reader of readers) reader();
    },
    settle: (next) => {
      stand = next;
    },
    subscribe: (reader) => {
      readers.add(reader);

      return () => readers.delete(reader);
    },
  };
}

function heldOf(stand: PanelStand, stage: HeldState | undefined): HeldState {
  return stage === undefined ? stand.kept : (stand.moved ?? stage);
}

function withHeld(stand: PanelStand, stage: HeldState | undefined, held: HeldState): PanelStand {
  if (held === heldOf(stand, stage)) return stand;

  return stage === undefined ? { ...stand, kept: held } : { ...stand, moved: held };
}

function withSeen(stand: PanelStand, stage: HeldState | undefined, at: PanelArrival): PanelStand {
  const { seen, asked } = stand;
  const { task } = at;

  if (
    seen.id === task.id &&
    placeOf(seen) === at.place &&
    seen.bare === task.bare &&
    seen.threads === task.threads &&
    sameHolds(seen.holds, task.holds)
  ) {
    return stand;
  }

  const held = heldOf(stand, stage);

  const before =
    seen.id === task.id && arrived(seen.holds, task.holds)
      ? at.shownFor(held, seen.holds)
      : undefined;

  const after = at.shownFor(held, task.holds);

  const awaited =
    asked !== undefined &&
    asked.task === task.id &&
    held.tab !== undefined &&
    sameTab(asked.tab, held.tab);

  const restored =
    !awaited && before !== undefined && (after === undefined || !sameTab(before, after))
      ? { ...held, tab: before }
      : held;

  return { ...withHeld(stand, stage, restored), seen: task };
}

function withLastAgent(stand: PanelStand, task: OpenTask): PanelStand {
  const { id, agent } = task;

  if (id === undefined || agent === undefined || stand.lastAgents.get(id) === agent) return stand;

  return { ...stand, lastAgents: new Map(stand.lastAgents).set(id, agent) };
}

function passingOf(stand: PanelStand, taskId: string | undefined): PanelAsk | undefined {
  const { asked } = stand;

  return asked?.carry === true && asked.task !== taskId ? asked : undefined;
}

function withStanding(
  stand: PanelStand,
  stage: HeldState | undefined,
  at: PanelArrival,
): PanelStand {
  const { stop, place, keptOn } = at;
  const taskId = at.task.id;

  if (stand.standing === stop) return stand;

  const { asked, carrying } = stand;
  const passing = passingOf(stand, taskId);
  const settled = { ...stand, standing: stop };

  if (carrying) {
    const carried = { ...settled, carrying: false };

    return place === undefined
      ? carried
      : withHeld(carried, stage, withShownCarried(heldOf(carried, stage), place));
  }

  if (asked?.carry === true && asked.task === taskId) {
    return { ...settled, asked: { ...asked, carry: false } };
  }

  if (passing !== undefined && passing.from !== stop) return settled;

  const left = passing === undefined ? settled : { ...settled, asked: undefined };

  return withHeld(left, stage, withPanelOf(heldOf(left, stage), keptOn));
}

function withPlaceKept(
  stand: PanelStand,
  stage: HeldState | undefined,
  at: PanelArrival,
): PanelStand {
  const { keptOn } = at;

  if (keptOn === undefined || stand.carrying || passingOf(stand, at.task.id) !== undefined) {
    return stand;
  }

  return withHeld(stand, stage, withPanelKept(heldOf(stand, stage), keptOn));
}

function unasked(stand: PanelStand): PanelStand {
  return stand.asked === undefined ? stand : { ...stand, asked: undefined };
}

function openedOnce(stand: PanelStand): PanelStand {
  return { ...stand, opened: stand.opened + 1 };
}

function arrive(stand: PanelStand, stage: HeldState | undefined, at: PanelArrival): PanelStand {
  const seen = withSeen(stand, stage, at);
  const standing = withStanding(withLastAgent(seen, at.task), stage, at);

  return withPlaceKept(standing, stage, at);
}

function withAsksSettled(stand: PanelStand, shown: boolean, place: string | undefined): PanelStand {
  const { fullScreen, newTabAsked, toggleAskedOn } = stand;
  const hidden = !shown && (fullScreen || newTabAsked);
  const toggleLapsed = toggleAskedOn !== undefined && (shown || toggleAskedOn !== place);

  if (!hidden && !toggleLapsed) return stand;

  return {
    ...stand,
    ...(hidden ? { fullScreen: false, newTabAsked: false } : undefined),
    ...(toggleLapsed ? { toggleAskedOn: undefined } : undefined),
  };
}

export function useSidePanel(
  staged: StagedSidePanel | undefined,
  task: OpenTask,
  agents?: readonly string[] | undefined,
  subagents: readonly string[] = [],
  pages: readonly string[] = NO_PAGES,
  taskAgents?: readonly string[] | undefined,
  room: ShellRoom = SHELL_ROOM.WIDE,
  cloudBrowsers?: readonly string[] | undefined,
  heldAgents?: readonly string[] | undefined,
  cloudBrowserAgents?: ReadonlyMap<string, string> | undefined,
): SidePanelControl {
  const stage = useMemo(() => (staged === undefined ? undefined : stagedHeld(staged)), [staged]);
  const taskId = task.id;
  const place = placeOf(task);
  const { files: fileReads, pages: pagePlace } = task;
  const stop = task.stop ?? taskId;
  const narrow = room === SHELL_ROOM.NARROW;
  const keptOn = (task.stop === undefined || taskId === undefined) && !narrow ? place : undefined;

  const [store] = useState(() =>
    makePanelStore({
      kept: readStored(),
      moved: undefined,
      fullScreen: false,
      newTabAsked: false,
      toggleAskedOn: undefined,
      seen: task,
      asked: undefined,
      carrying: false,
      opened: 0,
      standing: stop,
      lastAgents: new Map(),
    }),
  );

  useSyncExternalStore(store.subscribe, store.told, store.told);
  const raw = store.now();
  const shells = useOwnedShells(useContext(TerminalsContext).held, useWindowAccount());

  const shownFor = (held: HeldState, holds: TaskHolds) => {
    const files =
      place === undefined
        ? []
        : held.files.flatMap((each) => (each.browsedOn === place ? [each.path] : []));

    const beside = held.pages.flatMap((each) =>
      each.shownOn === place && !pages.includes(each.page) ? [each.page] : [],
    );

    return shownIn(held, {
      task: { id: taskId, stop: task.stop, holds, agent: task.agent },
      agents,
      subagents,
      files,
      pages: beside.length === 0 ? pages : [...pages, ...beside],
      taskAgents,
      heldAgents,
      cloudBrowsers,
      shells,
      cloudBrowserAgents,
    });
  };

  const arrival = arrive(raw, stage, { task, stop, place, keptOn, shownFor });
  const state = heldOf(arrival, stage);
  const { seen, opened } = arrival;

  const filesHere = useMemo(
    () =>
      place === undefined ? NO_OPEN_FILES : state.files.filter((each) => each.browsedOn === place),
    [state.files, place],
  );

  const taskFiles = useMemo(() => filesHere.map((each) => each.path), [filesHere]);

  const pagesHere = useMemo(() => {
    const beside = state.pages.flatMap((each) =>
      each.shownOn === place && !pages.includes(each.page) ? [each.page] : [],
    );

    return beside.length === 0 ? pages : [...pages, ...beside];
  }, [state.pages, pages, place]);

  const edit = useCallback(
    (change: (stand: PanelStand) => PanelStand) => store.write(change(store.now())),
    [store],
  );

  const update = useCallback(
    (change: (held: HeldState) => HeldState) =>
      edit((stand) => withHeld(stand, stage, change(heldOf(stand, stage)))),
    [edit, stage],
  );

  const tabs = useMemo(() => drawnFixed(state, seen), [state, seen]);

  const used = useMemo(
    () => DRAWN_KINDS.filter((kind) => tabs.includes(kind) || seen.holds[kind] === true),
    [tabs, seen],
  );

  const shownTask = useMemo(
    () =>
      seen.id !== task.id || seen.agent === task.agent ? seen : { ...seen, agent: task.agent },
    [seen, task.id, task.agent],
  );

  const drawn = useMemo(
    () => ({
      task: shownTask,
      agents,
      subagents,
      files: taskFiles,
      pages: pagesHere,
      taskAgents,
      heldAgents,
      cloudBrowsers,
      shells,
      cloudBrowserAgents,
    }),
    [
      shownTask,
      agents,
      subagents,
      taskFiles,
      pagesHere,
      taskAgents,
      heldAgents,
      cloudBrowsers,
      shells,
      cloudBrowserAgents,
    ],
  );

  const heldTerminals = useMemo(
    () =>
      state.terminals.filter((tab) =>
        holdsShell(shells, TERMINAL_KIND.CLOUD, tab.terminal, tab.shell),
      ),
    [state.terminals, shells],
  );

  const heldLocals = useMemo(
    () =>
      state.locals.filter((tab) => holdsShell(shells, TERMINAL_KIND.LOCAL, tab.local, tab.shell)),
    [state.locals, shells],
  );

  const columnAgent = task.agent;
  const opener = columnAgent ?? (taskId === undefined ? undefined : arrival.lastAgents.get(taskId));
  const strip = useMemo(() => stripOf(state, drawn), [state, drawn]);
  const shown = state.open && strip.length > 0;
  const stand = withAsksSettled(arrival, shown, place);
  const { fullScreen, newTabAsked, toggleAskedOn, kept } = stand;

  useLayoutEffect(() => {
    if (store.now() === raw) store.settle(stand);
  }, [store, raw, stand]);

  useEffect(() => {
    if (staged !== undefined) return;

    try {
      window.localStorage.setItem(STORAGE_KEY, encodeStored(stored(kept)));
    } catch {}

    writeSidePanelSession(encodeSession(storedForSession(kept)));
  }, [staged, kept]);

  const onToggle = useCallback(() => {
    const quiet = (was: PanelStand) =>
      was.fullScreen || was.newTabAsked ? { ...was, fullScreen: false, newTabAsked: false } : was;

    if (shown) {
      edit((was) => quiet(withHeld(was, stage, { ...heldOf(was, stage), open: false })));

      return;
    }

    if (strip.length === 0) {
      edit((was) => ({
        ...quiet(was),
        toggleAskedOn: was.toggleAskedOn === place ? undefined : place,
      }));

      return;
    }

    edit((was) => {
      const held = heldOf(was, stage);

      return quiet(withHeld(was, stage, held.open ? held : { ...held, open: true }));
    });
  }, [edit, stage, shown, strip.length, place]);

  const onSetOpen = useCallback(
    (open: boolean) =>
      edit((was) => {
        const held = heldOf(was, stage);
        const set = withHeld(was, stage, held.open === open ? held : { ...held, open });

        return open || (!set.fullScreen && !set.newTabAsked && set.toggleAskedOn === undefined)
          ? set
          : { ...set, fullScreen: false, newTabAsked: false, toggleAskedOn: undefined };
      }),
    [edit, stage],
  );

  const onToggleFullScreen = useCallback(() => {
    if (narrow) onSetOpen(false);
    else edit((was) => ({ ...was, fullScreen: !was.fullScreen }));
  }, [narrow, onSetOpen, edit]);

  const onNewTab = useCallback(() => {
    if (strip.length === 0) {
      edit((was) => (was.toggleAskedOn === place ? was : { ...was, toggleAskedOn: place }));

      return;
    }

    edit((was) => {
      const held = heldOf(was, stage);

      return {
        ...withHeld(was, stage, held.open ? held : { ...held, open: true }),
        newTabAsked: true,
      };
    });
  }, [edit, stage, strip.length, place]);

  const onNewTabAnswered = useCallback(
    () => edit((was) => (was.newTabAsked ? { ...was, newTabAsked: false } : was)),
    [edit],
  );

  const onToggleAskedAnswered = useCallback(
    () =>
      edit((was) => (was.toggleAskedOn === undefined ? was : { ...was, toggleAskedOn: undefined })),
    [edit],
  );

  const withAsk = useCallback(
    (ask: (was: PanelStand) => PanelStand, change: (held: HeldState) => HeldState) =>
      edit((was) => {
        const asked = ask(was);

        return withHeld(asked, stage, change(heldOf(asked, stage)));
      }),
    [edit, stage],
  );

  const onChoose = useCallback(
    (tab: SidePanelTab) => {
      if (retiredKind(tab)) return;
      withAsk(unasked, (held) => ({
        ...withPagePlaced(
          withTab(
            withTabLast(
              withChosenViewed(withOwner(held, drawn, tab, columnAgent), tab, drawn),
              tab,
              drawn,
            ),
            tab,
            place,
            drawn.task.bare === true,
          ),
          tab,
          pagePlace,
        ),
        open: true,
      }));
    },
    [withAsk, drawn, place, pagePlace, columnAgent],
  );

  const onShow = useCallback(
    (on: string, tab: SidePanelTab) => {
      if (retiredKind(tab)) return;

      const ask = (was: PanelStand) => ({
        ...was,
        asked: { task: on, tab, carry: on !== taskId || stop !== taskId, from: stop },
        opened: was.opened + 1,
      });

      withAsk(ask, (held) => {
        const here =
          on === taskId
            ? withTabLast(withChosenViewed(held, tab, drawn), tab, drawn)
            : withTabLastOn(held, on, tab);

        return { ...withTab(here, tab, on), open: true };
      });
    },
    [withAsk, drawn, taskId, stop],
  );

  const onCarry = useCallback(
    () =>
      withAsk(
        (was) => (was.carrying ? was : { ...was, carrying: true }),
        (held) => withShownPlaced(held, pagePlace, fileReads),
      ),
    [withAsk, pagePlace, fileReads],
  );

  const onClose = useCallback(
    (tab: SidePanelTab) => update((held) => withoutTab(held, tab, drawn)),
    [update, drawn],
  );

  const onCloseOn = useCallback(
    (on: string, tab: FixedSidePanelTab) => update((held) => withChoice(held, on, tab, false)),
    [update],
  );

  const onOpenFile = useCallback(
    (ref: CodeRef, commit?: string, reads?: FileReads) => {
      withAsk(openedOnce, (held) => ({
        ...withFileAsked(
          withOwner(held, drawn, fileTab(ref.path), opener),
          ref,
          commit,
          drawn,
          place,
          reads ?? fileReads,
        ),
        open: true,
      }));
    },
    [withAsk, drawn, place, fileReads, opener],
  );

  const onOpen = useCallback(
    (tab: SidePanelTab, at?: PagePlace) => {
      const unlisted =
        !Predicate.isString(tab) &&
        tab.kind === STRIP_TAB_KIND.PAGE &&
        !drawn.pages.includes(tab.page);

      const beside =
        at === undefined ||
        place === undefined ||
        (!unlisted && pagePlace !== undefined && pagePlaceId(at) === pagePlaceId(pagePlace))
          ? undefined
          : { place: at, on: place };

      const here =
        beside === undefined ||
        Predicate.isString(tab) ||
        tab.kind !== STRIP_TAB_KIND.PAGE ||
        drawn.pages.includes(tab.page)
          ? drawn
          : { ...drawn, pages: [...drawn.pages, tab.page] };

      withAsk(
        (was) => openedOnce(unasked(was)),
        (held) => ({
          ...withPagePlaced(
            withTab(
              withTabLast(
                withChosenViewed(withOwner(held, here, tab, opener), tab, here),
                tab,
                here,
              ),
              tab,
              place,
            ),
            tab,
            pagePlace,
            beside,
          ),
          open: true,
        }),
      );
    },
    [withAsk, drawn, place, pagePlace, opener],
  );

  const ownedNow = useRef({ state, drawn });
  ownedNow.current = { state, drawn };

  const tabOwner = useCallback((on: string, tab: SidePanelTab) => {
    const now = ownedNow.current;

    return ownerOf(now.state, { ...now.drawn, task: { ...now.drawn.task, id: on } }, tab);
  }, []);

  const onBrowseFile = useCallback(
    (from: string | undefined, path: string, newTab: boolean) =>
      update((held) => {
        const tree = held.files.find((each) => each.path === from);
        const standing = newTab ? undefined : tree;

        if (standing === undefined || held.files.some((each) => each.path === path)) {
          return withFileShown(held, path, drawn, place, tree?.reads ?? fileReads);
        }

        const viewed = withChosenViewed(held, fileTab(path), drawn);

        return withOwnerMoved(
          withFileBrowsed(viewed, place, standing, path, standing.reads),
          place,
          standing.path,
          path,
        );
      }),
    [update, drawn, place, fileReads],
  );

  const onFileHistory = useCallback(
    (from: string, step: FileHistoryStep) =>
      update((held) => {
        const standing = held.files.find((each) => each.path === from);

        if (standing === undefined) return held;
        const ways = step === FILE_HISTORY_STEP.BACK ? standing.back : standing.forward;
        const to = ways?.at(-1)?.path;

        if (to === undefined) return held;
        const open = held.files.find((each) => each.path === to);

        if (open !== undefined) return withOpenFileChosen(held, open, drawn, place, standing.reads);

        const stepped = withFileStepped(
          withChosenViewed(held, fileTab(to), drawn),
          place,
          standing,
          step,
        );

        return withOwnerMoved(stepped, place, from, to);
      }),
    [update, drawn, place],
  );

  const onPullRequestView = useCallback(
    (tab: ChangesStripTab, view: PullRequestView) =>
      update((held) =>
        ofPullRequest(held.pullRequestViews, tab.changes) === view
          ? held
          : {
              ...held,
              pullRequestViews: withPullRequest(held.pullRequestViews, tab.changes, view),
            },
      ),
    [update],
  );

  const onMove = useCallback(
    (tab: SidePanelTab, to: number) => update((held) => withTabAt(held, tab, to, drawn)),
    [update, drawn],
  );

  const onReopen = useCallback(
    (tab: SidePanelTab, at: number, file: OpenFile | undefined) => {
      if (retiredKind(tab)) return;
      withAsk(unasked, (held) => {
        const others = held.files.filter((each) => each.path !== file?.path);
        const restored = file === undefined ? held : { ...held, files: [...others, file] };

        const browsed =
          file !== undefined && file.browsedOn === place && !drawn.files.includes(file.path);

        const here = browsed ? { ...drawn, files: [...drawn.files, file.path] } : drawn;
        const owned = withOwner(restored, here, tab, columnAgent);
        const opened = withTab(withChosenViewed(owned, tab, here), tab, place);

        return { ...withTabAt(opened, tab, at, here), open: true };
      });
    },
    [withAsk, drawn, place, columnAgent],
  );

  const onPin = useCallback(
    (holder: PinHolder, tab: PinnableTab, label: string) => {
      const at = Date.now();
      update((held) => withPin(held, holder, tab, label, at));
    },
    [update],
  );

  const onUnpin = useCallback(
    (holder: PinHolder, tab: PinnableTab) => update((held) => withoutPin(held, holder, tab)),
    [update],
  );

  const onPlacePins = useCallback(
    (places: ReadonlyMap<number, string | undefined>) =>
      update((held) => withPinsPlaced(held, places)),
    [update],
  );

  const onResize = useCallback(
    (width: number) => update((held) => ({ ...held, width: clampWidth(width) })),
    [update],
  );

  const onViewedAt = useCallback(
    (on: string, viewed: readonly SidePanelTab[], standing: readonly SidePanelTab[], at: number) =>
      update((held) => withViewedAt(held, on, viewed, standing, at)),
    [update],
  );

  const shownTabNow = shownIn(state, drawn);
  const expands = shownTabNow === undefined || stripTabExpands(shownTabNow);

  return {
    open: shown,
    stop,
    besideFeed: task.threads === true,
    tabs,
    strip,
    order: orderOn(state, place),
    closedTabs: taskTabs(state, place).closed,
    used,
    pins: state.pins,
    subagents: state.subagents,
    changes: taskTabs(state, place).changes ?? NO_CHANGES,
    pages: state.pages,
    terminals: heldTerminals,
    locals: heldLocals,
    lastTerminal: place === undefined ? undefined : state.lastTerminals[place],
    pullRequestViews: state.pullRequestViews,
    onPullRequestView,
    files: filesHere,
    tab: shownTabNow,
    width: state.width,
    opened,
    fullScreen: shown && ((fullScreen && expands) || narrow),
    expands,
    fullScreenOnly: shown && narrow,
    newTabAsked: shown && newTabAsked,
    onToggle,
    toggleAsked: toggleAskedOn !== undefined && toggleAskedOn === place && !shown,
    onToggleAskedAnswered,
    onSetOpen,
    onToggleFullScreen,
    onNewTab,
    onNewTabAnswered,
    onChoose,
    onShow,
    onCarry,
    onClose,
    onCloseOn,
    onMove,
    onReopen,
    onPin,
    onUnpin,
    onPlacePins,
    onOpenFile,
    onOpen,
    agent: columnAgent,
    ownerOf: tabOwner,
    onBrowseFile,
    onFileHistory,
    onResize,
    viewedAt: taskTabs(state, place).viewedAt ?? NO_STAMPS,
    onViewedAt,
  };
}
