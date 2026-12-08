import { SHELLS_LOOK_EVERY_MS } from "@repo/features/run-actions-model";
import { knownTaskSectionIcon, type LooseTaskSectionIcon } from "@repo/features/task-section-wire";
import { ACT_KIND } from "@repo/host/acts";
import { PlayIcon, SPINNER_MEANS, SPINNER_SIZE, Spinner } from "@repo/ui";
import { STRIP_TAB_KIND } from "@repo/ui/tab-strip-model";
import { queryOptions, useQueries } from "@tanstack/react-query";
import { useCallback, useContext, useMemo } from "react";
import { askAct } from "../act.js";
import { sectionGlyph } from "../desktop/section-icon-picker.js";
import { QUERY_ROOT } from "../query-keys.js";
import { type HeldAction, useOwnedShells } from "./terminal-held.js";
import { TERMINAL_KIND, type TerminalKind } from "./terminal-session.js";
import { type ShellTab, TerminalsContext } from "./use-terminal-session.js";
import { useWindowAccount } from "./window-account.js";

export function shellsQuery(agentId: string, shown: boolean, enabled: boolean) {
  return queryOptions({
    queryKey: [QUERY_ROOT.AGENT_SHELLS, agentId],
    queryFn: () => askAct(ACT_KIND.TERMINAL_LIST, { agentId }),
    enabled,
    refetchInterval: shown ? SHELLS_LOOK_EVERY_MS : false,
    retry: false,
  });
}

export function localRunsQuery(agentId: string, shown: boolean, enabled: boolean) {
  return queryOptions({
    queryKey: [QUERY_ROOT.MAC_RUN_ACTIONS, agentId],
    queryFn: () => askAct(ACT_KIND.MAC_SHELL_ACTIONS, { agentId }),
    enabled,
    refetchInterval: shown ? SHELLS_LOOK_EVERY_MS : false,
    retry: false,
  });
}

export function runActionGlyph(icon: LooseTaskSectionIcon | undefined): React.JSX.Element {
  return (
    (icon === undefined ? undefined : sectionGlyph(knownTaskSectionIcon(icon))) ?? <PlayIcon />
  );
}

const RUNNING_WORDS = "Running";

export function runEndMark(run: RunTabLook | undefined): React.JSX.Element | undefined {
  if (run?.running !== true) return undefined;

  return (
    <Spinner
      label={RUNNING_WORDS}
      size={SPINNER_SIZE.SMALL}
      delay={false}
      means={SPINNER_MEANS.PROGRESS}
    />
  );
}

export interface RunTabLook {
  readonly action: HeldAction;
  readonly running: boolean | undefined;
}

function placeOf(tab: ShellTab): { readonly kind: TerminalKind; readonly agentId: string } {
  return tab.kind === STRIP_TAB_KIND.TERMINAL
    ? { kind: TERMINAL_KIND.CLOUD, agentId: tab.terminal }
    : { kind: TERMINAL_KIND.LOCAL, agentId: tab.local };
}

function runAgentsOf(
  tabs: readonly ShellTab[],
  kind: TerminalKind,
  showsAction: (tab: ShellTab) => boolean,
): string[] {
  return [
    ...new Set(
      tabs.flatMap((tab) => {
        const place = placeOf(tab);

        return place.kind === kind && showsAction(tab) ? [place.agentId] : [];
      }),
    ),
  ];
}

export function useRunTabLooks(
  tabs: readonly ShellTab[],
  shown: boolean,
): (tab: ShellTab | undefined) => RunTabLook | undefined {
  const { held } = useContext(TerminalsContext);
  const owned = useOwnedShells(held, useWindowAccount());

  const heldOf = useCallback(
    (tab: ShellTab) => {
      const { kind, agentId } = placeOf(tab);

      return owned[kind][agentId]?.find((each) => each.shell === tab.shell);
    },
    [owned],
  );

  const cloudIds = useMemo(
    () => runAgentsOf(tabs, TERMINAL_KIND.CLOUD, (tab) => heldOf(tab)?.action !== undefined),
    [tabs, heldOf],
  );

  const localIds = useMemo(
    () => runAgentsOf(tabs, TERMINAL_KIND.LOCAL, (tab) => heldOf(tab)?.action !== undefined),
    [tabs, heldOf],
  );

  const cloudLists = useQueries({
    queries: cloudIds.map((agentId) => shellsQuery(agentId, shown, true)),
  });

  const localLists = useQueries({
    queries: localIds.map((agentId) => localRunsQuery(agentId, shown, true)),
  });

  return useCallback(
    (tab) => {
      const entry = tab === undefined ? undefined : heldOf(tab);

      if (tab === undefined || entry?.action === undefined) return undefined;
      const { kind, agentId } = placeOf(tab);

      const listed =
        kind === TERMINAL_KIND.CLOUD
          ? cloudLists[cloudIds.indexOf(agentId)]?.data
          : localLists[localIds.indexOf(agentId)]?.data;

      const shells = listed !== undefined && "terminals" in listed ? listed.terminals : [];
      const shell = shells.find((each) => each.id === entry.terminal);

      return {
        action: entry.action,
        running: shell?.running,
      };
    },
    [heldOf, cloudLists, cloudIds, localLists, localIds],
  );
}
