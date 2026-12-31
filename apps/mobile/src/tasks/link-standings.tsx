import { ENTITY_KIND } from "@repo/features/entity-kind";
import {
  githubPageAsked,
  linkStandingOf,
  standingsWorkspaceId,
} from "@repo/features/link-standing-model";
import type { Workspace } from "@repo/features/workspace-wire";
import { selectWorkspaces } from "@repo/host/app-state-reads";
import { heldValue } from "@repo/host/held-read";
import { linkStandingQuery, useHeldList } from "@repo/host/react";
import {
  type ChipMarkOf,
  ChipMarkProvider,
  type LinkStandingOf,
  machineChipMark,
  useChipMarkOf,
} from "@repo/ui-native";

import { type ReactNode, useCallback, useContext, useMemo } from "react";
import { useChosenWorkspace } from "../chosen-workspace.js";
import { useAppState } from "../host/use-app-state.js";
import { useHeldMachineStandings } from "../member-machines.js";
import { LinkWorkspaceContext } from "./link-workspace.js";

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

  const workspaces = useAppState(asks ? selectWorkspaces : selectNoWorkspaces) ?? NO_WORKSPACES;

  const { chosen } = useChosenWorkspace(workspaces);

  return standingsWorkspaceId(workspaces, around, chosen);
}

export function useAppLinkStandings(pages: readonly string[]): LinkStandingOf {
  const workspaceId = useConnectedWorkspaceId(pages.length > 0);
  const helds = useHeldList(pages.map((page) => linkStandingQuery(workspaceId, page)));

  return useCallback(
    (page: string) => {
      const asked = githubPageAsked(page);
      const held = helds[pages.indexOf(page)];
      const rows = held === undefined ? undefined : heldValue(held);

      return asked === undefined || rows === undefined ? undefined : linkStandingOf(asked, rows);
    },
    [helds, pages],
  );
}
