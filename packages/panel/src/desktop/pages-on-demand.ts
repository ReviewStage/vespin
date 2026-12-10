import { LANDED_FAILURE, LazyBoundary } from "@repo/ui/lazy-boundary";
import { loadMarkdown } from "@repo/ui/markdown-load";
import { STRIP_TAB_KIND, type StripTabKind } from "@repo/ui/tab-strip-model";
import {
  type ComponentProps,
  type ComponentType,
  createElement,
  lazy,
  useEffect,
  useState,
} from "react";
import type { PullRequestTab } from "../tasks/agent-pull-request-tab.js";
import type { AgentTab } from "../tasks/agent-tab.js";
import type { CloudBrowserDraftPane, CloudBrowserPane } from "../tasks/cloud-browser-pane.js";
import type {
  DescriptionCommentLayer,
  HeldComments,
  HeldPin,
  NewCommentCard,
  NoteQuote,
  PageCommentLayer,
  PageComments,
  PendingPageComment,
} from "../tasks/description-comments.js";
import type { FileView } from "../tasks/file-view.js";
import type { ManagerChatTab, ManagerThreadTab } from "../tasks/manager-chat-tab.js";
import type { PagePane } from "../tasks/page-pane.js";
import type { TerminalTab } from "../tasks/terminal-tab.js";
import type { ManagerSettingsBodyProps } from "./manager-settings-dialog.js";

export const PLACE_ON_DEMAND = {
  PAGE: "page",
  TAB: "tab",
  CHAT: "chat",
} as const;

export type PlaceOnDemand = (typeof PLACE_ON_DEMAND)[keyof typeof PLACE_ON_DEMAND];

interface OnDemand<Loaded> {
  readonly load: () => Promise<Loaded>;
  readonly landed: () => Loaded | undefined;
  readonly loaded: () => boolean;
  readonly prefetch: () => Promise<void>;
}

function onDemand<Loaded>(load: () => Promise<Loaded>): OnDemand<Loaded> {
  let landed: Loaded | undefined;

  const landing = (): Promise<Loaded> =>
    load().then((loaded) => {
      landed = loaded;

      return loaded;
    });

  return {
    load: landing,
    landed: () => landed,
    loaded: () => landed !== undefined,
    prefetch: () => landing().then(() => undefined),
  };
}

interface Gate {
  readonly opened: Promise<void>;
  readonly open: () => void;
}

function gate(): Gate {
  let open = (): void => undefined;

  const opened = new Promise<void>((resolve) => {
    open = resolve;
  });

  return { opened, open: () => open() };
}

function drawnOnDemand<Loaded, Props extends object>(
  place: OnDemand<Loaded>,
  pick: (loaded: Loaded) => ComponentType<Props>,
): ComponentType<Props> {
  const Lazy = lazy(() => place.load().then((loaded) => ({ default: pick(loaded) })));

  return function DrawnOnDemand(props: Props) {
    const [landed] = useState(place.landed);

    return createElement(landed === undefined ? Lazy : pick(landed), props);
  };
}

interface LoadFailure {
  readonly cause: unknown;
}

function quietOnDemand<Loaded, Props extends object>(
  place: OnDemand<Loaded>,
  pick: (loaded: Loaded) => ComponentType<Props>,
): ComponentType<Props> {
  return function QuietOnDemand(props: Props) {
    const [landed, setLanded] = useState(place.landed);
    const [failed, setFailed] = useState<LoadFailure>();

    useEffect(() => {
      if (landed !== undefined) return;
      let mounted = true;

      place.load().then(
        (loaded) => {
          if (mounted) setLanded(() => loaded);
        },
        (cause: unknown) => {
          if (mounted) setFailed({ cause });
        },
      );

      return () => {
        mounted = false;
      };
    }, [landed]);

    if (failed !== undefined) throw failed.cause;

    const drawn = landed ?? place.landed();

    return drawn === undefined ? null : createElement(pick(drawn), props);
  };
}

function boundedOnDemand<Loaded, Props extends object>(
  place: OnDemand<Loaded>,
  pick: (loaded: Loaded) => ComponentType<Props>,
): ComponentType<Props> {
  const Drawn = quietOnDemand(place, pick);

  return function BoundedOnDemand(props: Props) {
    return createElement(LazyBoundary, {
      fallback: null,
      loaded: place.loaded,
      landedFailure: LANDED_FAILURE.PASSED_UP,
      children: createElement(Drawn, props),
    });
  };
}

const descriptionComments = onDemand(() => import("../tasks/description-comments.js"));

const cloudBrowserPane = onDemand(() => import("../tasks/cloud-browser-pane.js"));

const pagePane = onDemand(() => import("../tasks/page-pane.js"));

const fileView = onDemand(() => import("../tasks/file-view.js"));

const terminalTab = onDemand(() => import("../tasks/terminal-tab.js"));

const PANEL_CONTENT: ReadonlyMap<StripTabKind, OnDemand<unknown>> = new Map<
  StripTabKind,
  OnDemand<unknown>
>([
  [STRIP_TAB_KIND.CLOUD_BROWSER, cloudBrowserPane],
  [STRIP_TAB_KIND.PAGE, pagePane],
  [STRIP_TAB_KIND.FILE, fileView],
  [STRIP_TAB_KIND.TERMINAL, terminalTab],
  [STRIP_TAB_KIND.LOCAL, terminalTab],
]);

const pullRequestTab = onDemand(() => import("../tasks/agent-pull-request-tab.js"));

const agentPage = onDemand(() => import("./desktop-agent-page.js"));

const agentTab = onDemand(() => import("../tasks/agent-tab.js"));

const managerChat = onDemand(() => import("../tasks/manager-chat-tab.js"));

const managerSettings = onDemand(() =>
  Promise.all([import("./manager-settings-body.js"), loadMarkdown()]).then(([body]) => body),
);

const PLACES_ON_DEMAND: Readonly<Record<PlaceOnDemand, () => Promise<void>>> = {
  [PLACE_ON_DEMAND.PAGE]: agentPage.prefetch,
  [PLACE_ON_DEMAND.TAB]: agentTab.prefetch,
  [PLACE_ON_DEMAND.CHAT]: managerChat.prefetch,
};

const pullRequestTabGate = gate();

const PREFETCH_ORDER: readonly PlaceOnDemand[] = [
  PLACE_ON_DEMAND.TAB,
  PLACE_ON_DEMAND.CHAT,
  PLACE_ON_DEMAND.PAGE,
];

export const PULL_REQUEST_TAB: ComponentType<ComponentProps<typeof PullRequestTab>> = drawnOnDemand(
  pullRequestTab,
  (loaded) => loaded.PullRequestTab,
);

export const TURN_CHANGES_TAB = drawnOnDemand(pullRequestTab, (loaded) => loaded.TurnChangesTab);

export const AGENT_ROUTE_PAGE = drawnOnDemand(agentPage, (loaded) => loaded.AgentRoutePage);

export const AGENT_TAB: ComponentType<ComponentProps<typeof AgentTab>> = drawnOnDemand(
  agentTab,
  (loaded) => loaded.AgentTab,
);

export const AGENT_SUBAGENT_TAB = drawnOnDemand(agentTab, (loaded) => loaded.AgentSubagentTab);

export const MANAGER_CHAT_TAB: ComponentType<ComponentProps<typeof ManagerChatTab>> = drawnOnDemand(
  managerChat,
  (loaded) => loaded.ManagerChatTab,
);

export const MANAGER_THREAD_TAB: ComponentType<ComponentProps<typeof ManagerThreadTab>> =
  drawnOnDemand(managerChat, (loaded) => loaded.ManagerThreadTab);

export const MANAGER_THREAD_BOX = drawnOnDemand(managerChat, (loaded) => loaded.ManagerThreadBox);

export const MANAGER_SETTINGS_BODY: ComponentType<ManagerSettingsBodyProps> = drawnOnDemand(
  managerSettings,
  (loaded) => loaded.ManagerSettingsBody,
);

export const DESCRIPTION_COMMENT_LAYER: ComponentType<
  ComponentProps<typeof DescriptionCommentLayer>
> = boundedOnDemand(descriptionComments, (loaded) => loaded.DescriptionCommentLayer);

export const PAGE_COMMENT_LAYER: ComponentType<ComponentProps<typeof PageCommentLayer>> =
  boundedOnDemand(descriptionComments, (loaded) => loaded.PageCommentLayer);

export const PAGE_COMMENTS: ComponentType<ComponentProps<typeof PageComments>> = boundedOnDemand(
  descriptionComments,
  (loaded) => loaded.PageComments,
);

export const PENDING_PAGE_COMMENT: ComponentType<ComponentProps<typeof PendingPageComment>> =
  boundedOnDemand(descriptionComments, (loaded) => loaded.PendingPageComment);

export const HELD_COMMENTS: ComponentType<ComponentProps<typeof HeldComments>> = boundedOnDemand(
  descriptionComments,
  (loaded) => loaded.HeldComments,
);

export const HELD_PIN: ComponentType<ComponentProps<typeof HeldPin>> = quietOnDemand(
  descriptionComments,
  (loaded) => loaded.HeldPin,
);

export const NEW_COMMENT_CARD: ComponentType<ComponentProps<typeof NewCommentCard>> =
  boundedOnDemand(descriptionComments, (loaded) => loaded.NewCommentCard);

export const NOTE_QUOTE: ComponentType<ComponentProps<typeof NoteQuote>> = boundedOnDemand(
  descriptionComments,
  (loaded) => loaded.NoteQuote,
);

export const CLOUD_BROWSER_PANE: ComponentType<ComponentProps<typeof CloudBrowserPane>> =
  boundedOnDemand(cloudBrowserPane, (loaded) => loaded.CloudBrowserPane);

export const CLOUD_BROWSER_DRAFT_PANE: ComponentType<ComponentProps<typeof CloudBrowserDraftPane>> =
  boundedOnDemand(cloudBrowserPane, (loaded) => loaded.CloudBrowserDraftPane);

export const PAGE_PANE: ComponentType<ComponentProps<typeof PagePane>> = boundedOnDemand(
  pagePane,
  (loaded) => loaded.PagePane,
);

export const FILE_VIEW: ComponentType<ComponentProps<typeof FileView>> = boundedOnDemand(
  fileView,
  (loaded) => loaded.FileView,
);

export const TERMINAL_TAB: ComponentType<ComponentProps<typeof TerminalTab>> = boundedOnDemand(
  terminalTab,
  (loaded) => loaded.TerminalTab,
);

export function loadPanelContent(kinds: Iterable<StripTabKind>): Promise<void> | undefined {
  const owed = [...kinds].flatMap((kind) => {
    const place = PANEL_CONTENT.get(kind);

    return place === undefined || place.loaded() ? [] : [place.prefetch()];
  });

  return owed.length === 0 ? undefined : Promise.all(owed).then(() => undefined);
}

export function prefetchPanelContent(): Promise<void> {
  return loadPanelContent(PANEL_CONTENT.keys()) ?? Promise.resolve();
}

export const prefetchDescriptionComments = descriptionComments.prefetch;

export const descriptionCommentsLoaded = descriptionComments.loaded;

export const pullRequestTabLoaded = pullRequestTab.loaded;

export const agentPageLoaded = agentPage.loaded;

export const agentTabLoaded = agentTab.loaded;

export const managerChatLoaded = managerChat.loaded;

export const managerSettingsLoaded = managerSettings.loaded;

export const prefetchManagerSettings = managerSettings.prefetch;

export const releasePullRequestTabPrefetch = pullRequestTabGate.open;

export function prefetchPullRequestTab(): void {
  void pullRequestTabGate.opened.then(() => pullRequestTab.load()).catch(() => undefined);
}

export function landPlaces(places: readonly PlaceOnDemand[]): Promise<void> {
  return Promise.all(places.map((place) => PLACES_ON_DEMAND[place]())).then(
    () => undefined,
    () => undefined,
  );
}

export function prefetchAgentPlaces(landing?: PlaceOnDemand): Promise<void> {
  const first = landing === undefined ? Promise.resolve() : landPlaces([landing]);

  return PREFETCH_ORDER.reduce<Promise<void>>(
    (after, place) => after.then(() => landPlaces([place])),
    first,
  );
}
