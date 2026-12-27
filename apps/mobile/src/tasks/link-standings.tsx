import { ENTITY_KIND } from "@repo/features/entity-kind";
import {
  githubPageAsked,
  linkStandingOf,
  standingsWorkspaceId,
} from "@repo/features/link-standing-model";
import { LIVE_READ } from "@repo/features/live-wire";
import type { Workspace } from "@repo/features/workspace-wire";
import { ACT_KIND } from "@repo/host/acts";
import type { AppStateSnapshot } from "@repo/host/app-state";
import { selectWorkspaces } from "@repo/host/app-state-reads";
import {
  type ChipMarkOf,
  ChipMarkProvider,
  type LinkStandingOf,
  machineChipMark,
  useChipMarkOf,
} from "@repo/ui-native";
import { useQuery } from "@tanstack/react-query";
import { type ReactNode, useCallback, useContext, useMemo } from "react";
import { useChosenWorkspace } from "../chosen-workspace.js";
import { appStateQuery } from "../host/app-state-query.js";
import { useHostActs } from "../host/host-provider.js";
import { useLiveFollows } from "../host/live-follow.js";
import { useHeldMachineStandings } from "../member-machines.js";
import { LinkWorkspaceContext } from "./link-workspace.js";

const NO_PAGES: readonly string[] = [];

const NO_WORKSPACES: readonly Workspace[] = [];

function WorkspaceMachineMarks({
  id,
  children,
}: {
  readonly id: string | undefined;
  readonly children: ReactNode;
}) {
  const markOf = useChipMarkOf();
  const machines = useHeldMachineStandings(id);

  const markHere = useCallback<ChipMarkOf>(
    (entity) => {
      if (entity.kind !== ENTITY_KIND.MACHINE) return markOf(entity);
      const machine = machines?.find((each) => each.id === entity.machineId);

      return machine === undefined ? undefined : machineChipMark(machine);
    },
    [markOf, machines],
  );

  return <ChipMarkProvider markOf={markHere}>{children}</ChipMarkProvider>;
}

export function LinkWorkspace({
  id,
  children,
}: {
  readonly id: string | undefined;
  readonly children: ReactNode;
}) {
  const around = useMemo(() => ({ id }), [id]);

  return (
    <LinkWorkspaceContext value={around}>
      <WorkspaceMachineMarks id={id}>{children}</WorkspaceMachineMarks>
    </LinkWorkspaceContext>
  );
}

function selectNoWorkspaces(): readonly Workspace[] {
  return NO_WORKSPACES;
}

function useConnectedWorkspaceId(asks: boolean): string | undefined {
  const around = useContext(LinkWorkspaceContext);

  const { data: workspaces = NO_WORKSPACES } = useQuery({
    ...appStateQuery,
    select: asks ? selectWorkspaces : selectNoWorkspaces,
  });

  const { chosen } = useChosenWorkspace(workspaces);

  return standingsWorkspaceId(workspaces, around, chosen);
}

export function useAppLinkStandings(pages: readonly string[]): LinkStandingOf {
  const acts = useHostActs();
  const workspaceId = useConnectedWorkspaceId(pages.length > 0);

  useLiveFollows(
    workspaceId === undefined ? NO_PAGES : pages,
    (address) =>
      acts[ACT_KIND.TASKS_LINK_STANDING_FOLLOW]({ workspaceId: workspaceId ?? "", address }),
    workspaceId,
  );

  const { data: held } = useQuery({
    ...appStateQuery,
    select: useCallback(
      (state: AppStateSnapshot) => {
        const rows =
          workspaceId === undefined ? undefined : state[LIVE_READ.LINK_STANDINGS][workspaceId];

        return Object.fromEntries(pages.map((page) => [page, rows?.[page]?.rows]));
      },
      [workspaceId, pages],
    ),
  });

  return useCallback(
    (page: string) => {
      const asked = githubPageAsked(page);
      const rows = held?.[page];

      return asked === undefined || rows === undefined ? undefined : linkStandingOf(asked, rows);
    },
    [held],
  );
}
