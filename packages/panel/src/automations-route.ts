import { RUNS_SHOWN, type RunsShown } from "@repo/features/automation-list-model";
import { AUTOMATION_PRESET, type AutomationPresetName } from "@repo/features/automation-presets";
import { type NavigateOptions, useNavigate, useRouter } from "@tanstack/react-router";
import { useMemo } from "react";
import { useRoutedExits, useRoutedMemory } from "./places/routed-exits.js";
import {
  AUTOMATION_EDIT_ROUTE,
  AUTOMATION_ROUTE,
  ROUTED_PLACE,
  useWindowPlaceAt,
  useWindowPlaceNow,
  useWindowPlaceOf,
  type WindowPlace,
} from "./places/routed-places.js";
import { pathUnder } from "./route-gates.js";
import { AUTOMATIONS_PAGE, type AutomationsPlace } from "./tasks/automations-place.js";

const AUTOMATIONS_LIST: AutomationsPlace = { kind: AUTOMATIONS_PAGE.LIST };

const AUTOMATIONS_LEAF = {
  "/places/$workspace/automation-pages/automations/": { kind: AUTOMATIONS_PAGE.LIST, runs: false },
  "/places/$workspace/automation-pages/automations/runs": {
    kind: AUTOMATIONS_PAGE.RUNS,
    runs: false,
  },
  "/places/$workspace/automation-pages/automations/new": {
    kind: AUTOMATIONS_PAGE.NEW,
    runs: false,
  },
  [AUTOMATION_ROUTE]: {
    kind: AUTOMATIONS_PAGE.EDIT,
    runs: false,
  },
  [AUTOMATION_EDIT_ROUTE]: {
    kind: AUTOMATIONS_PAGE.EDIT,
    runs: false,
    editor: true,
  },
  "/places/$workspace/automation-pages/automation/$automationId/runs": {
    kind: AUTOMATIONS_PAGE.EDIT,
    runs: true,
  },
  "/places/$workspace/automation-pages/automation/$automationId/run/$runId": {
    kind: AUTOMATIONS_PAGE.EDIT,
    runs: true,
  },
} as const;

export interface AutomationsStanding {
  readonly open: boolean;
  readonly place: AutomationsPlace;
  readonly runs: boolean;
  readonly standingIn: string | undefined;
}

export interface AutomationsRoute extends AutomationsStanding {
  readonly deletedNow: (automationId: string) => boolean;
  readonly setupAddress: string | undefined;
  readonly onOpen: (to: AutomationsPlace, workspace: string, inPlace?: boolean) => void;
  readonly standsAt: (to: AutomationsPlace, workspace: string) => boolean;
  readonly onRuns: (shown: boolean) => void;
  readonly onTurn: (workspace: string, pushes?: boolean) => void;
}

function presetOf(named: string | undefined): AutomationPresetName | undefined {
  return Object.values(AUTOMATION_PRESET).find((preset) => preset === named);
}

function shownOf(named: string | undefined): RunsShown | undefined {
  return Object.values(RUNS_SHOWN).find((shown) => shown === named);
}

function placeOf(
  leaf: string | undefined,
  params: Readonly<Record<string, string | undefined>>,
  search: Readonly<Record<string, string>>,
): { place: AutomationsPlace; runs: boolean } | undefined {
  const page = Object.entries(AUTOMATIONS_LEAF).find(([id]) => id === leaf)?.[1];

  if (page === undefined) return undefined;
  const { automationId, runId } = params;

  if (page.kind === AUTOMATIONS_PAGE.NEW) {
    const preset = presetOf(search.preset);
    const target = search.target === "" ? undefined : search.target;
    const proposal = search.proposal === "" ? undefined : search.proposal;

    return {
      place: {
        kind: page.kind,
        ...(preset === undefined ? undefined : { preset }),
        ...(target === undefined ? undefined : { target }),
        ...(proposal === undefined ? undefined : { proposal }),
      },
      runs: false,
    };
  }

  if (page.kind === AUTOMATIONS_PAGE.RUNS) {
    const shown = shownOf(search.shown);

    return {
      place: { kind: page.kind, ...(shown === undefined ? undefined : { shown }) },
      runs: false,
    };
  }

  if (page.kind !== AUTOMATIONS_PAGE.EDIT) return { place: { kind: page.kind }, runs: false };

  if (automationId === undefined) return undefined;

  if ("editor" in page) {
    return {
      place: { kind: AUTOMATIONS_PAGE.EDIT, automationId, editor: page.editor },
      runs: page.runs,
    };
  }

  const place: AutomationsPlace =
    runId === undefined
      ? { kind: AUTOMATIONS_PAGE.EDIT, automationId }
      : { kind: AUTOMATIONS_PAGE.EDIT, automationId, runId };

  return { place, runs: page.runs };
}

function navigationTo(to: AutomationsPlace, workspace: string): NavigateOptions {
  switch (to.kind) {
    case AUTOMATIONS_PAGE.LIST:
      return { to: "/$workspace/automations", params: { workspace } };
    case AUTOMATIONS_PAGE.RUNS:
      return {
        to: "/$workspace/automations/runs",
        params: { workspace },
        search: to.shown === undefined || to.shown === RUNS_SHOWN.ALL ? {} : { shown: to.shown },
      };
    case AUTOMATIONS_PAGE.NEW:
      return {
        to: "/$workspace/automations/new",
        params: { workspace },
        search: {
          ...(to.preset === undefined ? undefined : { preset: to.preset }),
          ...(to.target === undefined ? undefined : { target: to.target }),
          ...(to.proposal === undefined ? undefined : { proposal: to.proposal }),
        },
      };
    case AUTOMATIONS_PAGE.EDIT:
      if (to.editor === true) {
        return {
          to: "/$workspace/automation/$automationId/edit",
          params: { workspace, automationId: to.automationId },
        };
      }

      return to.runId === undefined
        ? {
            to: "/$workspace/automation/$automationId",
            params: { workspace, automationId: to.automationId },
          }
        : {
            to: "/$workspace/automation/$automationId/run/$runId",
            params: { workspace, automationId: to.automationId, runId: to.runId },
          };
  }
}

function standingAt(here: WindowPlace | undefined): AutomationsStanding {
  const standing =
    here?.place === ROUTED_PLACE.AUTOMATIONS
      ? placeOf(here.leaf, here.params, here.search)
      : undefined;

  return {
    open: standing !== undefined,
    place: standing?.place ?? AUTOMATIONS_LIST,
    runs: standing?.runs ?? false,
    standingIn: standing === undefined ? undefined : here?.params.workspace,
  };
}

export function useAutomationsPlace(): AutomationsStanding {
  const here = useWindowPlaceAt(ROUTED_PLACE.AUTOMATIONS);

  return useMemo(() => standingAt(here), [here]);
}

export function useAutomationsPlaceOf<Answer>(
  select: (standing: AutomationsStanding) => Answer,
): Answer {
  return useWindowPlaceOf((here) => select(standingAt(here)));
}

export interface AutomationsOpen {
  readonly onOpen: AutomationsRoute["onOpen"];
  readonly onPreload: (to: AutomationsPlace, workspace: string) => void;
  readonly standsAt: AutomationsRoute["standsAt"];
  readonly standingInNow: () => string | undefined;
}

export function useAutomationsOpen(): AutomationsOpen {
  const router = useRouter();
  const navigate = useNavigate();
  const exits = useRoutedExits();
  const placeNow = useWindowPlaceNow();
  const deleted = useRoutedMemory().deletedAutomations;

  const standsAt = (to: AutomationsPlace, workspace: string) =>
    router.buildLocation(navigationTo(to, workspace)).href === router.history.location.href;

  const onOpen = (to: AutomationsPlace, workspace: string, inPlace = false) => {
    const gone = to.kind === AUTOMATIONS_PAGE.LIST ? to.deleted : undefined;

    if (gone !== undefined) deleted.setState((held) => new Map(held).set(gone, true));
    const options = navigationTo(to, workspace);

    if (standsAt(to, workspace)) {
      exits.stay();

      return;
    }

    const replace = inPlace || (to.kind === AUTOMATIONS_PAGE.EDIT && to.created === true);
    void navigate({ ...options, replace });
  };

  const onPreload = (to: AutomationsPlace, workspace: string) => {
    void router.preloadRoute(navigationTo(to, workspace));
  };

  return {
    onOpen,
    onPreload,
    standsAt,
    standingInNow: () => standingAt(placeNow()).standingIn,
  };
}

function setupOf(standing: AutomationsStanding) {
  const { standingIn } = standing;

  return standing.place.kind === AUTOMATIONS_PAGE.EDIT && standingIn !== undefined
    ? ({
        to: "/$workspace/automation/$automationId",
        params: { workspace: standingIn, automationId: standing.place.automationId },
      } as const)
    : undefined;
}

export function useAutomationsRoute(input: { narrow: boolean }): AutomationsRoute {
  const router = useRouter();
  const navigate = useNavigate();
  const standing = useAutomationsPlace();
  const placeNow = useWindowPlaceNow();
  const { onOpen, standsAt } = useAutomationsOpen();
  const deleted = useRoutedMemory().deletedAutomations;
  const setup = setupOf(standing);

  const onRuns = (shown: boolean) => {
    const now = standingAt(placeNow());
    const setupNow = setupOf(now);

    if (setupNow === undefined || now.runs === shown) return;

    if (shown) {
      void navigate({
        to: "/$workspace/automation/$automationId/runs",
        params: setupNow.params,
        replace: !input.narrow,
      });
    } else void navigate({ ...setupNow, replace: true });
  };

  const onTurn = (workspace: string, pushes = false) => {
    const { standingIn } = standingAt(placeNow());

    if (standingIn === undefined || standingIn === workspace) return;
    const { pathname } = router.history.location;
    void navigate({ href: pathUnder(pathname, workspace), replace: !pushes });
  };

  return {
    ...standing,
    deletedNow: (automationId) => deleted.state.has(automationId),
    setupAddress:
      setup === undefined || !standing.runs ? undefined : router.buildLocation(setup).href,
    onOpen,
    standsAt,
    onRuns,
    onTurn,
  };
}
