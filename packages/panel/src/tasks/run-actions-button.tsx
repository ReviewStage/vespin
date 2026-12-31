import type { AgentSummary } from "@repo/features/agent-wire";
import {
  agentShellPlace,
  offersRunActions,
  primaryRunAction,
  RUN_ACTION_WORDS,
  type RunActionGroup,
  runActionGroups,
  runActionMenuLabel,
  runActionPressWords,
  runActionsBeside,
  sandboxStopped,
} from "@repo/features/run-actions-model";
import { FAILURE_SURFACE, failureAboutOf } from "@repo/features/shown-failure";
import {
  RUN_ACTION_PLACE,
  type RunAction,
  type RunActionPlace,
} from "@repo/features/workspace-sandbox-setup-wire";
import { ACT_KIND } from "@repo/host/acts";
import { HELD_STANDING, heldValue } from "@repo/host/held-read";
import { sandboxSetupQuery, useRead } from "@repo/host/react";
import { HOST_CAPABILITY } from "@repo/settings";
import { SETTINGS_VIEW } from "@repo/settings/settings-views";
import { APP_COMMAND } from "@repo/settings/shortcuts";
import { Badge, PlayIcon, SplitButton, useKeptShownWhile, useMenu } from "@repo/ui";
import { GLYPH } from "@repo/ui/icons";
import { type QueryClient, useQuery, useQueryClient } from "@tanstack/react-query";
import { useMemo, useState } from "react";
import { askAct, toastFailure } from "../act.js";
import { useAppCommand } from "../app-commands.js";
import {
  ActionMenu,
  type MenuAction,
  type MenuPage,
  type MenuSubmenu,
} from "../desktop/action-menu.js";
import type { ShownShell } from "../desktop/agent-actions.js";
import { repositoryListsQuery, useHeld } from "../live-reads.js";
import { useThisMac } from "../machine-name.js";
import { useOpenSettings } from "../open-settings.js";
import { QUERY_ROOT } from "../query-keys.js";
import {
  SHORTCUT_SUBJECT,
  type ShortcutSubject,
  shortcutSubject,
  useShortcutTarget,
} from "../shortcut-target.js";
import { useTaskListCollections, useTaskListRow } from "../task-list-collections.js";
import { selectCapability, useAppStateSlice } from "../use-app-state.js";
import { localRunsQuery, runActionGlyph, shellsQuery } from "./run-action-shells.js";
import type { HeldAction } from "./terminal-held.js";
import { TERMINAL_KIND } from "./terminal-session.js";

const WORDS = {
  ...RUN_ACTION_WORDS,
  EDIT: "Edit run actions…",
  DEFAULT: "Default",
  IN: (words: string, agent: string) => `${words} in ${agent}`,
  STARTING: "Starting",
} as const;

const RUN_KEYS = [APP_COMMAND.RUN_ACTION] as const;

const NO_GROUPS: readonly RunActionGroup[] = [];

function useRepositoryRunActions(agentId: string, reached: boolean, runsIn: RunActionPlace) {
  const place = useRunPlace(agentId);
  const own = place?.repository ?? null;

  const workspaceId =
    reached && place !== undefined && offersRunActions(place) ? place.workspaceId : undefined;

  const setup = heldValue(useRead(sandboxSetupQuery(workspaceId)));
  const lists = setup?.runActions;

  const named = useAppStateSlice(selectCapability(HOST_CAPABILITY.REPOSITORY_FOLDERS)) === true;

  const beside = (named || runsIn === RUN_ACTION_PLACE.CLOUD) && runActionsBeside(lists, own);

  const listing = useHeld(repositoryListsQuery(beside ? workspaceId : undefined));
  const listed = heldValue(listing)?.repositories;
  const connected = beside ? (listed ?? []).map((each) => each.fullName) : [];

  const listingSettled =
    !beside || listed !== undefined || listing.standing === HELD_STANDING.NEVER_FAILED;

  return {
    place,
    named,
    groups:
      workspaceId === undefined
        ? NO_GROUPS
        : runActionGroups({ lists, own, connected, place: runsIn }),
    read: setup !== undefined && listingSettled,
  };
}

function useRunPlace(agentId: string) {
  const listed = useTaskListRow(useTaskListCollections().agents, agentId);
  const workspaceId = listed?.workspaceId;
  const repository = listed?.repository ?? null;
  const kind = listed?.kind;

  return useMemo(
    () => (workspaceId === undefined ? undefined : { workspaceId, repository, kind }),
    [workspaceId, repository, kind],
  );
}

async function runAction(
  queries: QueryClient,
  agentId: string,
  action: HeldAction,
  stopped: boolean,
  onShowShell: ((terminal: ShownShell) => void) | undefined,
): Promise<void> {
  if (stopped) await askAct(ACT_KIND.TERMINAL_RESUME, { agentId }).catch(() => undefined);

  const answer = await askAct(ACT_KIND.AGENTS_RUN_ACTION, { agentId, actionId: action.id }).catch(
    (cause: unknown) => ({ cause }),
  );

  await queries.invalidateQueries({ queryKey: [QUERY_ROOT.AGENT_SHELLS, agentId] });

  if ("terminal" in answer) onShowShell?.({ ...answer.terminal, action: heldOf(action) });
  else {
    toastFailure({
      words: WORDS.NOT_RUN,
      surface: FAILURE_SURFACE.ACT,
      act: ACT_KIND.AGENTS_RUN_ACTION,
      cause: answer,
      about: failureAboutOf({ agentId }),
    });
  }
}

function heldOf(action: HeldAction): HeldAction {
  return { id: action.id, ...(action.icon !== undefined && { icon: action.icon }) };
}

async function runLocalAction(
  queries: QueryClient,
  agentId: string,
  group: Pick<RunActionGroup, "repository" | "own"> | undefined,
  action: RunAction,
  onShowShell: ((terminal: ShownShell) => void) | undefined,
): Promise<void> {
  const answer = await askAct(ACT_KIND.MAC_SHELL_RUN_ACTION, {
    agentId,
    actionId: action.id,
    ...(group !== undefined && { repository: group.repository, own: group.own }),
    title: action.label,
    command: action.command,
  }).catch((cause: unknown) => ({ cause }));

  await queries.invalidateQueries({ queryKey: [QUERY_ROOT.MAC_RUN_ACTIONS, agentId] });

  if ("terminal" in answer) {
    const { id, title } = answer.terminal;
    onShowShell?.({ id, title, action: heldOf(action), kind: TERMINAL_KIND.LOCAL });
  } else {
    toastFailure({
      words: WORDS.NOT_RUN,
      surface: FAILURE_SURFACE.ACT,
      act: ACT_KIND.MAC_SHELL_RUN_ACTION,
      cause: answer.cause,
      about: failureAboutOf({ agentId }),
    });
  }
}

async function stopLocalAction(
  queries: QueryClient,
  agentId: string,
  action: HeldAction,
): Promise<boolean> {
  const failure = await askAct(ACT_KIND.MAC_SHELL_STOP_ACTION, {
    agentId,
    actionId: action.id,
  }).then(
    () => undefined,
    (cause: unknown) => ({ cause }),
  );

  await queries.invalidateQueries({ queryKey: [QUERY_ROOT.MAC_RUN_ACTIONS, agentId] });

  if (failure === undefined) return true;
  toastFailure({
    words: WORDS.NOT_STOPPED,
    surface: FAILURE_SURFACE.ACT,
    act: ACT_KIND.MAC_SHELL_STOP_ACTION,
    cause: failure.cause,
    about: failureAboutOf({ agentId }),
  });

  return false;
}

async function stopAction(
  queries: QueryClient,
  agentId: string,
  action: HeldAction,
): Promise<boolean> {
  const answer = await askAct(ACT_KIND.AGENTS_RUN_ACTION_STOP, {
    agentId,
    actionId: action.id,
  }).catch((cause: unknown) => ({ cause }));

  if ("terminals" in answer) {
    queries.setQueryData([QUERY_ROOT.AGENT_SHELLS, agentId], answer);

    return true;
  }

  toastFailure({
    words: WORDS.NOT_STOPPED,
    surface: FAILURE_SURFACE.ACT,
    act: ACT_KIND.AGENTS_RUN_ACTION_STOP,
    cause: answer,
    about: failureAboutOf({ agentId }),
  });

  return false;
}

type UseRunActionPressResult = {
  readonly busy: boolean;
  readonly runnable: boolean;
  readonly run: (action: HeldAction) => void;
  readonly stop: (action: HeldAction) => void;
  readonly restart: (action: HeldAction) => void;
};

export function useRunActionPress(agentId: string, local: boolean): UseRunActionPressResult {
  const queries = useQueryClient();
  const [busy, setBusy] = useState(false);
  const { groups, read, named } = useRepositoryRunActions(agentId, local, RUN_ACTION_PLACE.LOCAL);

  const pressed = (press: Promise<void>) => {
    setBusy(true);
    void press.finally(() => setBusy(false));
  };

  const startOf = (held: HeldAction): (() => Promise<void>) | undefined => {
    if (!local) return () => runAction(queries, agentId, held, false, undefined);

    const group = groups.find((each) => each.actions.some((action) => action.id === held.id));
    const action = group?.actions.find((each) => each.id === held.id);

    if (action === undefined) {
      toastFailure({
        words: WORDS.NOT_RUN,
        surface: FAILURE_SURFACE.ACT,
        act: ACT_KIND.MAC_SHELL_RUN_ACTION,
        cause: undefined,
        about: failureAboutOf({ agentId }),
      });

      return undefined;
    }

    return () => runLocalAction(queries, agentId, named ? group : undefined, action, undefined);
  };

  const stopOf = (held: HeldAction): Promise<boolean> =>
    local ? stopLocalAction(queries, agentId, held) : stopAction(queries, agentId, held);

  return {
    busy,
    runnable: !local || read,
    run: (action) => {
      const start = startOf(action);

      if (start !== undefined) pressed(start());
    },
    stop: (action) => pressed(stopOf(action).then(() => undefined)),
    restart: (action) => {
      const start = startOf(action);

      if (start !== undefined) {
        pressed(stopOf(action).then((stopped) => (stopped ? start() : undefined)));
      }
    },
  };
}

interface OfferedAction {
  readonly action: RunAction;
  readonly runs: boolean;
  readonly onPress: () => void;
}

interface OfferedGroup {
  readonly label: string | undefined;
  readonly actions: readonly [OfferedAction, ...OfferedAction[]];
}

export interface RunOffer {
  readonly agentId: string;
  readonly groups: readonly [OfferedGroup, ...OfferedGroup[]];
  readonly primary: OfferedAction;
  readonly busy: boolean;
  readonly keyed: boolean;
  readonly subject: ShortcutSubject;
  readonly onEdit: () => void;
}

export function useRunActions(
  agent: Pick<AgentSummary, "id" | "machine" | "mac" | "interactiveUnavailable"> | undefined,
  shown: boolean,
  onShowShell: ((terminal: ShownShell) => void) | undefined,
): RunOffer | undefined {
  const queries = useQueryClient();
  const [busy, setBusy] = useState(false);
  const openSettings = useOpenSettings();
  const agentId = agent?.id ?? "";
  const runPlace = agent === undefined ? undefined : agentShellPlace(agent);
  const local = runPlace === RUN_ACTION_PLACE.LOCAL;

  const macShells = useAppStateSlice(selectCapability(HOST_CAPABILITY.LOCAL_TERMINALS)) === true;

  const thisMac = useThisMac()?.deviceId;

  const reached =
    runPlace !== undefined &&
    (!local || (macShells && thisMac !== undefined && agent?.mac?.deviceId === thisMac));

  const { place, named, groups } = useRepositoryRunActions(
    agentId,
    reached,
    local ? RUN_ACTION_PLACE.LOCAL : RUN_ACTION_PLACE.CLOUD,
  );

  const offered = groups.length > 0;
  const live = useKeptShownWhile(agent !== undefined) && shown;
  const shells = useQuery(shellsQuery(agentId, live, offered && !local)).data;
  const localRuns = useQuery(localRunsQuery(agentId, live, offered && local)).data;

  const desktop = useAppStateSlice(selectCapability(HOST_CAPABILITY.DESKTOP_APP)) === true;

  if (!offered || place === undefined) return undefined;
  const listed = shells !== undefined && "terminals" in shells ? shells : undefined;

  const running = new Set(
    [...(local ? (localRuns?.terminals ?? []) : (listed?.terminals ?? []))].flatMap((shell) =>
      shell.running && shell.runAction !== undefined ? [shell.runAction] : [],
    ),
  );

  const stopped = sandboxStopped(listed);

  const press = (group: RunActionGroup, action: RunAction, runs: boolean): Promise<void> => {
    if (local) {
      return runs
        ? stopLocalAction(queries, agentId, action).then(() => undefined)
        : runLocalAction(queries, agentId, named ? group : undefined, action, onShowShell);
    }

    return runs
      ? stopAction(queries, agentId, action).then(() => undefined)
      : runAction(queries, agentId, action, stopped, onShowShell);
  };

  const offer = (group: RunActionGroup, action: RunAction): OfferedAction => {
    const runs = running.has(action.id);

    const onPress = () => {
      setBusy(true);
      void press(group, action, runs).finally(() => setBusy(false));
    };

    return { action, runs, onPress };
  };

  const offerGroup = (group: RunActionGroup): OfferedGroup => {
    const [first, ...rest] = group.actions;

    return {
      label: group.label,
      actions: [offer(group, first), ...rest.map((action) => offer(group, action))],
    };
  };

  const [first, ...rest] = groups;

  if (first === undefined) return undefined;
  const lead = offerGroup(first);

  return {
    agentId,
    groups: [lead, ...rest.map(offerGroup)],
    primary: primaryRunAction(lead.actions),
    busy,
    keyed: desktop && live,
    subject: shortcutSubject(SHORTCUT_SUBJECT.AGENT, agentId),
    onEdit: () => openSettings({ page: SETTINGS_VIEW.ENVIRONMENT, workspaceId: place.workspaceId }),
  };
}

function actionLabel({ action, runs }: OfferedAction): string {
  return runActionMenuLabel(action, runs);
}

function actionGlyph({ action }: OfferedAction): React.JSX.Element {
  return runActionGlyph(action.icon);
}

function runItems(offer: RunOffer): MenuAction[][] {
  const itemOf = (offered: OfferedAction, section: string | undefined): MenuAction => {
    const item: MenuAction = {
      section,
      sectionMasked: true,
      key: offered.action.id,
      label: actionLabel(offered),
      detail: offered.action.command,
      busy: offered.runs ? WORDS.RUNNING : undefined,
      icon: actionGlyph(offered),
      tag: offered.action.isDefault === true ? <Badge>{WORDS.DEFAULT}</Badge> : undefined,
      tagWords: offered.action.isDefault === true ? WORDS.DEFAULT : undefined,
      replayMasked: true,
      onSelect: offered.onPress,
    };

    return offered === offer.primary
      ? { ...item, command: APP_COMMAND.RUN_ACTION, subject: offer.subject }
      : item;
  };

  return [
    ...offer.groups.map(({ label, actions }) => actions.map((each) => itemOf(each, label))),
    [{ label: WORDS.EDIT, icon: <GLYPH.SETTINGS />, onSelect: offer.onEdit }],
  ];
}

export type RunSubmenu = MenuSubmenu | MenuPage;

export function runSubmenu(offer: RunOffer | undefined): RunSubmenu | undefined {
  if (offer === undefined) return undefined;
  const face = { label: WORDS.SUBMENU, icon: <PlayIcon /> };
  const groups = runItems(offer);

  return offer.groups[0].label === undefined
    ? { ...face, items: groups.flat() }
    : { ...face, groups };
}

export interface RunPaletteRow {
  readonly id: string;
  readonly label: string;
  readonly detail: string;
  readonly icon: React.JSX.Element;
  readonly keyed: boolean;
  readonly onPress: () => void;
}

export function runPaletteRows(offer: RunOffer | undefined): readonly RunPaletteRow[] {
  if (offer === undefined) return [];

  return offer.groups.flatMap(({ label, actions }) =>
    actions.map((offered) => ({
      id: offered.action.id,
      label: runActionPressWords(offered.action, offered.runs),
      detail: [offered.action.command, label].filter((word) => word !== undefined).join(" · "),
      icon: actionGlyph(offered),
      keyed: offered === offer.primary && offer.keyed,
      onPress: offered.onPress,
    })),
  );
}

export function RunActionsButton({
  offer,
  agentName,
}: {
  offer: RunOffer;
  agentName: string;
}): React.JSX.Element {
  const menu = useMenu(true);
  const first = offer.primary;
  useShortcutTarget(offer.keyed ? offer.subject : undefined, RUN_KEYS);
  useAppCommand(APP_COMMAND.RUN_ACTION, offer.keyed && !offer.busy ? first.onPress : undefined);
  const said = runActionPressWords(first.action, first.runs);

  return (
    <>
      <SplitButton
        icon={actionGlyph(first)}
        label={WORDS.IN(said, agentName)}
        hintLabel={WORDS.IN(said, agentName)}
        busy={offer.busy}
        busyLabel={WORDS.STARTING}
        onClick={first.onPress}
        menu={{ label: WORDS.MENU, ...menu.trigger() }}
      >
        {actionLabel(first)}
      </SplitButton>
      {menu.drawn && (
        <ActionMenu
          label={WORDS.MENU}
          menu={menu.drawn}
          groups={runItems(offer)}
          onClose={menu.close}
        />
      )}
    </>
  );
}
