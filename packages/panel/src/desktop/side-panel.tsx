import type { AgentBrowserTab, BrowserTabsPlace } from "@repo/features/agent-browser-tab-wire";
import { notOnHostYetWords } from "@repo/features/agent-failure-words";
import {
  AGENT_MACHINE,
  AGENT_STATUS,
  type AgentPullRequest,
  type AgentStatus,
  type AgentSummary,
} from "@repo/features/agent-wire";
import {
  agentGlyphState,
  agentStateWords,
  GLYPH_STATE,
  type GlyphState,
} from "@repo/features/glyph-state";
import {
  LINK_DESTINATION,
  type NumberedAddress,
  pullRequestAddressOf,
} from "@repo/features/link-grammar";
import type { ModelChoice } from "@repo/features/models-wire";
import { type PageLine, type PagePlace, pagePlaceId } from "@repo/features/page-wire";
import type { PlainLinkNames } from "@repo/features/place-chip-model";
import { cardTitle } from "@repo/features/plain-words";
import type { PullRequestMarked } from "@repo/features/pull-request-model";
import { ROW_SEARCH } from "@repo/features/search-score";
import { SURFACE_KIND } from "@repo/features/surface-open";
import type { TaskPullRequestLine } from "@repo/features/task-wire";
import { TOOL_TARGET, type ToolTarget } from "@repo/features/tool-call-model";
import {
  agentTranscript,
  readWholeTranscript,
  TRANSCRIPT_COPY,
  type TranscriptCopy,
} from "@repo/features/transcript-copy";
import { loadingWords } from "@repo/features/words";
import { HELD_STANDING, heldValue } from "@repo/host/held-read";
import { pagesQuery, pullRequestPublishedQuery, useRead, useReads } from "@repo/host/react";
import { HOST_CAPABILITY } from "@repo/settings";
import { APP_COMMAND, commandKeys } from "@repo/settings/shortcuts";
import {
  CloseIcon,
  CollapseIcon,
  cn,
  ExpandIcon,
  Fill,
  IconButton,
  KeptPaneWithin,
  LIST_DENSITY,
  List,
  ListRow,
  type MenuRow,
  NOT_FOUND_THING,
  NotFound,
  POPOVER_ALIGN,
  POPOVER_BOUNDS,
  RESIZE_EDGE_SIDE,
  ResizeEdge,
  type ResizeEdgeHandle,
  RowCount,
  RowHint,
  RowHintOptions,
  SCROLL_SIZE,
  ScrollArea,
  SearchableMenu,
  SidePanelIcon,
  SpinnerRegion,
  TEXT_TONE,
  TEXT_VARIANT,
  Text,
  Tooltip,
  useKeptShown,
  useKeptShownNow,
  useResizeEdge,
  whileKeptShown,
} from "@repo/ui";
import { GLYPH, ListIcon } from "@repo/ui/icons";
import { LANDED_FAILURE, LazyBoundary } from "@repo/ui/lazy-boundary";
import { ReplayWords } from "@repo/ui/session-replay-marks";
import {
  agentOfTab,
  agentTab,
  type ChangesStripTab,
  type CloudBrowserStripTab,
  changesTab,
  cloudBrowserTab,
  fileTab,
  type InboxThreadStripTab,
  inTaskOrder,
  type LocalStripTab,
  type PageStripTab,
  pageTab,
  STRIP_TAB_KIND,
  type StripTab,
  type SubagentStripTab,
  samePullRequestAddress,
  sameTab,
  subagentTab,
  TAB_WORDS,
  type TerminalStripTab,
  type ThreadStripTab,
  type TranscriptStripTab,
  tabKey,
} from "@repo/ui/tab-strip-model";
import { useDisclosure } from "@repo/ui/use-disclosure";
import { runHolding } from "@repo/ui/virtual-rows";
import { createStore, useCreateStore, useSelector } from "@tanstack/react-store";
import { absurd, Predicate } from "effect";
import {
  Activity,
  type ComponentProps,
  createContext,
  Fragment,
  memo,
  type ReactNode,
  useCallback,
  useContext,
  useDeferredValue,
  useEffect,
  useId,
  useLayoutEffect,
  useMemo,
  useState,
} from "react";
import { createPortal } from "react-dom";
import { FOCUSED_OFFER, useAppCommand } from "../app-commands.js";
import { appPlatform } from "../app-platform.js";
import { commandAction, PANEL_COMMAND } from "../command-items.js";
import { useLinkItems } from "../copy-link-item.js";
import { type FindHeld, FindScope, NO_FIND } from "../find-in-tab.js";
import { drawnVisibly, focusSeek } from "../focus-seek.js";
import { panelTabPlace } from "../links-at-hand.js";
import { useMemberDirectory } from "../member-directory.js";
import { PlaceholderScope } from "../placeholder-scope.js";
import { LINK_ROUTED_PLACE } from "../places/link-places.js";
import { ADDRESS, type Address } from "../places/pressed-address.js";
import { SHORTCUT_SUBJECT, shortcutSubject, useShortcutTarget } from "../shortcut-target.js";
import { stateEndMark } from "../state-glyph.js";
import { useSteadyDoor, useSteadyDoors } from "../steady-door.js";
import { agentName, subagentActor } from "../tasks/agent-model.js";
import { AgentActorRef, agentSubject, NOTHING_HELD } from "../tasks/agent-ref.js";
import type { BriefTask, TranscriptCards } from "../tasks/agent-tab.js";
import {
  AgentTabCard,
  type CardReading,
  cardCorner,
  delegatedChoice,
  heldLatest,
  lastFinished,
} from "../tasks/agent-tab-card.js";
import { AgentTabSkeleton } from "../tasks/agent-tab-skeleton.js";
import { useAgentsElsewhere } from "../tasks/agents-elsewhere.js";
import { ofPullRequest } from "../tasks/by-pull-request.js";
import { useChangesPeopleOf } from "../tasks/changes-people.js";
import type { CloudBrowserOwner } from "../tasks/cloud-browser-pane.js";
import {
  type CloudBrowserDraft,
  type CloudDesktop,
  closeCloudDesktop,
  discardCloudDraft,
  openCloudDesktop,
  startCloudDraft,
  useCloudBrowserDrafts,
  useCloudBrowserTabs,
  useCloudDesktops,
} from "../tasks/cloud-browser-tabs.js";
import { CloudDesktopPane, DESKTOP_WORDS } from "../tasks/cloud-desktop-pane.js";
import { editAgentsOf } from "../tasks/edit-ref.js";
import { FileView, SkillFileView, type TreeShown } from "../tasks/file-view.js";
import { OpenFileTabProvider } from "../tasks/open-file-tab.js";
import { OpenPullRequestProvider } from "../tasks/open-pull-request.js";
import { PageAskDock } from "../tasks/page-ask-dock.js";
import type { PagePane } from "../tasks/page-pane.js";
import { peopleOf } from "../tasks/pull-request-card.js";
import {
  type PhonePullRequestHead,
  phonePullRequestHead,
  pushedBack,
  pushedPullRequest,
} from "../tasks/pushed-pull-request.js";
import { type RunTabLook, useRunTabLooks } from "../tasks/run-action-shells.js";
import { DRAWN_KINDS, drawsSubagent } from "../tasks/side-panel-tab-kinds.js";
import { stripTabTakesFind, stripTabTitle, UNREAD_TAB_NAMES } from "../tasks/strip-tab-kinds.js";
import {
  AgentGlyph,
  agentEndMark,
  type KindLook,
  type PlanStanding,
  TAB_KIND,
  tabLook,
} from "../tasks/tab-look.js";
import { COLUMN, type Column, type ColumnKeysHeard } from "../tasks/tab-press.js";
import { PagePlaceMentions } from "../tasks/task-mentions.js";
import {
  type FixedSidePanelTab,
  PULL_REQUEST_VIEW,
  type PullRequestView,
  SIDE_PANEL_TAB,
  SIDE_PANEL_WIDTH,
} from "../tasks/task-tab-model.js";
import { TERMINAL_KIND, type TerminalKind } from "../tasks/terminal-session.js";
import { TerminalCount, TerminalTab } from "../tasks/terminal-tab.js";
import {
  type AgentsControl,
  type AgentsSource,
  agentsNow,
  type HeldAgents,
  type HeldPeople,
  useTaskAgents,
} from "../tasks/use-agents.js";
import { useDescriptionComments } from "../tasks/use-description-comments.js";
import { usePlainLinkNames } from "../tasks/use-link-standing.js";
import { OnLeavingHere, PullRequestsOnGitHub } from "../tasks/use-open-link.js";
import { usePageLines, usePageOpenSpan } from "../tasks/use-page-lines.js";
import {
  type DrawnTabs,
  drawsLocal,
  drawsTerminal,
  type FileHistoryStep,
  type FileReadPlace,
  type FileReads,
  isPinnable,
  isSkillFilePlace,
  type OpenFile,
  type OpenPage,
  type PinHolder,
  type SidePanelControl,
  type SidePanelTab,
  sameHolder,
} from "../tasks/use-side-panel.js";
import { useTaskPullRequests } from "../tasks/use-task-work.js";
import { type ShellTab, useOpenLocalTab } from "../tasks/use-terminal-session.js";
import { useWindowAccount } from "../tasks/window-account.js";
import { selectCapability, useAppStateSlice } from "../use-app-state.js";
import { useFileTreeWidth } from "./folded-groups.js";
import { type KeptTab, keptTabsAfter } from "./kept-tabs.js";
import { AgentMenuTab } from "./main-tabs.js";
import {
  AGENT_SUBAGENT_TAB,
  agentTabLoaded,
  CLOUD_BROWSER_DRAFT_PANE,
  CLOUD_BROWSER_PANE,
  cloudBrowserLoaded,
  PAGE_PANE,
  PULL_REQUEST_TAB,
  pagePaneLoaded,
  pullRequestTabLoaded,
} from "./pages-on-demand.js";
import { PanelHeadRoomContext } from "./panel-head-room.js";
import { PhoneBack, PhoneHead, PlaceMore, phoneFindGroups } from "./phone-head.js";
import { SHELL_MARK, useShellMark } from "./shell-marks.js";
import {
  type AddEntry,
  AddTabButton,
  CHOSEN_TAB_KEYS,
  DoorsHead,
  DoorsTab,
  entryRow,
  HandTabActionsContext,
  type HeldTranscripts,
  handedCommand,
  type ShownTab,
  type TabActionGroups,
  type TabDoors,
  type TabLook,
  type TabPin,
  type TabViews,
  type WorkerStandings,
} from "./strip-tabs.js";
import { LOOK_STRIP, useStripLooks } from "./switcher-looks.js";
import { type CardSubject, tabCard } from "./tab-card.js";
import { TabStrip } from "./tab-strip.js";
import { TaskHeadPath } from "./task-pane-switcher.js";
import { type TranscriptCopier, useTranscriptCopier } from "./transcript-copier.js";

const PULL_REQUEST_TAB_SURFACES = [SURFACE_KIND.PULL_REQUEST, SURFACE_KIND.CHANGES] as const;

const UNLISTED_PAGE_SURFACES = [SURFACE_KIND.PAGE] as const;

const NO_SURFACES = [] as const;

interface StripActivity {
  readonly slot: HTMLElement | null;
  readonly onListed: ((listed: boolean) => void) | undefined;
  readonly onShown: (shown: ShownTab | undefined) => void;
}

const DOCUMENT_RESERVE_PROPERTY = "--document-reserve";

function documentReserve(area: HTMLElement): number {
  const declared = Number.parseFloat(
    getComputedStyle(area).getPropertyValue(DOCUMENT_RESERVE_PROPERTY),
  );

  return Number.isFinite(declared) ? declared : SIDE_PANEL_WIDTH.MIN;
}

const NO_PAGES: readonly PageLine[] = [];

export const SIDE_PANEL_HOST = {
  TASK: "task",
  AGENT: "agent",
  INBOX: "inbox",
} as const;

interface PanelActivity {
  readonly listed?: boolean | undefined;
  readonly onListed?: ((listed: boolean) => void) | undefined;
  readonly onShown: (shown: ShownTab | undefined) => void;
}

interface PanelPhoneBack {
  readonly back: string;
  readonly onBack: () => void;
}

interface TaskPanelHost {
  readonly kind: typeof SIDE_PANEL_HOST.TASK;
  readonly taskId: string;
  readonly repository: string | null;
  readonly unread: readonly StripTab[];
  readonly openAgents: readonly string[] | undefined;
  readonly shownAgent: string | undefined;
  readonly banner: React.ReactNode;
  readonly activity: PanelActivity | undefined;
}

interface AgentPanelHost {
  readonly kind: typeof SIDE_PANEL_HOST.AGENT;
  readonly agentId: string;
  readonly repository: string | null;
  readonly phone: PanelPhoneBack | undefined;
  readonly thread: ((tab: ThreadStripTab, shown: boolean) => React.ReactNode) | undefined;
}

interface InboxPanelHost {
  readonly kind: typeof SIDE_PANEL_HOST.INBOX;
  readonly phone: PanelPhoneBack | undefined;
}

type SidePanelHost = TaskPanelHost | AgentPanelHost | InboxPanelHost;

type HostParts = Omit<TaskPanelHost, "kind" | "taskId"> &
  Omit<AgentPanelHost, "kind" | "agentId"> & {
    readonly taskId: string | undefined;
    readonly agentId: string | undefined;
  };

const NO_HOST_PARTS: HostParts = {
  taskId: undefined,
  agentId: undefined,
  repository: null,
  unread: [],
  openAgents: [],
  shownAgent: undefined,
  banner: undefined,
  activity: undefined,
  phone: undefined,
  thread: undefined,
};

function sameReadPlace(a: FileReadPlace, b: FileReadPlace): boolean {
  if ("taskId" in a) return "taskId" in b && a.taskId === b.taskId;

  if (isSkillFilePlace(a)) {
    return isSkillFilePlace(b) && a.workspaceId === b.workspaceId && a.skillId === b.skillId;
  }

  return (
    !("taskId" in b) &&
    !isSkillFilePlace(b) &&
    a.workspaceId === b.workspaceId &&
    a.repository === b.repository
  );
}

function fileReadsOf(file: OpenFile, own: FileReads | undefined): FileReads | undefined {
  const saved = file.reads;

  if (own === undefined) return saved;

  return saved === undefined || sameReadPlace(saved.place, own.place) ? own : saved;
}

const NO_PLACES: readonly PagePlace[] = [];

function pageStandsOn(tab: OpenPage, place: PagePlace | undefined): boolean {
  return (
    place !== undefined &&
    (tab.place === undefined || pagePlaceId(tab.place) === pagePlaceId(place))
  );
}

function placesBeside(tabs: readonly OpenPage[], own: PagePlace | undefined): readonly PagePlace[] {
  const places = new Map<string, PagePlace>();

  for (const tab of tabs) {
    if (tab.place !== undefined && !pageStandsOn(tab, own)) {
      places.set(pagePlaceId(tab.place), tab.place);
    }
  }

  return places.size === 0 ? NO_PLACES : [...places.values()];
}

function isThreadTab(tab: SidePanelTab): boolean {
  return (
    !Predicate.isString(tab) &&
    (tab.kind === STRIP_TAB_KIND.THREAD || tab.kind === STRIP_TAB_KIND.INBOX_THREAD)
  );
}

const NO_OFFERS: readonly AddEntry[] = [];

const NO_TERMINALS: readonly TerminalStripTab[] = [];
const NO_LOCALS: readonly LocalStripTab[] = [];

const terminalRowKeys = new Map<TerminalKind, Map<string, string>>();

function terminalRowKey(kind: TerminalKind, agentId: string): string {
  const ofKind = terminalRowKeys.get(kind) ?? new Map<string, string>();
  terminalRowKeys.set(kind, ofKind);
  const held = ofKind.get(agentId);

  if (held !== undefined) return held;
  const made = crypto.randomUUID();
  ofKind.set(agentId, made);

  return made;
}

const SIDE_COLUMN = ".side-panel";

export interface ColumnFocus {
  readonly onArea: (area: HTMLDivElement | null) => (() => void) | undefined;
  readonly focus: Column;
  readonly setFocus: (column: Column) => void;
}

export function useColumnFocus(
  keys: ColumnKeysHeard,
  take: (ask: number) => boolean,
  side: string = SIDE_COLUMN,
): ColumnFocus {
  const [focus, setFocus] = useState<Column>(COLUMN.MAIN);
  const shown = useKeptShown();
  useLayoutEffect(
    () =>
      whileKeptShown(shown, () => {
        const hear = () => {
          const asked = keys.now();

          if (asked === undefined || !take(asked.ask)) return;
          setFocus(asked.column);
        };

        hear();

        return keys.listen(hear);
      }),
    [keys, take, shown],
  );

  const onArea = useCallback(
    (area: HTMLDivElement | null) => {
      if (area === null) return undefined;

      const hear = (event: Event) => {
        const held = event.target instanceof Element && event.target.closest(side) !== null;
        setFocus(held ? COLUMN.SIDE : COLUMN.MAIN);
      };

      area.addEventListener("pointerdown", hear);
      area.addEventListener("focusin", hear);

      return () => {
        area.removeEventListener("pointerdown", hear);
        area.removeEventListener("focusin", hear);
      };
    },
    [side],
  );

  return { onArea, focus, setFocus };
}

const NO_SUBAGENTS: readonly string[] = [];

export const ADD_SECTION = {
  PULL_REQUESTS: "Pull requests",
  PAGES: "Pages",
  LOCAL: "Local Terminal",
  BROWSER: "Browser",
} as const;

interface CloudBrowserOffer {
  readonly agentId: string;
  readonly agent: AgentSummary;
  readonly owner: CloudBrowserOwner;
  readonly unavailable: string | undefined;
}

interface ListedCloudBrowser {
  readonly id: string;
  readonly title: string;
  readonly address: string;
  readonly owner: CloudBrowserOwner;
}

interface TerminalOffer {
  readonly agent: AgentSummary;
  readonly label: string;
}

export interface ChangesOffer {
  readonly address: NumberedAddress;
  readonly pullRequest: NamedPullRequest;
  readonly agent: AgentSummary | undefined;
  readonly label: string | undefined;
  readonly listed: AgentPullRequest | undefined;
}

interface HandedTabActions {
  readonly tab: SidePanelTab;
  readonly actions: TabActionGroups;
}

const NEW_BROWSER_TAB = "New browser tab";

type DrawnCloudBrowser = { readonly id: string; readonly owner: CloudBrowserOwner } & (
  | { readonly tab: AgentBrowserTab }
  | { readonly draft: CloudBrowserDraft; readonly place: BrowserTabsPlace }
  | { readonly desktop: CloudDesktop; readonly place: BrowserTabsPlace }
);

const NO_CLOUD_BROWSERS: readonly DrawnCloudBrowser[] = [];

const NEW_CLOUD_TAB = "New tab";

function cloudBrowserTitleOf(drawn: DrawnCloudBrowser): string {
  if ("desktop" in drawn) return DESKTOP_WORDS.TITLE;

  if (!("tab" in drawn)) return NEW_CLOUD_TAB;
  const { tab } = drawn;

  if (tab.title.length > 0) return tab.title;

  return (URL.canParse(tab.address) ? new URL(tab.address).host : "") || TAB_WORDS.BROWSER;
}

function everyTaskAgent(
  agents: Pick<AgentsControl, "agents" | "archived">,
): readonly AgentSummary[] {
  const listed = agents.agents ?? [];

  const archived = (agents.archived ?? []).filter(
    (agent) => !listed.some((each) => each.id === agent.id),
  );

  if (archived.length === 0) return listed;

  return [...listed, ...archived].sort((one, other) => one.createdAt - other.createdAt);
}

type NamedPullRequest = PullRequestMarked & Pick<AgentPullRequest, "title" | "url">;

type PullRequestNames = (pullRequest: NumberedAddress) => NamedPullRequest | undefined;

export function listedAgentOf(
  agents: Pick<AgentsControl, "agents" | "archived" | "pullRequests">,
  pullRequest: NumberedAddress,
): { readonly agent: AgentSummary; readonly pullRequest: AgentPullRequest } | undefined {
  for (const agent of everyTaskAgent(agents)) {
    const listed = agents.pullRequests.get(agent.id);
    const address = listed === undefined ? undefined : pullRequestAddressOf(listed.url);

    if (
      listed !== undefined &&
      address !== undefined &&
      samePullRequestAddress(address, pullRequest)
    ) {
      return { agent, pullRequest: listed };
    }
  }

  return undefined;
}

function pullRequestTabsKeyed(
  tabs: readonly ChangesStripTab[],
): readonly (readonly [string, NumberedAddress])[] {
  return tabs.map((tab) => [tabKey(tab), tab.changes] as const);
}

export function changesOffers(
  lines: readonly TaskPullRequestLine[],
  agents: AgentsControl,
): readonly ChangesOffer[] {
  const offered: NumberedAddress[] = [];

  return lines.flatMap((line) => {
    const address = line.url === undefined ? undefined : pullRequestAddressOf(line.url);

    if (line.url === undefined || address === undefined) return [];

    if (offered.some((each) => samePullRequestAddress(each, address))) return [];
    offered.push(address);
    const listed = listedAgentOf(agents, address);

    return [
      {
        address,
        pullRequest: { ...line, url: line.url },
        agent: listed?.agent,
        label: listed === undefined ? undefined : agentName(listed.agent, agents.models),
        listed: listed?.pullRequest,
      },
    ];
  });
}

export function showPullRequest(
  panel: Pick<SidePanelControl, "onOpen" | "onPullRequestView">,
  pullRequest: NumberedAddress,
  view: PullRequestView,
): void {
  const tab = changesTab(pullRequest);
  panel.onPullRequestView(tab, view);
  panel.onOpen(tab);
}

function usePullRequestNames(
  taskId: string | undefined,
  workspaceId: string | undefined,
  tabs: readonly ChangesStripTab[],
): PullRequestNames {
  const lines = useTaskPullRequests(taskId);

  const named = useMemo(
    () =>
      lines.flatMap((line) => {
        const address = line.url === undefined ? undefined : pullRequestAddressOf(line.url);

        return line.url === undefined || address === undefined
          ? []
          : [{ address, pullRequest: { ...line, url: line.url } }];
      }),
    [lines],
  );

  const lineOf = (address: NumberedAddress) =>
    named.find((each) => samePullRequestAddress(each.address, address))?.pullRequest;

  const unnamed = useSteadyDoors(
    workspaceId === undefined
      ? []
      : tabs.flatMap((tab) =>
          tab.kind === STRIP_TAB_KIND.CHANGES && lineOf(tab.changes) === undefined
            ? [{ workspaceId, ...tab.changes }]
            : [],
        ),
  );

  const helds = useReads(unnamed.map((key) => pullRequestPublishedQuery(key)));

  const read = unnamed.flatMap((address, at) => {
    const held = helds[at];
    const answer = held === undefined ? undefined : heldValue(held);

    return answer === undefined || "failure" in answer || answer.pullRequest === null
      ? []
      : [{ address, pullRequest: answer.pullRequest }];
  });

  return (address) =>
    lineOf(address) ??
    read.find((each) => samePullRequestAddress(each.address, address))?.pullRequest;
}

export interface PanelCards {
  readonly agents: AgentsControl;
  readonly held: HeldTranscripts;
  readonly pagePlace: PagePlace | undefined;
  readonly shownAgent: string | undefined;
  readonly onOpenAgent: (agentId: string) => void;
  readonly people: ReadonlyMap<string, HeldPeople>;
}

function agentRowCard(
  agent: AgentSummary,
  label: string,
  cards: PanelCards | undefined,
): React.ReactNode {
  if (cards === undefined) return undefined;
  const { agents, held, shownAgent } = cards;
  const subject = agentSubject(agents, agent.id, held, shownAgent === agent.id);

  return hungCard({
    kind: TAB_KIND.AGENT,
    subject: { ...subject, name: label },
    models: agents.models,
  });
}

function interactiveUnavailable(agent: AgentSummary, me: string | undefined): string | undefined {
  if (agent.interactiveUnavailable !== true) return undefined;
  const own = me !== undefined && agent.startedBy?.userId === me;

  return notOnHostYetWords(own ? agent.mac?.name : undefined);
}

function browserEntries(
  browsers: Parameters<typeof panelEntries>[0]["browsers"],
  cards: PanelCards | undefined,
): AddEntry[] {
  const listed = (browsers?.listed ?? []).map((tab) => ({
    row: {
      id: tab.id,
      icon: tab.owner.icon,
      label: tab.title,
      detail: tab.owner.name,
      terms: [tab.title, tab.owner.name],
      section: ADD_SECTION.BROWSER,
      replayMasked: true,
    },
    card: hungCard({
      kind: TAB_KIND.BROWSER,
      owner: tab.owner,
      title: tab.title,
      address: tab.address,
    }),
    onPick: () => browsers?.onOpen(tab.id),
  }));

  const [only, ...more] = browsers?.agents ?? [];

  if (browsers === undefined || only === undefined) return listed;
  const look = tabLook({ kind: TAB_KIND.BROWSER, title: NEW_BROWSER_TAB });
  const base = { id: ADD_SECTION.BROWSER, ...look, section: ADD_SECTION.BROWSER };

  if (more.length === 0) {
    const row = {
      ...base,
      terms: [only.owner.name],
      disabled: only.unavailable,
      replayMasked: only.unavailable !== undefined,
    };

    return [...listed, { row, onPick: () => browsers.onAgent(only.agentId) }];
  }

  const submenu = {
    label: "Open the tab in",
    rows: browsers.agents.map(({ agentId, agent, owner, unavailable }) => ({
      id: agentId,
      label: owner.name,
      disabled: unavailable,
      icon: owner.icon,
      end: agentEndMark(agent, true),
      card: agentRowCard(agent, owner.name, cards),
      replayMasked: true,
    })),
    value: undefined,
    onPick: browsers.onAgent,
  };

  return [...listed, { row: { ...base, submenu }, onPick: () => undefined }];
}

function desktopEntries(
  browsers: Parameters<typeof panelEntries>[0]["browsers"],
  cards: PanelCards | undefined,
): AddEntry[] {
  const [only, ...more] = browsers?.agents ?? [];

  if (browsers === undefined || only === undefined) return [];

  const base = {
    id: DESKTOP_WORDS.TITLE,
    icon: <GLYPH.COMPUTER_USE />,
    label: DESKTOP_WORDS.TITLE,
    section: ADD_SECTION.BROWSER,
  };

  if (more.length === 0) {
    return [
      {
        row: { ...base, terms: [only.owner.name] },
        onPick: () => browsers.onDesktop(only.agentId),
      },
    ];
  }

  const submenu = {
    label: "Open the desktop of",
    rows: browsers.agents.map(({ agentId, agent, owner }) => ({
      id: agentId,
      label: owner.name,
      icon: owner.icon,
      end: agentEndMark(agent, true),
      card: agentRowCard(agent, owner.name, cards),
      replayMasked: true,
    })),
    value: undefined,
    onPick: browsers.onDesktop,
  };

  return [{ row: { ...base, submenu }, onPick: () => undefined }];
}

function kindRow(tab: FixedSidePanelTab, plan: PlanStanding | undefined): MenuRow {
  return {
    id: tab,
    ...tabLook({ kind: TAB_KIND.PANEL, tab, plan }),
    replayMasked: tab === SIDE_PANEL_TAB.DESCRIPTION && plan !== undefined,
  };
}

function panelEntries(input: {
  panel: SidePanelControl;
  kinds: readonly FixedSidePanelTab[];
  changes?: readonly ChangesOffer[];
  pages?: readonly PageLine[];
  locals?: {
    readonly offers: readonly TerminalOffer[];
    readonly onNew: (agentId: string) => void;
  };
  browsers?: {
    readonly agents: readonly CloudBrowserOffer[];
    readonly onAgent: (agentId: string) => void;
    readonly onDesktop: (agentId: string) => void;
    readonly listed?: readonly ListedCloudBrowser[] | undefined;
    readonly onOpen: (id: string) => void;
  };
  plan?: PlanStanding | undefined;
  cards?: PanelCards | undefined;
}): AddEntry[] {
  const { panel, changes = [], pages = [], cards } = input;

  const kinds = input.kinds.map((kind) => ({
    row: kindRow(kind, input.plan),
    onPick: () => panel.onChoose(kind),
  }));

  const changesRows = changes.map(({ address, label, pullRequest, agent, listed }) => {
    const look = tabLook({ kind: TAB_KIND.CHANGES, pullRequest });
    const tab = changesTab(address);

    const card =
      cards === undefined || agent === undefined || listed === undefined
        ? undefined
        : hungCard({
            kind: TAB_KIND.CHANGES,
            subject: agentSubject(
              cards.agents,
              agent.id,
              cards.held,
              cards.shownAgent === agent.id,
            ),
            models: cards.agents.models,
            pullRequest: listed,
            people: peopleOf(cards.people.get(tabKey(tab)), listed),
            onOpenAgent: () => cards.onOpenAgent(agent.id),
          });

    return {
      row: {
        id: pullRequest.url,
        ...look,
        ...(label === undefined ? undefined : { detail: label }),
        terms: label === undefined ? [look.label] : [look.label, label],
        section: ADD_SECTION.PULL_REQUESTS,
        replayMasked: true,
      },
      card,
      onPick: () => panel.onChoose(tab),
    };
  });

  const pageRows = pages.map((page) => ({
    row: {
      id: page.id,
      ...tabLook({ kind: TAB_KIND.PAGE, title: page.title }),
      section: ADD_SECTION.PAGES,
      replayMasked: true,
    },
    card:
      cards?.pagePlace === undefined
        ? undefined
        : hungCard({
            kind: TAB_KIND.PAGE,
            place: cards.pagePlace,
            pageId: page.id,
            name: page.title,
            page,
          }),
    onPick: () => panel.onChoose(pageTab(page.id)),
  }));

  const localRows = (input.locals?.offers ?? []).map(({ agent, label }) => ({
    row: {
      id: terminalRowKey(TERMINAL_KIND.LOCAL, agent.id),
      ...tabLook({ kind: TAB_KIND.LOCAL, title: label }),
      detail: <TerminalCount kind={TERMINAL_KIND.LOCAL} agentId={agent.id} />,
      section: ADD_SECTION.LOCAL,
      replayMasked: true,
    },
    card:
      cards === undefined
        ? undefined
        : hungCard({
            kind: TAB_KIND.LOCAL,
            subject: agentSubject(
              cards.agents,
              agent.id,
              cards.held,
              cards.shownAgent === agent.id,
            ),
            models: cards.agents.models,
          }),
    onPick: () => input.locals?.onNew(agent.id),
  }));

  const browserRows = browserEntries(input.browsers, cards);
  const desktopRows = desktopEntries(input.browsers, cards);

  return [...kinds, ...changesRows, ...pageRows, ...localRows, ...browserRows, ...desktopRows];
}

export function panelOffers(input: {
  account: string | undefined;
  taskId: string;
  panel: SidePanelControl;
  agents: AgentsControl;
  pages: readonly PageLine[];
  onNewLocal?: ((agentId: string) => void) | undefined;
  viewedAgent: string | undefined;
  listedBrowsers?: readonly ListedCloudBrowser[] | undefined;
  pullRequests: readonly TaskPullRequestLine[];
  plan?: PlanStanding | undefined;
  cards: PanelCards;
}): AddEntry[] {
  const { account, taskId, panel, agents, cards } = input;
  const only = panel.agent;
  const mine = (agentId: string) => only === undefined || agentId === only;

  const ownerOf = (agentId: string): CloudBrowserOwner => {
    const subject = agentSubject(agents, agentId, cards.held, false);

    return {
      name: subject.name,
      icon: <AgentGlyph agent={subject.agent} />,
      subject,
      models: agents.models,
      onOpen: () => cards.onOpenAgent(agentId),
    };
  };

  const cloudOffers: readonly CloudBrowserOffer[] = (agents.agents ?? [])
    .filter(
      (agent) => agent.machine !== AGENT_MACHINE.DEVICE || agent.interactiveUnavailable === true,
    )
    .filter((agent) => mine(agent.id))
    .sort((a, b) => Number(b.id === input.viewedAgent) - Number(a.id === input.viewedAgent))
    .map((agent) => ({
      agentId: agent.id,
      agent,
      owner: ownerOf(agent.id),
      unavailable: interactiveUnavailable(agent, agents.me),
    }));

  return panelEntries({
    panel,
    kinds: DRAWN_KINDS,
    changes: changesOffers(input.pullRequests, agents),
    pages: input.pages,
    ...(input.onNewLocal === undefined
      ? undefined
      : {
          locals: {
            offers: terminalOffers(agents).filter(
              ({ agent }) => agent.machine !== AGENT_MACHINE.DEVICE && mine(agent.id),
            ),
            onNew: input.onNewLocal,
          },
        }),
    browsers: {
      agents: cloudOffers,
      onAgent: (agentId: string) =>
        panel.onChoose(cloudBrowserTab(startCloudDraft(account, { taskId }, agentId).id)),
      onDesktop: (agentId: string) =>
        panel.onChoose(cloudBrowserTab(openCloudDesktop(account, { taskId }, agentId).id)),
      listed: input.listedBrowsers,
      onOpen: (id: string) => panel.onChoose(cloudBrowserTab(id)),
    },
    plan: input.plan,
    cards,
  });
}

function hungCard(subject: CardSubject): ReactNode {
  return tabCard(subject) ?? undefined;
}

function changesLook(tab: ChangesStripTab, names: PullRequestNames): KindLook {
  const named = names(tab.changes);

  return named === undefined
    ? {
        ...tabLook({ kind: TAB_KIND.CHANGES, pullRequest: undefined }),
        label: UNREAD_TAB_NAMES.pullRequest(tab),
      }
    : tabLook({ kind: TAB_KIND.CHANGES, pullRequest: named });
}

function terminalOffers(agents: AgentsControl): readonly TerminalOffer[] {
  return (agents.agents ?? []).map((agent) => ({ agent, label: agentName(agent, agents.models) }));
}

const noFocusMove = () => undefined;

interface DrawnTab {
  tab: SidePanelTab;
  look: TabLook;
  close: () => void;
  copy?: ((copy: TranscriptCopy) => void) | undefined;
  agent?: AgentSummary | undefined;
}

function stripTabs(input: {
  panel: SidePanelControl;
  unread: readonly StripTab[];
  agents: AgentsControl;
  agentsOf: (agentId: string) => AgentsControl;
  subagents: readonly DrawnSubagent[];
  files: readonly OpenFile[];
  changes: readonly ChangesStripTab[];
  names: PullRequestNames;
  pages: readonly DrawnPage[];
  terminals: readonly TerminalStripTab[];
  locals: readonly LocalStripTab[];
  cloudBrowsers: readonly DrawnCloudBrowser[];
  held: HeldTranscripts;
  copied: TranscriptCopier;
  onOpenAgent: (agentId: string) => void;
  shownAgent: string | undefined;
  thread: boolean;
  people: ReadonlyMap<string, HeldPeople>;
  account: string | undefined;
  runLookOf: (tab: ShellTab) => RunTabLook | undefined;
}): DrawnTab[] {
  const { panel, unread, agents, subagents, files, changes, pages, terminals, locals, held } =
    input;

  const { copied, onOpenAgent, shownAgent, agentsOf } = input;
  const { cloudBrowsers } = input;
  const chosen = (tab: SidePanelTab) => panel.tab !== undefined && sameTab(tab, panel.tab);
  const models = agents.models ?? [];

  const look = (tab: SidePanelTab, drawn: Omit<TabLook, "selected" | "onSelect">) => ({
    ...drawn,
    unread: unread.some((each) => sameTab(each, tab)),
    selected: chosen(tab),
    onSelect: () => panel.onChoose(tab),
  });

  const fixed = panel.tabs.map((tab) => ({
    tab,
    look: look(tab, {
      ...tabLook({ kind: TAB_KIND.PANEL, tab, thread: input.thread }),
      card: hungCard({ kind: TAB_KIND.PANEL, tab }),
    }),
    close: () => panel.onClose(tab),
  }));

  const subagentTabs = subagents.map((drawn) => {
    const { tab, label, untitled, state, delegation } = drawn;
    const choices = delegationChoices(delegation, tab.subagent, agents, held);
    const model = choices.delegated?.model ?? choices.own?.model;
    const readCard = subagentCardReading(drawn, agents, held, chosen(tab));
    const { task } = delegation;

    const read = () =>
      readWholeTranscript(agents.readTranscript, {
        agentId: delegation.agent,
        callId: tab.subagent,
      }).then((messages) =>
        "unread" in messages
          ? messages
          : agentTranscript({
              title: label,
              messages,
              brief: undefined,
              task,
            }),
      );

    return {
      tab,
      look: look(tab, {
        ...tabLook({ kind: TAB_KIND.SUBAGENT, name: label, model, state }),
        endMark: stateEndMark(state, false),
        card: hungCard({ kind: TAB_KIND.SUBAGENT, name: label, untitled, models, read: readCard }),
      }),
      close: () => panel.onClose(tab),
      copy: copied(read),
    };
  });

  const fileTabs = files.map(({ path }) => ({
    tab: fileTab(path),
    look: look(fileTab(path), {
      ...tabLook({ kind: TAB_KIND.FILE, path }),
      card: hungCard({ kind: TAB_KIND.FILE, path }),
    }),
    close: () => panel.onClose(fileTab(path)),
  }));

  const changesTabs = changes.map((tab) => {
    const listed =
      tab.kind === STRIP_TAB_KIND.CHANGES ? listedAgentOf(agents, tab.changes) : undefined;

    const changesCard =
      listed === undefined
        ? undefined
        : hungCard({
            kind: TAB_KIND.CHANGES,
            subject: agentSubject(agents, listed.agent.id, held, shownAgent === listed.agent.id),
            models,
            pullRequest: listed.pullRequest,
            people: peopleOf(input.people.get(tabKey(tab)), listed.pullRequest),
            onOpenAgent: () => onOpenAgent(listed.agent.id),
          });

    return {
      tab,
      look: look(tab, {
        ...changesLook(tab, input.names),
        card: changesCard,
      }),
      close: () => panel.onClose(tab),
    };
  });

  const pageTabs = pages.map(({ tab, line, place }) => ({
    tab,
    look: look(tab, {
      ...tabLook({ kind: TAB_KIND.PAGE, title: line.title }),
      card: hungCard({
        kind: TAB_KIND.PAGE,
        place,
        pageId: line.id,
        name: line.title,
        page: line,
      }),
    }),
    close: () => panel.onClose(tab),
  }));

  const terminalTabs = terminals.map((tab) => {
    const subject = agentSubject(agentsOf(tab.terminal), tab.terminal, held, false);
    const run = input.runLookOf(tab);

    return {
      tab,
      look: look(tab, {
        ...tabLook({ kind: TAB_KIND.TERMINAL, title: tab.title, action: run }),
        detail: subject.name,
        card: hungCard({ kind: TAB_KIND.TERMINAL, subject, models }),
      }),
      close: () => panel.onClose(tab),
    };
  });

  const localTabs = locals.map((tab) => {
    const subject = agentSubject(agentsOf(tab.local), tab.local, held, false);
    const run = input.runLookOf(tab);

    return {
      tab,
      look: look(tab, {
        ...tabLook({ kind: TAB_KIND.LOCAL, title: tab.title, action: run }),
        detail: subject.name,
        card: hungCard({ kind: TAB_KIND.LOCAL, subject, models }),
      }),
      close: () => panel.onClose(tab),
    };
  });

  const cloudBrowserTabs = panel.strip
    .filter(
      (tab): tab is CloudBrowserStripTab =>
        !Predicate.isString(tab) && tab.kind === STRIP_TAB_KIND.CLOUD_BROWSER,
    )
    .flatMap((tab) => {
      const drawn = cloudBrowsers.find((each) => each.id === tab.cloudBrowser);

      if (drawn === undefined) return [];

      return [
        {
          tab,
          look: look(tab, {
            icon: drawn.owner.icon,
            label: cloudBrowserTitleOf(drawn),
            labelReplayMasked: "tab" in drawn,
            card: hungCard({
              kind: TAB_KIND.BROWSER,
              owner: drawn.owner,
              title: cloudBrowserTitleOf(drawn),
              address: "tab" in drawn ? drawn.tab.address : "",
            }),
          }),
          close: () => {
            if ("draft" in drawn) discardCloudDraft(input.account, drawn.place, drawn.id);

            if ("desktop" in drawn) closeCloudDesktop(input.account, drawn.place, drawn.id);
            panel.onClose(tab);
          },
        },
      ];
    });

  const transcriptTabs = panel.strip
    .filter(
      (tab): tab is TranscriptStripTab =>
        !Predicate.isString(tab) && tab.kind === STRIP_TAB_KIND.TRANSCRIPT,
    )
    .flatMap((tab) => {
      const agent = agents.agents?.find((each) => each.id === tab.transcript);

      if (agent === undefined) return [];
      const subject = agentSubject(agents, agent.id, held, chosen(tab));

      return [
        {
          tab,
          look: look(tab, {
            ...tabLook({ kind: TAB_KIND.AGENT, name: subject.name, agent }),
            card: hungCard({ kind: TAB_KIND.AGENT, subject, models }),
          }),
          close: () => panel.onClose(tab),
          agent,
        },
      ];
    });

  const threadTabs = panel.strip
    .filter(
      (tab): tab is ThreadStripTab | InboxThreadStripTab =>
        !Predicate.isString(tab) &&
        (tab.kind === STRIP_TAB_KIND.THREAD || tab.kind === STRIP_TAB_KIND.INBOX_THREAD),
    )
    .map((tab) => ({
      tab,
      look: look(tab, tabLook({ kind: TAB_KIND.THREAD })),
      close: () => panel.onClose(tab),
    }));

  return [
    ...fixed,
    ...transcriptTabs,
    ...threadTabs,
    ...subagentTabs,
    ...fileTabs,
    ...changesTabs,
    ...pageTabs,
    ...terminalTabs,
    ...localTabs,
    ...cloudBrowserTabs,
  ];
}

interface TranscriptDoors {
  readonly onOpenInTask: (agentId: string) => void;
}

interface PanelWiring {
  readonly tab: string;
  readonly panel: string;
}

function closesPanel(close: () => void, panel: SidePanelControl): () => void {
  return () => {
    close();
    panel.onSetOpen(false);
  };
}

function PanelTabs({
  panel,
  taskId,
  keys,
  unread,
  agents,
  agentsOf,
  subagents,
  files,
  changes,
  names,
  pages,
  terminals,
  locals,
  cloudBrowsers,
  offers,
  held,
  handed,
  onOpenAgent,
  shownAgent,
  activity,
  wiring,
  shown,
  transcriptDoors,
  barSlot,
  docked = false,
}: {
  panel: SidePanelControl;
  taskId: string | undefined;
  barSlot?: React.ReactNode;
  docked?: boolean | undefined;
  keys: boolean;
  unread: readonly StripTab[];
  agents: AgentsControl;
  agentsOf: (agentId: string) => AgentsControl;
  subagents: readonly DrawnSubagent[];
  files: readonly OpenFile[];
  changes: readonly ChangesStripTab[];
  names: PullRequestNames;
  pages: readonly DrawnPage[];
  terminals: readonly TerminalStripTab[];
  locals: readonly LocalStripTab[];
  cloudBrowsers: readonly DrawnCloudBrowser[];
  offers: readonly AddEntry[];
  held: HeldTranscripts;
  handed: HandedTabActions | undefined;
  onOpenAgent: (agentId: string) => void;
  shownAgent: string | undefined;
  activity?: StripActivity | undefined;
  wiring: PanelWiring | undefined;
  shown: boolean;
  transcriptDoors: TranscriptDoors | undefined;
}): React.JSX.Element {
  const copied = useTranscriptCopier();
  const people = useChangesPeopleOf(useMemo(() => pullRequestTabsKeyed(changes), [changes]));
  const account = useWindowAccount();
  const shellTabs = useMemo(() => [...terminals, ...locals], [terminals, locals]);
  const runLookOf = useRunTabLooks(shellTabs, shown);

  const kinds = stripTabs({
    account,
    runLookOf,
    panel,
    unread,
    agents,
    agentsOf,
    subagents,
    files,
    changes,
    names,
    pages,
    terminals,
    locals,
    cloudBrowsers,
    held,
    copied,
    onOpenAgent,
    shownAgent,
    thread: taskId === undefined,
    people,
  });

  const ordered = inTaskOrder(kinds, panel.order, (entry) => entry.tab);

  const strip =
    ordered.length === 1
      ? ordered.map((entry) => ({ ...entry, close: closesPanel(entry.close, panel) }))
      : ordered;

  useStripLooks(LOOK_STRIP.PANEL, taskId, strip);
  const linkItemsOf = useLinkItems();

  const closeOthersOf = (entry: DrawnTab, at: number): (() => void) | undefined => {
    const others = strip.filter((_, place) => place !== at);

    if (others.length === 0) return undefined;

    return () => {
      for (const other of others) other.close();
      panel.onChoose(entry.tab);
    };
  };

  const chosen = strip.find((entry) => entry.look.selected);
  const tabSubject = (entry: DrawnTab) => shortcutSubject(SHORTCUT_SUBJECT.TAB, tabKey(entry.tab));
  useShortcutTarget(chosen === undefined ? undefined : tabSubject(chosen), CHOSEN_TAB_KEYS);
  useAppCommand(APP_COMMAND.CLOSE_TAB, keys ? chosen?.close : undefined);

  const closeOthers =
    chosen === undefined ? undefined : closeOthersOf(chosen, strip.indexOf(chosen));

  useAppCommand(APP_COMMAND.CLOSE_OTHER_TABS, keys ? closeOthers : undefined);
  const copyChosen = keys ? chosen?.copy : undefined;
  useAppCommand(
    APP_COMMAND.COPY_CONTENT,
    copyChosen === undefined ? undefined : () => copyChosen(TRANSCRIPT_COPY.CONCISE),
    FOCUSED_OFFER,
  );
  useAppCommand(
    APP_COMMAND.COPY_FULL_TRANSCRIPT,
    copyChosen === undefined ? undefined : () => copyChosen(TRANSCRIPT_COPY.FULL),
    FOCUSED_OFFER,
  );

  const openOnGitHub =
    keys && chosen !== undefined && handed !== undefined && sameTab(handed.tab, chosen.tab)
      ? handedCommand(handed.actions, APP_COMMAND.OPEN_ON_GITHUB)
      : undefined;

  useAppCommand(APP_COMMAND.OPEN_ON_GITHUB, openOnGitHub, FOCUSED_OFFER);

  const pinOf = ({ tab, look }: DrawnTab): TabPin | undefined => {
    const on: PinHolder | undefined = taskId === undefined ? undefined : { task: taskId };

    if (on === undefined || !isPinnable(tab)) return undefined;
    const pinned = panel.pins.some((pin) => sameHolder(pin, on) && sameTab(pin.tab, tab));

    return {
      pinned,
      onToggle: () => (pinned ? panel.onUnpin(on, tab) : panel.onPin(on, tab, look.label)),
    };
  };

  const doorsOf = (entry: DrawnTab, at: number): TabDoors => {
    const { agent } = entry;

    const linked = taskId === undefined ? undefined : panelTabPlace({ taskId }, entry.tab);

    return {
      chosen: entry.look.selected,
      subject: tabSubject(entry),
      onClose: entry.close,
      onCloseOthers: closeOthersOf(entry, at),
      pin: pinOf(entry),
      onCopy: entry.copy,
      links: linked === undefined ? undefined : linkItemsOf(linked),
      onOpenInTask:
        agent === undefined || transcriptDoors === undefined
          ? undefined
          : () => transcriptDoors.onOpenInTask(agent.id),
      handed:
        entry.look.selected && handed !== undefined && sameTab(handed.tab, entry.tab)
          ? handed.actions
          : undefined,
    };
  };

  const activityList =
    activity?.slot && activity.onListed !== undefined
      ? createPortal(<ActivityList strip={strip} onListed={activity.onListed} />, activity.slot)
      : null;

  if (taskId === undefined) {
    const Row = docked ? Fragment : PanelTabsRow;

    return (
      <Row>
        {activityList}
        {chosen === undefined ? null : (
          <DoorsHead
            key={tabKey(chosen.tab)}
            thing={PANEL_THING}
            look={chosen.look}
            doors={doorsOf(chosen, strip.indexOf(chosen))}
            actions={barSlot}
            onShown={activity?.onShown}
            bare={docked}
          />
        )}
      </Row>
    );
  }

  return (
    <PanelTabsRow>
      {activityList}
      <TabStrip
        label="Panel"
        onMove={(from, to) => {
          const entry = strip[from];

          if (entry !== undefined) panel.onMove(entry.tab, to);
        }}
      >
        {strip.map((entry, at) => {
          const look =
            entry.look.selected && wiring !== undefined
              ? { ...entry.look, id: wiring.tab, controls: wiring.panel }
              : entry.look;

          const onShown = activity?.onShown;

          return entry.agent === undefined || transcriptDoors === undefined ? (
            <DoorsTab
              key={tabKey(entry.tab)}
              look={look}
              doors={doorsOf(entry, at)}
              onShown={onShown}
            />
          ) : (
            <AgentMenuTab
              key={tabKey(entry.tab)}
              agent={entry.agent}
              agents={agents}
              look={look}
              doors={doorsOf(entry, at)}
              surfaceOpen={shown}
              keys={keys}
              terminals={{}}
              onShown={onShown}
            />
          );
        })}
      </TabStrip>
      <AddTabButton
        label="Open a tab"
        placeholder="Search tabs"
        noMatch="No tabs match"
        entries={offers}
        onOpen={undefined}
        asked={panel.newTabAsked}
        answers={keys}
        onAnswered={panel.onNewTabAnswered}
      />
    </PanelTabsRow>
  );
}

function ActivityList({
  strip,
  onListed,
}: {
  strip: readonly DrawnTab[];
  onListed: (listed: boolean) => void;
}): React.JSX.Element {
  return (
    <ScrollArea size={SCROLL_SIZE.CONTENT}>
      <div className="side-panel-activity flex flex-col gap-section-gap px-column-inset py-row-inset">
        {strip.length === 0 ? (
          <div className="mb-control-gap px-row-inset">
            <Text variant={TEXT_VARIANT.CAPTION} tone={TEXT_TONE.MUTED}>
              Nothing open beside Overview
            </Text>
          </div>
        ) : (
          <List label="Activity" density={LIST_DENSITY.DENSE}>
            {strip.map((entry) => (
              <RowHintOptions key={tabKey(entry.tab)} card={entry.look.card}>
                <ListRow
                  leading={entry.look.icon}
                  title={entry.look.label}
                  titleReplayMasked={entry.look.labelReplayMasked}
                  meta={
                    entry.look.detail === undefined ? undefined : (
                      <ReplayWords masked={entry.look.labelReplayMasked}>
                        {entry.look.detailTone === undefined ? (
                          entry.look.detail
                        ) : (
                          <RowCount value={entry.look.detail} tone={entry.look.detailTone} />
                        )}
                      </ReplayWords>
                    )
                  }
                  unread={entry.look.unread}
                  hint={
                    entry.look.card === undefined
                      ? undefined
                      : { Hint: RowHint, label: entry.look.label }
                  }
                  actions={
                    <Tooltip label={`Close ${entry.look.label}`}>
                      <IconButton
                        icon={<CloseIcon />}
                        label={`Close ${entry.look.label}`}
                        onClick={entry.close}
                      />
                    </Tooltip>
                  }
                  onPress={() => {
                    onListed(false);
                    entry.look.onSelect();
                  }}
                />
              </RowHintOptions>
            ))}
          </List>
        )}
      </div>
    </ScrollArea>
  );
}

const panelToggleRoomStore = createStore<HTMLElement | null>(null);

export function usePanelToggleRoom(): (room: HTMLElement | null) => void {
  return useCallback((room: HTMLElement | null) => panelToggleRoomStore.setState(() => room), []);
}

const PanelBarRoomContext = createContext<HTMLElement | null | undefined>(undefined);

const fullScreenRoomStore = createStore<HTMLElement | null>(null);

const setFullScreenRoom = (room: HTMLElement | null) => fullScreenRoomStore.setState(() => room);

function ToggleOffers({
  entries,
  onAnswered,
}: {
  entries: readonly AddEntry[];
  onAnswered: () => void;
}): React.JSX.Element | null {
  const toggleRoom = useSelector(panelToggleRoomStore);
  const toggle = useKeptShownNow() ? toggleRoom : null;
  const [corner, setCorner] = useState<HTMLElement | null>(null);
  const room = toggle ?? corner;
  const [open, setOpen] = useState(true);
  const drawn = useDisclosure(open);
  const menuId = useId();
  useEffect(() => {
    if (!drawn.mounted) onAnswered();
  }, [drawn.mounted, onAnswered]);

  if (!drawn.mounted) return null;

  if (room === null) return <div ref={setCorner} className="panel-offers-corner" />;

  const close = () => {
    setOpen(false);
    room.querySelector<HTMLElement>("button")?.focus();
  };

  const menu = (
    <SearchableMenu
      search={ROW_SEARCH}
      leaving={drawn.leaving}
      ref={drawn.ref}
      id={menuId}
      label="Open a tab"
      placeholder="Search tabs"
      rows={entries.map(entryRow)}
      value={undefined}
      noMatch={entries.length === 0 ? "Nothing to open here" : "No tabs match"}
      align={POPOVER_ALIGN.END}
      bounds={POPOVER_BOUNDS.WINDOW}
      replayUnmasked
      onPick={(id) => {
        const entry = entries.find((each) => each.row.id === id);
        close();
        entry?.onPick();
      }}
      onClose={close}
      onLeave={(left) => {
        if (!(left instanceof Node && room.contains(left))) setOpen(false);
      }}
    />
  );

  return toggle === null ? (
    <div ref={setCorner} className="panel-offers-corner">
      {menu}
    </div>
  ) : (
    createPortal(menu, toggle)
  );
}

interface DrawnPage {
  tab: PageStripTab;
  line: PageLine;
  place: PagePlace;
}

interface DrawnSubagent {
  tab: SubagentStripTab;
  delegation: NonNullable<SubagentStripTab["delegation"]>;
  label: string;
  untitled: boolean;
  state: GlyphState;
  stateWords: string | undefined;
}

function drawnSubagent(
  tab: SubagentStripTab,
  status: AgentStatus,
  held: HeldTranscripts,
  links: PlainLinkNames | undefined,
): DrawnSubagent | undefined {
  const { delegation, subagent } = tab;

  if (delegation === undefined) return undefined;

  const title =
    held.workers.get(subagent)?.title ??
    held.agents.get(delegation.agent)?.subagentTitles.get(subagent);

  return {
    tab,
    delegation,
    label: title ?? cardTitle(delegation.task, links),
    untitled: title === undefined,
    state: agentGlyphState(status),
    stateWords: agentStateWords(status),
  };
}

function drawnSubagents(
  tabs: readonly SubagentStripTab[],
  standings: WorkerStandings,
  held: HeldTranscripts,
  drawn: Pick<DrawnTabs, "agents" | "subagents">,
  links: PlainLinkNames,
): readonly DrawnSubagent[] {
  return tabs.flatMap((tab): DrawnSubagent[] => {
    if (!drawsSubagent(tab, drawn)) return [];
    const status = standings.get(tab.subagent) ?? AGENT_STATUS.RUNNING;
    const subagent = drawnSubagent(tab, status, held, links);

    return subagent === undefined ? [] : [subagent];
  });
}

interface DelegationChoices {
  readonly own: ModelChoice | undefined;
  readonly delegated: ModelChoice | undefined;
}

function delegationChoices(
  delegation: NonNullable<SubagentStripTab["delegation"]>,
  subagent: string,
  agents: Pick<AgentsControl, "agents">,
  held: HeldTranscripts,
): DelegationChoices {
  const parent = agents.agents?.find((agent) => agent.id === delegation.agent);
  const own = parent === undefined ? undefined : { model: parent.model, effort: parent.effort };
  const started = held.agents.get(delegation.agent)?.messages;

  return { own, delegated: own && delegatedChoice(started, subagent, own) };
}

function subagentCardReading(
  drawn: DrawnSubagent,
  agents: Pick<AgentsControl, "agents">,
  held: HeldTranscripts,
  chosen: boolean,
): () => CardReading {
  const { tab, delegation, label, state, stateWords } = drawn;

  return () => {
    const running = state === GLYPH_STATE.WORKING;
    const own = held.workers.get(tab.subagent);
    const messages = heldLatest(own, { writing: running, runStartedAt: own?.runStartedAt }, chosen);
    const choices = delegationChoices(delegation, tab.subagent, agents, held);

    return {
      corner: cardCorner({
        writing: running,
        startedAt: own?.runStartedAt,
        movedAt: lastFinished(messages),
        state: stateWords,
      }),
      choice: choices.delegated,
      tile: subagentActor((choices.delegated ?? choices.own)?.model, state, label),
      transcript:
        messages &&
        agentTranscript({
          title: label,
          messages,
          brief: undefined,
          task: delegation.task,
        }),
    };
  };
}

function seekCall(callId: string): void {
  focusSeek({
    find: () =>
      document.querySelector<HTMLElement>(
        `.desktop-task-column [role="log"] [data-call-id="${CSS.escape(callId)}"]`,
      ),
    ready: drawnVisibly,
    act: (row) => {
      const log = row.closest<HTMLElement>('[role="log"]');
      const run = runHolding(row);

      if (log === null || run === undefined) return;
      const room = log.getBoundingClientRect();
      const line = row.getBoundingClientRect();
      run.scrollBy(line.top + line.height / 2 - (room.top + room.height / 2));
    },
  });
}

export interface TaskCards {
  readonly call: TranscriptCards;
  readonly agent: (agentId: string) => TranscriptCards;
}

export function taskCards(input: {
  agents: HeldAgents;
  held: HeldTranscripts;
  chosen: (tab: StripTab) => boolean;
  pages: PagePlace | undefined;
  task?: BriefTask | undefined;
  links?: PlainLinkNames | undefined;
}): TaskCards {
  const { held, chosen, pages, task, links } = input;
  const { models } = input.agents;
  const agentsAt = () => agentsNow(input.agents);
  const holder = pages !== undefined && "taskId" in pages ? pages : undefined;
  const taskId = holder?.taskId;

  const subjectOf = (opened: ToolTarget, name: string | undefined): CardSubject | undefined => {
    switch (opened.kind) {
      case TOOL_TARGET.AGENT: {
        const subject = agentSubject(
          agentsAt(),
          opened.agent,
          held,
          chosen(agentTab(opened.agent)),
        );

        return { kind: TAB_KIND.AGENT, subject, models };
      }

      case TOOL_TARGET.PAGE:
        return pages === undefined
          ? undefined
          : { kind: TAB_KIND.PAGE, place: pages, pageId: opened.page, name };
      case TOOL_TARGET.DESCRIPTION:
        return taskId === undefined
          ? undefined
          : { kind: TAB_KIND.PLAN, taskId, name: task?.name, status: task?.status };
      case TOOL_TARGET.TASK:
        return { kind: TAB_KIND.PLAN, taskId: opened.task, name };
      case TOOL_TARGET.COMMENT:
        return { kind: TAB_KIND.PLAN, taskId: opened.task, name };
      case TOOL_TARGET.INBOX:
        return { kind: TAB_KIND.PANEL, tab: SIDE_PANEL_TAB.INBOX };
    }
  };

  const target = (opened: ToolTarget, name?: string): ReactNode => {
    const subject = subjectOf(opened, name);

    return subject === undefined ? undefined : hungCard(subject);
  };

  const agent = (agentId: string) => {
    const subject = agentSubject(agentsAt(), agentId, held, false);

    return subject.agent === undefined ? undefined : subject.tile;
  };

  const card = (drawn: DrawnSubagent | undefined) =>
    drawn && (
      <AgentTabCard
        name={drawn.label}
        untitled={drawn.untitled}
        models={models ?? []}
        read={subagentCardReading(drawn, agentsAt(), held, chosen(drawn.tab))}
      />
    );

  const byAgent = new Map<string, TranscriptCards>();

  return {
    call: { target, agent, standsOn: holder, worker: () => undefined },
    agent: (agentId) => {
      const known = byAgent.get(agentId);

      if (known !== undefined) return known;

      const cards: TranscriptCards = {
        target,
        agent,
        task,
        standsOn: holder,
        worker: ({ callId, task: job, status }) =>
          card(
            drawnSubagent(subagentTab(callId, { agent: agentId, task: job }), status, held, links),
          ),
      };

      byAgent.set(agentId, cards);

      return cards;
    },
  };
}

function taskAgentLabel(agents: AgentsControl, agentId: string): string | undefined {
  const agent = agents.agents?.find((each) => each.id === agentId);

  return agent === undefined ? undefined : agentName(agent, agents.models);
}

function TaskPagePane({
  doors,
  agents,
  ...pane
}: Omit<ComponentProps<typeof PagePane>, "comments" | "dock"> & {
  doors: NonNullable<ComponentProps<typeof PagePane>["comments"]>["doors"];
  agents: AgentsControl;
}): React.JSX.Element {
  const taskId = "taskId" in pane.place ? pane.place.taskId : undefined;
  const agentId = "agentId" in pane.place ? pane.place.agentId : undefined;
  const pageId = pane.page.id;

  const holder = useMemo(() => (agentId === undefined ? undefined : { agentId }), [agentId]);

  const control = useDescriptionComments(
    useMemo(() => (taskId === undefined ? { pageId } : { taskId, pageId }), [taskId, pageId]),
    true,
    holder,
    pane.page.shownBy?.agentId,
  );

  return (
    <PagePlaceMentions place={pane.place}>
      <LazyBoundary
        fallback={<SpinnerRegion delay label={loadingWords("the page")} />}
        loaded={pagePaneLoaded}
        landedFailure={LANDED_FAILURE.PASSED_UP}
      >
        <PAGE_PANE
          {...pane}
          comments={control === undefined ? undefined : { control, doors }}
          dock={<PageAskDock pageId={pageId} agents={agents} />}
        />
      </LazyBoundary>
    </PagePlaceMentions>
  );
}

function useKeptTabs<Tab extends SidePanelTab>(
  tab: SidePanelTab | undefined,
  open: readonly Tab[],
): readonly Tab[] {
  const [kept, setKept] = useState<readonly KeptTab<Tab>[]>([]);

  const next = keptTabsAfter(
    kept,
    open,
    open.find((each) => sameTab(each, tab)),
  );

  if (next !== kept) setKept(next);

  return next.map((each) => each.tab);
}

function useKeptPages(
  tab: SidePanelTab | undefined,
  pages: readonly DrawnPage[],
): readonly DrawnPage[] {
  const kept = useKeptTabs(
    tab,
    pages.map((each) => each.tab),
  );

  return kept.flatMap((each) => pages.filter((page) => sameTab(page.tab, each)));
}

function KeptPageTabs({
  pages,
  tab,
  ownMenu,
  findActive,
  agents,
  onOpenTarget,
  onTabActions,
}: {
  pages: readonly DrawnPage[];
  tab: SidePanelTab;
  ownMenu: boolean;
  findActive: boolean;
  agents: AgentsControl;
  onOpenTarget: (target: ToolTarget) => void;
  onTabActions: (tab: SidePanelTab, actions: TabActionGroups | undefined) => void;
}): React.JSX.Element {
  const barRoom = useContext(PanelBarRoomContext);

  return (
    <>
      {pages.map(({ tab: pageTab, line: page, place }) => {
        const shown = sameTab(pageTab, tab);

        return (
          <Activity key={tabKey(pageTab)} mode={shown ? "visible" : "hidden"}>
            <HandTabActionsContext value={(actions) => onTabActions(pageTab, actions)}>
              <TaskPagePane
                place={place}
                page={page}
                bar={barRoom === undefined ? undefined : { room: barRoom, shown, menu: ownMenu }}
                findActive={shown && findActive}
                agents={agents}
                doors={{
                  agents: editAgentsOf(agents, (agent) =>
                    onOpenTarget({ kind: TOOL_TARGET.AGENT, agent }),
                  ),
                  me: agents.me,
                }}
              />
            </HandTabActionsContext>
          </Activity>
        );
      })}
    </>
  );
}

type WarmTab = ChangesStripTab | TranscriptStripTab | ThreadStripTab | InboxThreadStripTab;

function isWarmTab(tab: SidePanelTab): tab is WarmTab {
  return (
    isThreadTab(tab) ||
    (!Predicate.isString(tab) &&
      (tab.kind === STRIP_TAB_KIND.CHANGES || tab.kind === STRIP_TAB_KIND.TRANSCRIPT))
  );
}

const WarmTabPane = memo(
  function WarmTabPane({
    tab,
    taskId,
    shown,
    findActive,
    children,
  }: {
    tab: WarmTab;
    taskId: string | undefined;
    shown: boolean;
    findActive: boolean;
    children: React.ReactNode;
  }): React.JSX.Element {
    const settled = useDeferredValue(children);
    const find = useCreateStore<FindHeld>(NO_FIND);
    useEffect(() => {
      if (!shown) find.setState((was) => ({ ...was, bar: undefined }));
    }, [find, shown]);

    return (
      <KeptPaneWithin shown={shown}>
        <FindScope active={shown && findActive} subject={{ task: taskId, tab }} held={find}>
          {shown ? children : settled}
        </FindScope>
      </KeptPaneWithin>
    );
  },
  (was, now) => !was.shown && !now.shown,
);

function WarmTabs({
  tab,
  open,
  taskId,
  findActive,
  draw,
}: {
  tab: SidePanelTab;
  open: readonly SidePanelTab[];
  taskId: string | undefined;
  findActive: boolean;
  draw: (tab: SidePanelTab, shown: boolean) => React.ReactNode;
}): React.JSX.Element {
  const warm = open.filter(isWarmTab);
  const listed = !isWarmTab(tab) || warm.some((each) => sameTab(each, tab));
  const kept = useKeptTabs(tab, listed ? warm : [...warm, tab]);

  return (
    <>
      {kept.map((each) => {
        const shown = sameTab(each, tab);

        return (
          <WarmTabPane
            key={tabKey(each)}
            tab={each}
            taskId={taskId}
            shown={shown}
            findActive={findActive}
          >
            {draw(each, shown)}
          </WarmTabPane>
        );
      })}
    </>
  );
}

function UnlistedPageTab({
  tab,
  place,
  onFailed,
}: {
  tab: PageStripTab;
  place: PagePlace;
  onFailed: () => void;
}): React.JSX.Element {
  const read = useRead(pagesQuery(place));

  const failed = read.standing === HELD_STANDING.NEVER_FAILED;

  const missing =
    read.standing === HELD_STANDING.LIVE && !read.value.some((page) => page.id === tab.page);

  const failedNow = useSteadyDoor(onFailed);
  useEffect(() => {
    if (failed) failedNow();
  }, [failed, failedNow]);

  if (missing) return <NotFound thing={NOT_FOUND_THING.PAGE} />;

  return (
    <PlaceholderScope surfaces={UNLISTED_PAGE_SURFACES}>
      <SpinnerRegion delay label={loadingWords("the page")} />
    </PlaceholderScope>
  );
}

function TabContent({
  tab,
  taskId,
  workspaceId,
  pagePlace,
  repository,
  files,
  pages,
  openPages,
  agents,
  agentsOf,
  standings,
  shown,
  onOpenTarget,
  cards,
  onWorkerStatus,
  onWorkerHeld,
  fileTree,
  onBrowseFile,
  onFileHistory,
  onCloseTab,
  pullRequestViews,
  onPullRequestView,
  onOpenPullRequest,
  cloudBrowsers,
  cloudDrafts,
  transcript,
  thread,
  inboxThread,
  onTabActions,
}: {
  tab: SidePanelTab;
  taskId: string | undefined;
  workspaceId: string | undefined;
  pagePlace: PagePlace | undefined;
  repository: string | null;
  files: readonly OpenFile[];
  pages: readonly DrawnPage[];
  openPages: readonly OpenPage[];
  agents: AgentsControl;
  agentsOf: (agentId: string) => AgentsControl;
  standings: WorkerStandings;
  shown: boolean;
  onOpenTarget: (target: ToolTarget) => void;
  cards: TaskCards;
  onWorkerStatus: (callId: string, status: AgentStatus) => void;
  onWorkerHeld: TabViews["onWorkerHeld"];
  fileTree: TreeShown;
  onBrowseFile: (from: string | undefined, path: string, newTab: boolean) => void;
  onFileHistory: (from: string, step: FileHistoryStep) => void;
  onCloseTab: (tab: SidePanelTab) => void;
  pullRequestViews: SidePanelControl["pullRequestViews"];
  onPullRequestView: SidePanelControl["onPullRequestView"];
  onOpenPullRequest: (pullRequest: NumberedAddress) => void;
  cloudBrowsers: readonly DrawnCloudBrowser[];
  cloudDrafts: {
    readonly onOpened: (place: BrowserTabsPlace, draftId: string, tab: AgentBrowserTab) => void;
    readonly onDiscard: (place: BrowserTabsPlace, draftId: string) => void;
  };
  transcript: ((agentId: string, shown: boolean) => React.ReactNode) | undefined;
  thread: AgentPanelHost["thread"];
  inboxThread: ((tab: InboxThreadStripTab, shown: boolean) => React.ReactNode) | undefined;
  onTabActions: (tab: SidePanelTab, actions: TabActionGroups | undefined) => void;
}): React.JSX.Element | null {
  const directory = useMemberDirectory();

  if (Predicate.isString(tab)) return null;

  switch (tab.kind) {
    case STRIP_TAB_KIND.TRANSCRIPT:
      return <>{transcript?.(tab.transcript, shown)}</>;
    case STRIP_TAB_KIND.THREAD:
      return <>{thread?.(tab, shown)}</>;
    case STRIP_TAB_KIND.INBOX_THREAD:
      return <>{inboxThread?.(tab, shown)}</>;
    case STRIP_TAB_KIND.CLOUD_BROWSER: {
      const drawn = cloudBrowsers.find((each) => each.id === tab.cloudBrowser);

      if (drawn === undefined) return <SpinnerRegion delay label={loadingWords("the browser")} />;

      if ("desktop" in drawn) {
        return (
          <CloudDesktopPane
            key={drawn.id}
            agentId={drawn.desktop.agentId}
            agentName={drawn.owner.name}
            shown={shown}
            memberName={(userId) =>
              directory.members?.find((member) => member.userId === userId)?.name
            }
          />
        );
      }

      if ("draft" in drawn) {
        return (
          <LazyBoundary
            key={drawn.id}
            fallback={<SpinnerRegion delay label={loadingWords("the browser")} />}
            loaded={cloudBrowserLoaded}
            landedFailure={LANDED_FAILURE.PASSED_UP}
          >
            <CLOUD_BROWSER_DRAFT_PANE
              place={drawn.place}
              draft={drawn.draft}
              owner={drawn.owner}
              onOpened={(opened) => cloudDrafts.onOpened(drawn.place, drawn.id, opened)}
              onDiscard={() => cloudDrafts.onDiscard(drawn.place, drawn.id)}
            />
          </LazyBoundary>
        );
      }

      return (
        <LazyBoundary
          key={tab.cloudBrowser}
          fallback={<SpinnerRegion delay label={loadingWords("the browser")} />}
          loaded={cloudBrowserLoaded}
          landedFailure={LANDED_FAILURE.PASSED_UP}
        >
          <CLOUD_BROWSER_PANE
            tab={drawn.tab}
            owner={drawn.owner}
            shown={shown}
            memberName={(userId) =>
              directory.members?.find((member) => member.userId === userId)?.name
            }
          />
        </LazyBoundary>
      );
    }

    case STRIP_TAB_KIND.TERMINAL:
    case STRIP_TAB_KIND.LOCAL: {
      const agentId = tab.kind === STRIP_TAB_KIND.TERMINAL ? tab.terminal : tab.local;

      return (
        <TerminalTab
          key={tab.shell}
          tab={tab}
          agents={agentsOf(agentId)}
          shown={shown}
          onOpenAgent={() => onOpenTarget({ kind: TOOL_TARGET.AGENT, agent: agentId })}
          onClose={() => onCloseTab(tab)}
        />
      );
    }

    case STRIP_TAB_KIND.PAGE: {
      const place = openPages.find((each) => sameTab(each, tab))?.place ?? pagePlace;

      if (place === undefined || pages.some((each) => sameTab(each.tab, tab))) return null;

      return (
        <UnlistedPageTab
          key={tabKey(tab)}
          tab={tab}
          place={place}
          onFailed={() => onCloseTab(tab)}
        />
      );
    }

    case STRIP_TAB_KIND.CHANGES: {
      if (workspaceId === undefined) {
        return <SpinnerRegion delay label={loadingWords("the pull request")} />;
      }

      return (
        <PullRequestsOnGitHub key={tabKey(tab)}>
          <OpenPullRequestProvider value={onOpenPullRequest}>
            <OpenFileTabProvider
              value={
                taskId === undefined ? undefined : (path) => onBrowseFile(undefined, path, true)
              }
            >
              <LazyBoundary
                fallback={
                  <PlaceholderScope surfaces={PULL_REQUEST_TAB_SURFACES}>
                    <SpinnerRegion delay label={loadingWords("the pull request")} />
                  </PlaceholderScope>
                }
                loaded={pullRequestTabLoaded}
              >
                <PULL_REQUEST_TAB
                  pullRequest={{ workspaceId, ...tab.changes }}
                  taskId={taskId ?? null}
                  control={agents}
                  shown={shown}
                  repository={repository}
                  tree={fileTree}
                  view={
                    ofPullRequest(pullRequestViews, tab.changes)?.view ??
                    PULL_REQUEST_VIEW.CONVERSATION
                  }
                  file={ofPullRequest(pullRequestViews, tab.changes)?.file}
                  onView={(view, file) => onPullRequestView(tab, view, file)}
                  onActions={(actions) => onTabActions(tab, actions)}
                />
              </LazyBoundary>
            </OpenFileTabProvider>
          </OpenPullRequestProvider>
        </PullRequestsOnGitHub>
      );
    }

    case STRIP_TAB_KIND.FILE: {
      const file = files.find((each) => each.path === tab.file);

      if (file === undefined) return <SpinnerRegion delay label={loadingWords("the file")} />;

      const reads = fileReadsOf(
        file,
        taskId === undefined ? undefined : { place: { taskId }, repository },
      );

      if (reads === undefined) return null;
      const { place } = reads;

      if (isSkillFilePlace(place)) {
        return (
          <SkillFileView
            key={place.skillId}
            place={place}
            file={file}
            history={{
              canGoBack: (file.back?.length ?? 0) > 0,
              canGoForward: (file.forward?.length ?? 0) > 0,
              onStep: (step) => onFileHistory(file.path, step),
            }}
          />
        );
      }

      return (
        <Fragment key={reads.repository ?? undefined}>
          <FileView
            place={place}
            repository={reads.repository}
            file={file}
            openGitHub={(url) => appPlatform().openGitHub(url)}
            treeOpen={fileTree.open}
            onToggleTree={fileTree.onToggle}
            treeWidth={fileTree.width}
            onBrowse={(path, newTab) => onBrowseFile(file.path, path, newTab)}
            history={{
              canGoBack: (file.back?.length ?? 0) > 0,
              canGoForward: (file.forward?.length ?? 0) > 0,
              onStep: (step) => onFileHistory(file.path, step),
            }}
          />
        </Fragment>
      );
    }

    case STRIP_TAB_KIND.SUBAGENT: {
      if (tab.delegation !== undefined) {
        const parent: ToolTarget = { kind: TOOL_TARGET.AGENT, agent: tab.delegation.agent };
        const { subagent } = tab;

        return (
          <LazyBoundary
            key={tab.subagent}
            fallback={<AgentTabSkeleton reading />}
            loaded={agentTabLoaded}
            landedFailure={LANDED_FAILURE.PASSED_UP}
          >
            <AGENT_SUBAGENT_TAB
              sender={
                <AgentActorRef
                  subject={agentSubject(agents, parent.agent, NOTHING_HELD, false)}
                  models={agents.models}
                  onOpen={() => {
                    onOpenTarget(parent);
                    seekCall(subagent);
                  }}
                />
              }
              agentId={tab.delegation.agent}
              callId={tab.subagent}
              task={tab.delegation.task}
              status={standings.get(tab.subagent) ?? AGENT_STATUS.RUNNING}
              control={agents}
              shown={shown}
              onStatus={(status) => onWorkerStatus(tab.subagent, status)}
              onHeld={onWorkerHeld}
              onOpenTarget={onOpenTarget}
              cards={cards.agent(tab.delegation.agent)}
            />
          </LazyBoundary>
        );
      }

      return <SpinnerRegion delay label={loadingWords("the worker")} />;
    }

    default:
      return absurd(tab);
  }
}

export const SidePanelToggle = memo(function SidePanelToggle({
  open,
  fullScreenOnly,
  toggleAsked,
  onToggle,
  inStrip = false,
  disabled,
}: Pick<SidePanelControl, "open" | "fullScreenOnly" | "toggleAsked" | "onToggle"> & {
  inStrip?: boolean;
  disabled: boolean;
}): React.JSX.Element {
  const closes = open && fullScreenOnly;
  const label = closes ? "Close panel" : open ? "Hide panel" : "Show panel";
  useAppCommand(APP_COMMAND.TOGGLE_SIDE_PANEL, disabled ? undefined : onToggle);

  return (
    <>
      <div ref={setFullScreenRoom} className="contents" />
      <Tooltip label={label} keys={commandKeys(APP_COMMAND.TOGGLE_SIDE_PANEL)} fixedCopy>
        <IconButton
          icon={closes || (open && inStrip) ? <CloseIcon /> : <SidePanelIcon />}
          label={label}
          aria-expanded={open || toggleAsked}
          disabled={disabled}
          onClick={onToggle}
        />
      </Tooltip>
    </>
  );
});

function FullScreenToggle({
  fullScreen,
  onToggle,
}: {
  fullScreen: boolean;
  onToggle: () => void;
}): React.JSX.Element {
  const label = fullScreen ? "Exit full screen" : "Expand panel";
  useAppCommand(APP_COMMAND.TOGGLE_FULL_SCREEN, onToggle);

  return (
    <Tooltip label={label} keys={commandKeys(APP_COMMAND.TOGGLE_FULL_SCREEN)} fixedCopy>
      <IconButton
        icon={fullScreen ? <CollapseIcon /> : <ExpandIcon />}
        label={label}
        pressed={fullScreen}
        onClick={onToggle}
      />
    </Tooltip>
  );
}

export interface SidePanelDrawing {
  panel: SidePanelControl | undefined;
  edge: ResizeEdgeHandle;
}

export function useSidePanelDrawing(panel: SidePanelControl): SidePanelDrawing {
  const edge = useResizeEdge({
    side: RESIZE_EDGE_SIDE.LEFT,
    width: panel.width,
    bounds: SIDE_PANEL_WIDTH,
    reserve: documentReserve,
    label: "Resize panel",
    onResize: panel.onResize,
    onToggleCollapsed: panel.onToggle,
    onToggleExpanded: panel.expands ? panel.onToggleFullScreen : undefined,
  });

  return { panel: panel.open ? panel : undefined, edge };
}

export function SidePanel(props: ComponentProps<typeof SidePanelBody>): React.JSX.Element {
  return (
    <PlaceholderScope surfaces={NO_SURFACES}>
      <SidePanelBody {...props} />
    </PlaceholderScope>
  );
}

function SidePanelBody({
  panel,
  edge,
  host,
  workspaceId,
  agents: agentsSource,
  views,
  shown,
  focused,
  onOpenTarget,
  transcript,
  transcriptDoors,
  inboxThread,
  seated = false,
}: SidePanelDrawing & {
  panel: SidePanelControl;
  seated?: boolean | undefined;
  host: SidePanelHost;
  workspaceId: string | undefined;
  agents: AgentsSource;
  views: TabViews;
  shown: boolean;
  focused: boolean;
  onOpenTarget: (target: ToolTarget) => void;
  transcript?: ((agentId: string, shown: boolean) => React.ReactNode) | undefined;
  transcriptDoors?: TranscriptDoors | undefined;
  inboxThread?: ((tab: InboxThreadStripTab, shown: boolean) => React.ReactNode) | undefined;
}): React.JSX.Element | null {
  const {
    taskId,
    agentId,
    repository,
    unread,
    openAgents,
    shownAgent,
    banner,
    activity: taskActivity,
    phone,
    thread,
  }: HostParts = { ...NO_HOST_PARTS, ...host };

  const taskPlace = useMemo(() => (taskId === undefined ? undefined : { taskId }), [taskId]);
  const agentPlace = useMemo(() => (agentId === undefined ? undefined : { agentId }), [agentId]);
  const pagePlace: PagePlace | undefined = taskPlace ?? agentPlace;
  const agents = useTaskAgents(agentsSource);
  const [ownListed, setOwnListed] = useState(false);
  const [ownShown, setOwnShown] = useState<ShownTab | undefined>(undefined);

  if (ownListed && !panel.open) setOwnListed(false);

  const ownActivity =
    phone !== undefined && taskActivity === undefined
      ? { listed: ownListed, onListed: setOwnListed, onShown: setOwnShown }
      : undefined;

  const activity = taskActivity ?? ownActivity;
  const [activitySlot, setActivitySlot] = useState<HTMLElement | null>(null);
  const [barRoom, setBarRoom] = useState<HTMLElement | null>(null);
  const [headRoom, setHeadRoom] = useState<HTMLElement | null>(null);
  const switched = activity !== undefined && panel.fullScreenOnly;
  const listing = switched && activity.listed === true;
  const [handed, setHanded] = useState<readonly HandedTabActions[]>([]);

  const handTabActions = useCallback((tab: SidePanelTab, actions: TabActionGroups | undefined) => {
    setHanded((was) => {
      const others = was.filter((each) => !sameTab(each.tab, tab));

      if (actions !== undefined) return [...others, { tab, actions }];

      return others.length === was.length ? was : others;
    });
  }, []);

  const { tab, strip: openTabs, onClose: closeTab } = panel;
  const single = taskId === undefined;

  useEffect(() => {
    if (!single || tab === undefined) return;

    for (const other of openTabs) if (!sameTab(other, tab) && !isThreadTab(other)) closeTab(other);
  }, [single, tab, openTabs, closeTab]);

  const pullRequestNames = usePullRequestNames(taskId, workspaceId, panel.changes);
  const [fileTreeOpen, setFileTreeOpen] = useState(true);
  const fileTreeWidth = useFileTreeWidth();
  const { width: treeWidth, onResize: onTreeResize } = fileTreeWidth;

  const fileTree = useMemo(
    () => ({
      open: fileTreeOpen,
      onToggle: () => setFileTreeOpen((was) => !was),
      width: { width: treeWidth, onResize: onTreeResize },
    }),
    [fileTreeOpen, treeWidth, onTreeResize],
  );

  const { held: drawnTranscripts, standings } = views;

  const links = usePlainLinkNames();

  const subagents = drawnSubagents(
    panel.subagents,
    standings,
    drawnTranscripts,
    { agents: openAgents, subagents: NO_SUBAGENTS },
    links,
  );

  const chosenTab = panel.tab;

  const cards = useMemo(
    () =>
      taskCards({
        agents,
        held: drawnTranscripts,
        chosen: (chosen) =>
          (chosenTab !== undefined && sameTab(chosen, chosenTab)) ||
          (shownAgent !== undefined && sameTab(chosen, agentTab(shownAgent))),
        pages: pagePlace,
        links,
      }),
    [agents, drawnTranscripts, chosenTab, shownAgent, pagePlace, links],
  );

  const { files } = panel;

  const changes = panel.changes;

  const terminalsOffered = useAppStateSlice(selectCapability(HOST_CAPABILITY.TERMINALS)) === true;

  const terminalsHere = terminalsOffered && !single;

  const terminals = !terminalsHere
    ? NO_TERMINALS
    : panel.terminals.filter((each) => drawsTerminal(each, { taskAgents: agents.agentIds }));

  const localsOffered =
    useAppStateSlice(selectCapability(HOST_CAPABILITY.LOCAL_TERMINALS)) === true;

  const localsHere = localsOffered && !single;

  const locals = !localsHere
    ? NO_LOCALS
    : panel.locals.filter((each) => drawsLocal(each, { taskAgents: agents.agentIds }));

  const agentsOf = useAgentsElsewhere(agents, [
    ...terminals.map((each) => each.terminal),
    ...locals.map((each) => each.local),
  ]);

  const cloudListed = useCloudBrowserTabs(taskPlace, !single);
  const cloudDraftsHeld = useCloudBrowserDrafts(taskPlace, !single);
  const cloudDesktopsHeld = useCloudDesktops(taskPlace, !single);

  const cloudBrowsers = useMemo(() => {
    if (taskPlace === undefined) return NO_CLOUD_BROWSERS;

    const ownerOf = (agentId: string): CloudBrowserOwner => {
      const subject = agentSubject(agents, agentId, drawnTranscripts, false);

      return {
        name: subject.name,
        icon: <AgentGlyph agent={subject.agent} />,
        subject,
        models: agents.models,
        onOpen: () => onOpenTarget({ kind: TOOL_TARGET.AGENT, agent: agentId }),
      };
    };

    const drawn: DrawnCloudBrowser[] = [
      ...(cloudListed ?? []).map((tab) => ({ id: tab.id, tab, owner: ownerOf(tab.agentId) })),
      ...cloudDraftsHeld.map((draft) => ({
        id: draft.id,
        draft,
        place: taskPlace,
        owner: ownerOf(draft.agentId),
      })),
      ...cloudDesktopsHeld.map((desktop) => ({
        id: desktop.id,
        desktop,
        place: taskPlace,
        owner: ownerOf(desktop.agentId),
      })),
    ];

    return drawn.length === 0 ? NO_CLOUD_BROWSERS : drawn;
  }, [
    taskPlace,
    cloudListed,
    cloudDraftsHeld,
    cloudDesktopsHeld,
    agents,
    drawnTranscripts,
    onOpenTarget,
  ]);

  const listedBrowsers = useMemo(
    () =>
      cloudBrowsers.flatMap((drawn) =>
        "tab" in drawn && (panel.agent === undefined || drawn.tab.agentId === panel.agent)
          ? [
              {
                id: drawn.id,
                title: cloudBrowserTitleOf(drawn),
                address: drawn.tab.address,
                owner: drawn.owner,
              },
            ]
          : [],
      ),
    [cloudBrowsers, panel.agent],
  );

  const cloudBrowserLabel = (id: string) => {
    const drawn = cloudBrowsers.find((each) => each.id === id);

    return drawn === undefined ? TAB_WORDS.BROWSER : cloudBrowserTitleOf(drawn);
  };

  const viewedAgent = shownAgent ?? (panel.tab === undefined ? undefined : agentOfTab(panel.tab));
  const account = useWindowAccount();

  const cloudDrafts = {
    onOpened: (place: BrowserTabsPlace, draftId: string, opened: AgentBrowserTab) => {
      discardCloudDraft(account, place, draftId);
      panel.onChoose(cloudBrowserTab(opened.id));
    },
    onDiscard: (place: BrowserTabsPlace, draftId: string) =>
      discardCloudDraft(account, place, draftId),
  };

  const drawnPages = usePageLines(pagePlace);
  const pageLines = drawnPages.lines ?? NO_PAGES;

  const shownPage = tab === undefined ? undefined : panel.pages.find((each) => sameTab(each, tab));

  const pageShown =
    shown &&
    panel.open &&
    !listing &&
    shownPage !== undefined &&
    pageStandsOn(shownPage, pagePlace);

  usePageOpenSpan(shownPage?.page, pageShown, drawnPages);

  const pagesElsewhere = useMemo(
    () =>
      panel.pages.filter(
        (tab) => !pageStandsOn(tab, pagePlace) && panel.strip.some((each) => sameTab(each, tab)),
      ),
    [panel.pages, panel.strip, pagePlace],
  );

  const besidePlaces = useMemo(
    () => placesBeside(pagesElsewhere, pagePlace),
    [pagesElsewhere, pagePlace],
  );

  const besideReads = useReads(besidePlaces.map((place) => pagesQuery(place)));

  const besidePages = useMemo(
    () =>
      new Map(
        besideReads.flatMap((read, at) => {
          const place = besidePlaces[at];

          return place === undefined ? [] : [[pagePlaceId(place), heldValue(read)] as const];
        }),
      ),
    [besidePlaces, besideReads],
  );

  const pageTabs = panel.pages.flatMap((tab): DrawnPage[] => {
    const place = tab.place ?? pagePlace;

    if (place === undefined) return [];

    const listed = pageStandsOn(tab, pagePlace)
      ? pageLines
      : pagesElsewhere.includes(tab)
        ? besidePages.get(pagePlaceId(place))
        : undefined;

    const line = listed?.find((each) => each.id === tab.page);

    return line === undefined ? [] : [{ tab, line, place }];
  });

  const keptPages = useKeptPages(tab, pageTabs);

  const label =
    tab === undefined
      ? undefined
      : stripTabTitle(tab, {
          agent: (agentId) => taskAgentLabel(agents, agentId) ?? TAB_WORDS.AGENT,
          subagent: (subagent) => subagents.find((each) => sameTab(each.tab, subagent))?.label,
          file: (path) => path,
          pullRequest: (changes) => changesLook(changes, pullRequestNames).label,
          page: (page) => pageTabs.find((each) => sameTab(each.tab, page))?.line.title,
          browser: cloudBrowserLabel,
        });

  const keys = shown;
  const { heldIds } = agents;
  const { onCarry } = panel;

  const carryToAgent = useCallback(
    (address: Address) => {
      if (address.kind !== ADDRESS.PLACE || address.routed === undefined) return;
      const { declared, link } = address.routed;
      const { place } = link;

      if (declared !== LINK_ROUTED_PLACE.AGENT && declared !== LINK_ROUTED_PLACE.MESSAGE) return;

      if (place.kind !== LINK_DESTINATION.AGENT && place.kind !== LINK_DESTINATION.MESSAGE) return;

      if (heldIds === undefined || heldIds.includes(place.agentId)) return;
      onCarry();
    },
    [heldIds, onCarry],
  );

  const tabId = useId();
  const panelId = useId();
  const wiring: PanelWiring | undefined = listing ? undefined : { tab: tabId, panel: panelId };
  const openLocal = useOpenLocalTab(panel, noFocusMove);
  const taskPullRequests = useTaskPullRequests(taskId);

  const changesPeople = useChangesPeopleOf(
    useMemo(
      () =>
        changesOffers(taskPullRequests, agents).map(
          ({ address }) => [tabKey(changesTab(address)), address] as const,
        ),
      [taskPullRequests, agents],
    ),
  );

  const offers =
    taskId === undefined
      ? NO_OFFERS
      : panelOffers({
          account,
          taskId,
          panel,
          agents,
          pages: pageLines,
          onNewLocal: localsHere ? (agentId: string) => openLocal(agentId, true) : undefined,
          viewedAgent,
          listedBrowsers,
          pullRequests: taskPullRequests,
          cards: {
            agents,
            held: drawnTranscripts,
            pagePlace,
            shownAgent,
            onOpenAgent: (agent) => onOpenTarget({ kind: TOOL_TARGET.AGENT, agent }),
            people: changesPeople,
          },
        });

  if (!panel.open) {
    return panel.toggleAsked ? (
      <ToggleOffers entries={offers} onAnswered={panel.onToggleAskedAnswered} />
    ) : null;
  }

  const drawTab = (drawn: SidePanelTab, onTop: boolean) => (
    <PanelHeadRoomContext value={single && onTop ? setHeadRoom : undefined}>
      <HandTabActionsContext value={(actions) => handTabActions(drawn, actions)}>
        <TabContent
          tab={drawn}
          taskId={taskId}
          workspaceId={workspaceId}
          pagePlace={pagePlace}
          repository={repository}
          files={files}
          pages={pageTabs}
          openPages={panel.pages}
          agents={agents}
          agentsOf={agentsOf}
          standings={standings}
          shown={keys && onTop}
          onOpenTarget={onOpenTarget}
          cards={cards}
          onWorkerStatus={views.onWorkerStatus}
          onWorkerHeld={views.onWorkerHeld}
          fileTree={fileTree}
          onBrowseFile={panel.onBrowseFile}
          onFileHistory={panel.onFileHistory}
          onCloseTab={panel.onClose}
          pullRequestViews={panel.pullRequestViews}
          onPullRequestView={panel.onPullRequestView}
          onOpenPullRequest={(pullRequest) =>
            showPullRequest(panel, pullRequest, PULL_REQUEST_VIEW.CONVERSATION)
          }
          cloudBrowsers={cloudBrowsers}
          cloudDrafts={cloudDrafts}
          transcript={transcript}
          thread={thread}
          inboxThread={inboxThread}
          onTabActions={handTabActions}
        />
      </HandTabActionsContext>
    </PanelHeadRoomContext>
  );

  const pushed = pushedPullRequest(panel);

  return (
    <PanelFrame
      panel={panel}
      edge={edge}
      label="Panel"
      host={host.kind}
      barRoom={barRoom}
      onBarRoom={single ? undefined : setBarRoom}
      headRoom={single ? headRoom : null}
      banner={banner}
      switched={switched}
      seated={seated}
      close={
        seated || !single || listing || tab === undefined ? undefined : (
          <Tooltip label="Close" keys={commandKeys(APP_COMMAND.CLOSE_TAB)} fixedCopy>
            <IconButton
              icon={<CloseIcon />}
              label="Close"
              onClick={
                openTabs.length > 1 ? () => closeTab(tab) : closesPanel(() => closeTab(tab), panel)
              }
            />
          </Tooltip>
        )
      }
      onLeavingHere={carryToAgent}
      head={
        switched && ownActivity !== undefined && phone !== undefined ? (
          <PanelPhoneHead
            back={
              listing || pushed === undefined
                ? phone
                : { back: pushedBack(pushed), onBack: panel.onPullRequestUp }
            }
            head={listing ? undefined : phonePullRequestHead(panel)}
            title={listing ? TABS : (label ?? PANEL_LABEL)}
            titleReplayMasked={!listing && label !== undefined}
            listing={listing}
            shown={ownShown}
            onList={() => setOwnListed(true)}
            onCloseShown={tab === undefined ? undefined : () => panel.onClose(tab)}
          />
        ) : null
      }
      tabs={
        <PanelTabs
          panel={panel}
          taskId={taskId}
          barSlot={single ? <div ref={setBarRoom} className="contents" /> : undefined}
          docked={single && headRoom !== null}
          keys={keys && focused}
          unread={unread}
          agents={agents}
          agentsOf={agentsOf}
          subagents={subagents}
          files={files}
          changes={changes}
          names={pullRequestNames}
          pages={pageTabs}
          terminals={terminals}
          locals={locals}
          cloudBrowsers={cloudBrowsers}
          offers={offers}
          held={drawnTranscripts}
          wiring={wiring}
          handed={handed.find((each) => sameTab(each.tab, tab))}
          onOpenAgent={(agent) => onOpenTarget({ kind: TOOL_TARGET.AGENT, agent })}
          shownAgent={shownAgent}
          shown={shown}
          transcriptDoors={transcriptDoors}
          activity={
            switched
              ? {
                  slot: listing ? activitySlot : null,
                  onListed: activity.onListed,
                  onShown: activity.onShown,
                }
              : undefined
          }
        />
      }
    >
      {listing ? (
        <Fill ref={setActivitySlot} className="side-panel-content" />
      ) : tab === undefined ? (
        <Fill className="side-panel-content" />
      ) : (
        <FindScope
          className="side-panel-content"
          role={single ? "region" : "tabpanel"}
          id={panelId}
          aria-label={label}
          aria-labelledby={single ? undefined : tabId}
          active={keys && focused && stripTabTakesFind(tab) && !isWarmTab(tab)}
          subject={{ task: taskId, tab }}
        >
          <KeptPageTabs
            pages={keptPages}
            tab={tab}
            ownMenu={!single}
            findActive={keys && focused}
            agents={agents}
            onOpenTarget={onOpenTarget}
            onTabActions={handTabActions}
          />
          <WarmTabs
            tab={tab}
            open={single ? openTabs.filter(isThreadTab) : openTabs}
            taskId={taskId}
            findActive={keys && focused}
            draw={drawTab}
          />
          {isWarmTab(tab) ? null : drawTab(tab, true)}
        </FindScope>
      )}
    </PanelFrame>
  );
}

function PanelTabsRow({ children }: { children: React.ReactNode }): React.JSX.Element {
  return (
    <div className="side-panel-tabs @container flex min-w-0 flex-auto items-center gap-list-gap">
      {children}
    </div>
  );
}

export function SidePanelSkeleton({
  drawing,
  panel,
}: {
  drawing: Omit<SidePanelDrawing, "panel">;
  panel: SidePanelControl;
}): React.JSX.Element {
  return (
    <PanelFrame {...drawing} panel={panel} label="Panel" host={SIDE_PANEL_HOST.TASK} tabs={null}>
      {null}
    </PanelFrame>
  );
}

const TABS = "Tabs";

const PANEL_THING = "Panel";

const PANEL_LABEL = "Panel";

function PanelPhoneHead({
  back,
  head,
  title,
  titleReplayMasked,
  listing,
  shown,
  onList,
  onCloseShown,
}: {
  back: PanelPhoneBack;
  head: PhonePullRequestHead | undefined;
  title: string;
  titleReplayMasked: boolean;
  listing: boolean;
  shown: ShownTab | undefined;
  onList: () => void;
  onCloseShown: (() => void) | undefined;
}): React.JSX.Element {
  return (
    <PhoneHead
      place="panel"
      start={<PhoneBack back={{ label: back.back, onPress: back.onBack }} />}
      title={
        head === undefined ? title : "path" in head ? <TaskHeadPath path={head.path} /> : head.title
      }
      titleReplayMasked={
        head === undefined ? titleReplayMasked : "title" in head && head.titleReplayMasked
      }
      end={
        <PlaceMore
          thing={PANEL_THING}
          shown
          groups={(opener) => {
            const tabActions =
              listing || shown === undefined
                ? []
                : shown
                    .groups(opener)
                    .map((group) =>
                      group.map((item) =>
                        "items" in item || "panel" in item || "groups" in item
                          ? item
                          : { ...item, detail: item.detail ?? shown.label, replayMasked: true },
                      ),
                    );

            return [
              [
                { label: TABS, icon: <ListIcon />, checked: listing, onSelect: onList },
                ...(listing || onCloseShown === undefined
                  ? []
                  : [
                      {
                        ...commandAction(PANEL_COMMAND.CLOSE_TAB, onCloseShown, shown?.subject),
                        detail: shown?.label ?? title,
                        replayMasked: true,
                      },
                    ]),
              ],
              ...phoneFindGroups(),
              ...tabActions,
            ].filter((group) => group.length > 0);
          }}
        />
      }
    />
  );
}

function PanelFrame({
  panel,
  edge,
  label,
  host,
  barRoom = null,
  onBarRoom,
  headRoom = null,
  tabs,
  banner,
  switched = false,
  seated = false,
  close,
  head,
  onLeavingHere,
  children,
}: Omit<SidePanelDrawing, "panel"> & {
  panel: Pick<
    SidePanelControl,
    "width" | "fullScreen" | "fullScreenOnly" | "expands" | "onToggleFullScreen"
  >;
  label: string;
  host: SidePanelHost["kind"];
  barRoom?: HTMLElement | null | undefined;
  onBarRoom?: ((room: HTMLElement | null) => void) | undefined;
  headRoom?: HTMLElement | null | undefined;
  tabs: React.ReactNode;
  banner?: React.ReactNode;
  switched?: boolean;
  seated?: boolean;
  close?: React.ReactNode;
  head?: React.ReactNode;
  onLeavingHere?: ((address: Address) => void) | undefined;
  children: React.ReactNode;
}): React.JSX.Element {
  const room = useSelector(fullScreenRoomStore);
  const keptShown = useKeptShownNow();
  const beside = host !== SIDE_PANEL_HOST.TASK || !keptShown ? null : room;
  const covers = panel.fullScreen && !seated;
  useShellMark(seated ? undefined : SHELL_MARK.SIDE_PANEL);
  useShellMark(covers ? SHELL_MARK.FULL_SCREEN_PANEL : undefined);

  useAppCommand(
    APP_COMMAND.EXIT_FULL_SCREEN,
    panel.fullScreen ? panel.onToggleFullScreen : undefined,
  );

  const fullScreenToggle =
    panel.fullScreenOnly || !panel.expands ? null : (
      <FullScreenToggle fullScreen={panel.fullScreen} onToggle={panel.onToggleFullScreen} />
    );

  const bar = (
    <>
      {tabs}
      {onBarRoom === undefined ? null : <div ref={onBarRoom} className="contents" />}
      {beside === null ? fullScreenToggle : null}
      {close}
    </>
  );

  return (
    <>
      {covers && !panel.fullScreenOnly ? (
        <div
          className="side-panel-room min-w-0 max-w-side-panel flex-none"
          style={{ width: panel.width }}
        />
      ) : null}
      <aside
        className={cn(
          "side-panel relative flex min-w-0 flex-col",
          seated ? "min-h-0 flex-1" : "max-w-side-panel flex-none border-l border-border",
        )}
        aria-label={label}
        data-full-screen={String(covers)}
        data-host={host}
        data-pane-switch={switched ? "" : undefined}
        data-head-docked={headRoom === null ? undefined : ""}
        data-popover-room=""
        style={covers || seated ? undefined : { width: panel.width }}
      >
        {headRoom === null ? (
          <div className="side-panel-bar">{bar}</div>
        ) : (
          createPortal(bar, headRoom)
        )}
        {head}
        {panel.fullScreen ? banner : null}
        <PanelBarRoomContext value={barRoom}>
          {onLeavingHere === undefined ? (
            children
          ) : (
            <OnLeavingHere leaving={onLeavingHere}>{children}</OnLeavingHere>
          )}
        </PanelBarRoomContext>
        {covers || seated ? null : <ResizeEdge edge={edge} />}
      </aside>
      {beside === null || fullScreenToggle === null ? null : createPortal(fullScreenToggle, beside)}
    </>
  );
}
