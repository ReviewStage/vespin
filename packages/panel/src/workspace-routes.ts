import { DRAFTS_TAB, type DraftsTab } from "@repo/features/drafts-sent-model";
import { machineOfFragment } from "@repo/features/link-grammar";
import { workspaceOfSlug } from "@repo/features/workspace-wire";
import { type SettingsView, settingsViewNamed } from "@repo/settings/settings-views";
import { useQuery } from "@tanstack/react-query";
import { useNavigate, useRouter } from "@tanstack/react-router";
import { useSelector } from "@tanstack/react-store";
import { useAdminView } from "./admin/admin-route.js";
import type { AdminView } from "./admin/routing.js";
import { useAutomationsPlace } from "./automations-route.js";
import { type InboxRoute, useInboxRoute } from "./inbox-route.js";
import { automationsQuery } from "./live-reads.js";
import { placeParamsOf } from "./places/place-params.js";
import { type PersonLanding, useRoutedExits, useRoutedMemory } from "./places/routed-exits.js";
import {
  ROUTED_PLACE,
  routedPlaceOf,
  useWindowPlace,
  useWindowPlaceAt,
  useWindowPlaceNow,
} from "./places/routed-places.js";
import { useRouteAccess } from "./route-gates.js";
import { AUTOMATIONS_PAGE, type AutomationsPlace } from "./tasks/automations-place.js";

export interface HomeRoute {
  readonly open: boolean;
  readonly standingIn: string | undefined;
  readonly onOpen: () => void;
  readonly onTurn: (workspace: string, pushes?: boolean) => void;
}

export function useHomeRoute(input: { listed: () => string | undefined }): HomeRoute {
  const navigate = useNavigate();
  const here = useWindowPlaceAt(ROUTED_PLACE.HOME);
  const placeNow = useWindowPlaceNow();
  const open = here !== undefined;
  const standingIn = here?.params.workspace;

  const onOpen = () => {
    if (placeNow().place === ROUTED_PLACE.HOME) return;
    const workspace = input.listed();

    if (workspace === undefined) void navigate({ to: "/app" });
    else void navigate({ to: "/$workspace", params: { workspace } });
  };

  const onTurn = (workspace: string, pushes = false) => {
    const now = placeNow();

    if (now.place === ROUTED_PLACE.HOME && now.params.workspace === workspace) return;
    void navigate({ to: "/$workspace", params: { workspace }, replace: !pushes });
  };

  return { open, standingIn, onOpen, onTurn };
}

export interface BoardRoute {
  readonly open: boolean;
  readonly standingIn: string | undefined;
  readonly onOpen: (workspace: string) => void;
  readonly onTurn: (workspace: string, pushes?: boolean) => void;
  readonly onPreload: (workspace: string) => void;
}

export interface PersonRoute {
  readonly userId: string | undefined;
  readonly name: string | undefined;
  readonly workspace: string | undefined;
  readonly landing: PersonLanding | undefined;
  readonly onOpen: (
    userId: string,
    name: string | undefined,
    workspace: string,
    machineId?: string,
  ) => void;
  readonly onClose: () => void;
  readonly onPreload: (userId: string, workspace: string) => void;
}

export function useBoardRoute(): BoardRoute {
  const exits = useRoutedExits();
  const router = useRouter();
  const navigate = useNavigate();
  const here = useWindowPlace();
  const open = here.place === ROUTED_PLACE.BOARD;
  const standingIn = open ? here.params.workspace : undefined;

  const onOpen = (workspace: string) => {
    if (standingIn === workspace) {
      exits.stay();

      return;
    }

    void navigate({ to: "/$workspace/tasks", params: { workspace } });
  };

  const onTurn = (workspace: string, pushes = false) => {
    if (standingIn === workspace) return;
    void navigate({ to: "/$workspace/tasks", params: { workspace }, replace: !pushes });
  };

  const onPreload = (workspace: string) => {
    void router.preloadRoute({ to: "/$workspace/tasks", params: { workspace } });
  };

  return { open, standingIn, onOpen, onTurn, onPreload };
}

export interface DraftsRoute {
  readonly open: boolean;
  readonly onOpen: (workspace: string) => void;
}

export function useDraftsRoute(): DraftsRoute {
  const exits = useRoutedExits();
  const navigate = useNavigate();
  const here = useWindowPlace();
  const open = here.place === ROUTED_PLACE.DRAFTS;
  const standingIn = open ? here.params.workspace : undefined;

  const onOpen = (workspace: string) => {
    if (standingIn === workspace) {
      exits.stay();

      return;
    }

    void navigate({ to: "/$workspace/drafts", params: { workspace } });
  };

  return { open, onOpen };
}

export interface DraftsTabRoute {
  readonly tab: DraftsTab;
  readonly onTab: (tab: DraftsTab) => void;
}

const PANEL_DRAFTS_TABS = [DRAFTS_TAB.DRAFTS, DRAFTS_TAB.SENT] as const;

function draftsTabOf(named: string | undefined): DraftsTab {
  return PANEL_DRAFTS_TABS.find((tab) => tab === named) ?? DRAFTS_TAB.DRAFTS;
}

export function useDraftsTab(): DraftsTabRoute {
  const navigate = useNavigate();
  const here = useWindowPlaceAt(ROUTED_PLACE.DRAFTS);
  const placeNow = useWindowPlaceNow();
  const tab = draftsTabOf(here?.search.tab);

  const onTab = (next: DraftsTab) => {
    const now = placeNow();
    const workspace = now.place === ROUTED_PLACE.DRAFTS ? now.params.workspace : undefined;

    if (workspace === undefined || draftsTabOf(now.search.tab) === next) return;
    void navigate({
      to: "/$workspace/drafts",
      params: { workspace },
      search: next === DRAFTS_TAB.DRAFTS ? {} : { tab: next },
      replace: true,
    });
  };

  return { tab, onTab };
}

export interface SearchRoute {
  readonly open: boolean;
  readonly onOpen: (workspace: string) => void;
}

export function useSearchRoute(): SearchRoute {
  const exits = useRoutedExits();
  const navigate = useNavigate();
  const here = useWindowPlace();
  const open = here.place === ROUTED_PLACE.SEARCH;
  const standingIn = open ? here.params.workspace : undefined;

  const onOpen = (workspace: string) => {
    if (standingIn === workspace) {
      exits.stay();

      return;
    }

    void navigate({ to: "/$workspace/search", params: { workspace } });
  };

  return { open, onOpen };
}

export function usePersonPreload(): PersonRoute["onPreload"] {
  const router = useRouter();

  return (to, toWorkspace) => {
    void router.preloadRoute({
      to: "/$workspace/person/$userId",
      params: { workspace: toWorkspace, userId: to },
    });
  };
}

export function usePersonRoute(): PersonRoute {
  const exits = useRoutedExits();
  const onPreload = usePersonPreload();
  const navigate = useNavigate();
  const here = useWindowPlace();
  const { personNames: names, personLanding: landings } = useRoutedMemory();
  const open = here.place === ROUTED_PLACE.PERSON;
  const userId = open ? here.params.userId : undefined;
  const name = useSelector(names, (held) => (userId === undefined ? undefined : held.get(userId)));
  const workspace = open ? here.params.workspace : undefined;
  const asked = useSelector(landings, (held) => (held.at?.userId === userId ? held.at : undefined));
  const neverAsked = useSelector(landings, (held) => held.asks === 0);

  const loaded = machineOfFragment(here.href.split("#")[1] ?? "");

  const landing =
    asked ??
    (neverAsked && userId !== undefined && loaded !== undefined
      ? { userId, machineId: loaded, ask: 0 }
      : undefined);

  const onOpen = (
    to: string,
    named: string | undefined,
    toWorkspace: string,
    machineId?: string,
  ) => {
    if (named !== undefined) names.setState((held) => new Map(held).set(to, named));

    landings.setState(({ asks }) => ({
      asks: asks + 1,
      at: machineId === undefined ? undefined : { userId: to, machineId, ask: asks + 1 },
    }));

    if (to === userId && toWorkspace === workspace) {
      exits.stay();

      return;
    }

    void navigate({
      to: "/$workspace/person/$userId",
      params: { workspace: toWorkspace, userId: to },
    });
  };

  return {
    userId,
    name,
    workspace,
    landing,
    onOpen,
    onClose: () => exits.leave(),
    onPreload,
  };
}

export interface RoutedViews {
  readonly board: boolean;
  readonly person: Pick<PersonRoute, "userId" | "name" | "workspace">;
  readonly automations: AutomationsPlace | undefined;
  readonly automationName: string | undefined;
  readonly inbox: Pick<InboxRoute, "open" | "chosen">;
  readonly admin: AdminView | undefined;
  readonly settings: SettingsView | undefined;
}

export function useRoutedViews(): RoutedViews {
  const { open } = useBoardRoute();
  const { userId, name, workspace } = usePersonRoute();
  const automations = useAutomationsPlace();
  const here = useWindowPlace();
  const access = useRouteAccess();
  const inbox = useInboxRoute();
  const admin = useAdminView();
  const { place } = automations;
  const editing = automations.open && place.kind === AUTOMATIONS_PAGE.EDIT ? place : undefined;

  const automationsOf =
    editing === undefined || automations.standingIn === undefined
      ? undefined
      : workspaceOfSlug(access.workspaces, automations.standingIn)?.id;

  const automationName = useQuery({
    ...automationsQuery(automationsOf),
    select: (listed) => listed.find((each) => each.id === editing?.automationId)?.name,
  }).data;

  return {
    board: open,
    person: { userId, name, workspace },
    automations: automations.open ? place : undefined,
    automationName: editing === undefined ? undefined : automationName,
    inbox: { open: inbox.open, chosen: inbox.chosen },
    admin: here.place === ROUTED_PLACE.ADMIN ? admin : undefined,
    settings:
      here.place === ROUTED_PLACE.SETTINGS ? settingsViewNamed(here.params.page) : undefined,
  };
}

export interface UnknownWorkspaceRoute {
  readonly workspace: string | undefined;
  readonly onOpen: (workspace: string) => void;
}

export function useUnknownWorkspaceRoute(): UnknownWorkspaceRoute {
  const exits = useRoutedExits();
  const router = useRouter();
  const navigate = useNavigate();
  const here = useWindowPlace();
  const access = useRouteAccess();
  const open = here.place === ROUTED_PLACE.UNKNOWN_WORKSPACE;
  const standingIn = open ? here.params.workspace : undefined;

  const onOpen = (workspace: string) => {
    const matches = router.matchRoutes(router.history.location.pathname);
    const standing = routedPlaceOf(matches, access) === ROUTED_PLACE.UNKNOWN_WORKSPACE;

    if (standing && placeParamsOf(matches).workspace === workspace) {
      exits.stay();

      return;
    }

    void navigate({ to: "/$workspace", params: { workspace }, replace: true });
  };

  return { workspace: standingIn, onOpen };
}
