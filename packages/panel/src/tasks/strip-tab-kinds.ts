import { PRODUCT_SURFACE, type ProductSurface } from "@repo/features/analytics";
import { fileName } from "@repo/features/code-ref-words";
import { GLYPH_STATE } from "@repo/features/glyph-state";
import { LINK_DESTINATION, type LinkDestination } from "@repo/features/link-grammar";
import type { PagePlace } from "@repo/features/page-wire";
import {
  type ChangesStripTab,
  type PageStripTab,
  pullRequestLabelOf,
  STRIP_TAB_KIND,
  type StripTab,
  type StripTabKind,
  type SubagentStripTab,
  stripTabKind,
  TAB_WORDS,
  tabKey,
} from "@repo/ui/tab-strip-model";
import { type PlanStanding, TAB_KIND, type TabSubject } from "./tab-look.js";
import { type FixedSidePanelTab, SIDE_PANEL_TAB, SIDE_PANEL_TABS } from "./task-tab-model.js";
// oxlint-disable-next-line import/no-cycle -- held in tools/oxlint/vespin/cycle-baseline.json
import { isOverviewTab, type MainTab } from "./use-main-tabs.js";
import {
  DRAWN_KINDS,
  type DrawnTabs,
  drawsChanges,
  drawsSubagent,
  SIDE_PANEL_TAB_KIND,
  type SidePanelTab,
  // oxlint-disable-next-line import/no-cycle -- held in tools/oxlint/vespin/cycle-baseline.json
} from "./use-side-panel.js";
import type { ShellTab } from "./use-terminal-session.js";

type WordTab = Extract<MainTab, string> | FixedSidePanelTab;

type KindTab<K extends StripTabKind> = K extends typeof STRIP_TAB_KIND.WORD
  ? WordTab
  : Extract<SidePanelTab | MainTab, { readonly kind: K }>;

type AnyKindTab = KindTab<StripTabKind>;

const PAGE_WORDS = "Page";

const WORKER_WORDS = "Worker";

const SUBAGENT_WORDS = "Subagent";

export const TAB_PIN = {
  NONE: "none",
  SIDEBAR: "sidebar",
  ACCOUNT: "account",
} as const;

export type TabPin = (typeof TAB_PIN)[keyof typeof TAB_PIN];

function wordSurface(tab: WordTab): ProductSurface {
  if (tab === SIDE_PANEL_TAB.INBOX) return PRODUCT_SURFACE.INBOX;

  if (tab === SIDE_PANEL_TAB.COMMENTS) return PRODUCT_SURFACE.COMMENTS;

  return PRODUCT_SURFACE.TASK;
}

export interface TabNames {
  readonly agent: (agentId: string) => string | undefined;
  readonly subagent: (tab: SubagentStripTab) => string | undefined;
  readonly file: (path: string) => string;
  readonly pullRequest: (tab: ChangesStripTab) => string;
  readonly page: (tab: PageStripTab) => string | undefined;
  readonly browser: (cloudBrowser: string) => string | undefined;
}

export interface TabKnown {
  readonly plan?: PlanStanding | undefined;
  readonly agent?: Omit<Extract<TabSubject, { kind: typeof TAB_KIND.AGENT }>, "kind"> | undefined;
  readonly pullRequest?: Extract<TabSubject, { kind: typeof TAB_KIND.CHANGES }>["pullRequest"];
}

export interface TaskDraws {
  readonly openAgents: DrawnTabs["agents"];
  readonly taskAgents: readonly string[] | undefined;
  readonly pages: readonly string[] | undefined;
}

type ShellKind = ShellTab["kind"];

interface KeptIn {
  readonly column: boolean;
  readonly sidePanel: boolean;
}

interface TabSurface {
  readonly surface: ProductSurface;
  readonly of: string;
}

interface StripTabKindDeclaration<K extends StripTabKind> {
  readonly title: (tab: KindTab<K>, names: TabNames) => string | undefined;
  readonly untitled: (tab: KindTab<K>) => string;
  readonly look: (tab: KindTab<K>, known: TabKnown) => TabSubject;
  readonly surface: (tab: KindTab<K>, taskId: string) => TabSurface;
  readonly link: (tab: KindTab<K>, holder: PagePlace) => LinkDestination | undefined;
  readonly drawsAgain: (tab: KindTab<K>, draws: TaskDraws) => boolean;
  readonly reopens: boolean;
  readonly endsSession: K extends ShellKind ? boolean : false;
  readonly closesIdle: boolean;
  readonly pin: (tab: KindTab<K>) => TabPin;
  readonly kept: KeptIn;
  readonly takesFind: boolean;
  readonly stays: (tab: KindTab<K>) => boolean;
  readonly expands: boolean;
}

const NO_LINK = (): undefined => undefined;

const ALWAYS = (): boolean => true;

const NEVER = (): boolean => false;

const UNPINNED = (): TabPin => TAB_PIN.NONE;

const PINNED_TO_SIDEBAR = (): TabPin => TAB_PIN.SIDEBAR;

const KEPT_NOWHERE: KeptIn = { column: false, sidePanel: false };

function wordTitle(tab: WordTab): string {
  return isOverviewTab(tab) ? TAB_WORDS.OVERVIEW : SIDE_PANEL_TAB_KIND[tab].label;
}

function surfaceOf(surface: ProductSurface) {
  return (tab: Exclude<AnyKindTab, WordTab>): TabSurface => ({ surface, of: tabKey(tab) });
}

const STRIP_TAB_KINDS = {
  [STRIP_TAB_KIND.WORD]: {
    title: wordTitle,
    untitled: wordTitle,
    look: (tab, known) =>
      isOverviewTab(tab)
        ? { kind: TAB_KIND.OVERVIEW }
        : { kind: TAB_KIND.PANEL, tab, plan: known.plan },
    surface: (tab, taskId) => ({
      surface: wordSurface(tab),
      of: taskId,
    }),
    link: NO_LINK,
    drawsAgain: (tab) => isOverviewTab(tab) || DRAWN_KINDS.some((kind) => kind === tab),
    reopens: true,
    endsSession: false,
    closesIdle: false,
    pin: (tab) => (SIDE_PANEL_TABS.some((kind) => kind === tab) ? TAB_PIN.SIDEBAR : TAB_PIN.NONE),
    kept: { column: true, sidePanel: true },
    takesFind: true,
    stays: isOverviewTab,
    expands: true,
  },
  [STRIP_TAB_KIND.AGENT]: {
    title: (tab, names) => names.agent(tab.agent),
    untitled: () => TAB_WORDS.AGENT,
    look: (_tab, known) => ({
      kind: TAB_KIND.AGENT,
      name: known.agent?.name,
      agent: known.agent?.agent,
    }),
    surface: surfaceOf(PRODUCT_SURFACE.AGENT),
    link: NO_LINK,
    drawsAgain: (tab, draws) =>
      draws.taskAgents === undefined || draws.taskAgents.includes(tab.agent),
    reopens: true,
    endsSession: false,
    closesIdle: true,
    pin: () => TAB_PIN.ACCOUNT,
    kept: { column: true, sidePanel: false },
    takesFind: true,
    stays: NEVER,
    expands: true,
  },
  [STRIP_TAB_KIND.TRANSCRIPT]: {
    title: (tab, names) => names.agent(tab.transcript),
    untitled: () => TAB_WORDS.AGENT,
    look: () => ({ kind: TAB_KIND.DRAFT }),
    surface: surfaceOf(PRODUCT_SURFACE.AGENT),
    link: NO_LINK,
    drawsAgain: ALWAYS,
    reopens: true,
    endsSession: false,
    closesIdle: true,
    pin: UNPINNED,
    kept: KEPT_NOWHERE,
    takesFind: true,
    stays: NEVER,
    expands: true,
  },
  [STRIP_TAB_KIND.DRAFT]: {
    title: () => TAB_WORDS.NEW_AGENT,
    untitled: () => TAB_WORDS.NEW_AGENT,
    look: () => ({ kind: TAB_KIND.DRAFT }),
    surface: surfaceOf(PRODUCT_SURFACE.AGENT),
    link: NO_LINK,
    drawsAgain: ALWAYS,
    reopens: false,
    endsSession: false,
    closesIdle: false,
    pin: UNPINNED,
    kept: KEPT_NOWHERE,
    takesFind: true,
    stays: NEVER,
    expands: true,
  },
  [STRIP_TAB_KIND.SUBAGENT]: {
    title: (tab, names) => names.subagent(tab),
    untitled: () => WORKER_WORDS,
    look: () => ({
      kind: TAB_KIND.SUBAGENT,
      name: SUBAGENT_WORDS,
      model: undefined,
      state: GLYPH_STATE.REST,
    }),
    surface: surfaceOf(PRODUCT_SURFACE.SUBAGENT),
    link: (tab) => {
      const agent = tab.delegation?.agent;

      return agent === undefined
        ? undefined
        : { kind: LINK_DESTINATION.WORKER, agentId: agent, callId: tab.subagent };
    },
    drawsAgain: (tab, draws) => drawsSubagent(tab, { agents: draws.openAgents, subagents: [] }),
    reopens: true,
    endsSession: false,
    closesIdle: true,
    pin: UNPINNED,
    kept: KEPT_NOWHERE,
    takesFind: true,
    stays: NEVER,
    expands: true,
  },
  [STRIP_TAB_KIND.FILE]: {
    title: (tab, names) => names.file(tab.file),
    untitled: (tab) => fileName(tab.file),
    look: (tab) => ({ kind: TAB_KIND.FILE, path: tab.file }),
    surface: surfaceOf(PRODUCT_SURFACE.FILES),
    link: NO_LINK,
    drawsAgain: ALWAYS,
    reopens: true,
    endsSession: false,
    closesIdle: true,
    pin: PINNED_TO_SIDEBAR,
    kept: KEPT_NOWHERE,
    takesFind: true,
    stays: NEVER,
    expands: true,
  },
  [STRIP_TAB_KIND.CHANGES]: {
    title: (tab, names) => names.pullRequest(tab),
    untitled: () => TAB_WORDS.PULL_REQUEST,
    look: (_tab, known) => ({ kind: TAB_KIND.CHANGES, pullRequest: known.pullRequest }),
    surface: surfaceOf(PRODUCT_SURFACE.PULL_REQUEST),
    link: NO_LINK,
    drawsAgain: ALWAYS,
    reopens: true,
    endsSession: false,
    closesIdle: true,
    pin: PINNED_TO_SIDEBAR,
    kept: { column: false, sidePanel: true },
    takesFind: true,
    stays: NEVER,
    expands: true,
  },
  [STRIP_TAB_KIND.TURN_CHANGES]: {
    title: () => TAB_WORDS.TURN_CHANGES,
    untitled: () => TAB_WORDS.TURN_CHANGES,
    look: () => ({ kind: TAB_KIND.CHANGES, pullRequest: undefined }),
    surface: surfaceOf(PRODUCT_SURFACE.PULL_REQUEST),
    link: NO_LINK,
    drawsAgain: (tab, draws) => drawsChanges(tab, { taskAgents: draws.taskAgents }),
    reopens: true,
    endsSession: false,
    closesIdle: true,
    pin: UNPINNED,
    kept: { column: false, sidePanel: true },
    takesFind: true,
    stays: NEVER,
    expands: true,
  },
  [STRIP_TAB_KIND.TERMINAL]: {
    title: (tab) => tab.title,
    untitled: (tab) => tab.title,
    look: (tab) => ({ kind: TAB_KIND.TERMINAL, title: tab.title }),
    surface: surfaceOf(PRODUCT_SURFACE.TERMINAL),
    link: NO_LINK,
    drawsAgain: ALWAYS,
    reopens: false,
    endsSession: true,
    closesIdle: false,
    pin: UNPINNED,
    kept: KEPT_NOWHERE,
    takesFind: true,
    stays: NEVER,
    expands: true,
  },
  [STRIP_TAB_KIND.LOCAL]: {
    title: (tab) => tab.title,
    untitled: (tab) => tab.title,
    look: (tab) => ({ kind: TAB_KIND.LOCAL, title: tab.title }),
    surface: surfaceOf(PRODUCT_SURFACE.TERMINAL),
    link: NO_LINK,
    drawsAgain: ALWAYS,
    reopens: false,
    endsSession: true,
    closesIdle: false,
    pin: UNPINNED,
    kept: KEPT_NOWHERE,
    takesFind: true,
    stays: NEVER,
    expands: true,
  },
  [STRIP_TAB_KIND.PAGE]: {
    title: (tab, names) => names.page(tab),
    untitled: () => PAGE_WORDS,
    look: () => ({ kind: TAB_KIND.PAGE, title: PAGE_WORDS }),
    surface: surfaceOf(PRODUCT_SURFACE.PAGE),
    link: (tab, holder) =>
      "taskId" in holder
        ? { kind: LINK_DESTINATION.PAGE, taskId: holder.taskId, pageId: tab.page }
        : { kind: LINK_DESTINATION.PAGE, agentId: holder.agentId, pageId: tab.page },
    drawsAgain: (tab, draws) => draws.pages === undefined || draws.pages.includes(tab.page),
    reopens: true,
    endsSession: false,
    closesIdle: true,
    pin: UNPINNED,
    kept: KEPT_NOWHERE,
    takesFind: false,
    stays: NEVER,
    expands: true,
  },
  [STRIP_TAB_KIND.CLOUD_BROWSER]: {
    title: (tab, names) => names.browser(tab.cloudBrowser),
    untitled: () => TAB_WORDS.BROWSER,
    look: () => ({ kind: TAB_KIND.BROWSER, title: undefined }),
    surface: surfaceOf(PRODUCT_SURFACE.BROWSER),
    link: NO_LINK,
    drawsAgain: ALWAYS,
    reopens: true,
    endsSession: false,
    closesIdle: false,
    pin: UNPINNED,
    kept: KEPT_NOWHERE,
    takesFind: false,
    stays: NEVER,
    expands: true,
  },
  [STRIP_TAB_KIND.THREAD]: {
    title: () => TAB_WORDS.THREAD,
    untitled: () => TAB_WORDS.THREAD,
    look: () => ({ kind: TAB_KIND.THREAD }),
    surface: surfaceOf(PRODUCT_SURFACE.MANAGER),
    link: NO_LINK,
    drawsAgain: ALWAYS,
    reopens: true,
    endsSession: false,
    closesIdle: true,
    pin: UNPINNED,
    kept: KEPT_NOWHERE,
    takesFind: true,
    stays: NEVER,
    expands: false,
  },
  [STRIP_TAB_KIND.INBOX_THREAD]: {
    title: () => TAB_WORDS.THREAD,
    untitled: () => TAB_WORDS.THREAD,
    look: () => ({ kind: TAB_KIND.THREAD }),
    surface: surfaceOf(PRODUCT_SURFACE.INBOX),
    link: NO_LINK,
    drawsAgain: ALWAYS,
    reopens: true,
    endsSession: false,
    closesIdle: true,
    pin: UNPINNED,
    kept: KEPT_NOWHERE,
    takesFind: true,
    stays: NEVER,
    expands: false,
  },
} as const satisfies { readonly [K in StripTabKind]: StripTabKindDeclaration<K> };

function declarationOf(tab: StripTab): StripTabKindDeclaration<StripTabKind> {
  // SAFETY: each entry is read only with a tab of its own kind, which is what makes the widening sound.
  return STRIP_TAB_KINDS[stripTabKind(tab)] as StripTabKindDeclaration<StripTabKind>;
}

function asKindTab(tab: StripTab): AnyKindTab {
  // SAFETY: a word an earlier version kept reads as a word tab, which its kind's answers take as any other word.
  return tab as AnyKindTab;
}

export const UNREAD_TAB_NAMES: TabNames = {
  agent: () => undefined,
  subagent: () => undefined,
  file: fileName,
  pullRequest: (tab) =>
    pullRequestLabelOf({ number: tab.changes.number, title: TAB_WORDS.PULL_REQUEST }),
  page: () => undefined,
  browser: () => TAB_WORDS.BROWSER,
};

export function stripTabTitle(tab: AnyKindTab, names: TabNames): string | undefined {
  return declarationOf(tab).title(tab, names);
}

export function untitledStripTab(tab: AnyKindTab): string {
  return declarationOf(tab).untitled(tab);
}

export function stripTabLook(tab: AnyKindTab, known: TabKnown): TabSubject {
  return declarationOf(tab).look(tab, known);
}

export function stripTabSurface(tab: AnyKindTab, taskId: string): TabSurface {
  return declarationOf(tab).surface(tab, taskId);
}

export function stripTabLink(tab: AnyKindTab, holder: PagePlace): LinkDestination | undefined {
  return declarationOf(tab).link(tab, holder);
}

export function stripTabDrawsAgain(tab: StripTab, draws: TaskDraws): boolean {
  return declarationOf(tab).drawsAgain(asKindTab(tab), draws);
}

export function stripTabExpands(tab: StripTab): boolean {
  return declarationOf(tab).expands;
}

export function stripTabReopens(tab: StripTab): boolean {
  return declarationOf(tab).reopens;
}

export function stripTabEndsSession(tab: StripTab): tab is ShellTab {
  return declarationOf(tab).endsSession;
}

export function stripTabClosesIdle(tab: StripTab): boolean {
  return declarationOf(tab).closesIdle;
}

export function stripTabPin(tab: StripTab): TabPin {
  return declarationOf(tab).pin(asKindTab(tab));
}

export function stripTabKept(tab: StripTab): KeptIn {
  return declarationOf(tab).kept;
}

export function stripTabTakesFind(tab: StripTab): boolean {
  return declarationOf(tab).takesFind;
}

export function stripTabStays(tab: StripTab): boolean {
  return declarationOf(tab).stays(asKindTab(tab));
}
