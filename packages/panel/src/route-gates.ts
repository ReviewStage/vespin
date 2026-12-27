import { type Workspace, workspaceOfSlug } from "@repo/features/workspace-wire";
import type { AppStateSnapshot } from "@repo/host/app-state";
import { settingsSubNamed, settingsViewNamed } from "@repo/settings/settings-views";
import type { QueryClient } from "@tanstack/react-query";
import { useMemo } from "react";
import { keptChoiceNow, useKeptChoice } from "./desktop/chosen-workspace.js";
import { appStateIn, selectListedTasks, useAppStateSlice } from "./use-app-state.js";

type GateWorkspace = Pick<Workspace, "id" | "slug" | "formerSlugs">;

const NO_WORKSPACES: readonly GateWorkspace[] = [];

export interface RouteAccess {
  readonly admin: boolean;
  readonly workspaces: readonly GateWorkspace[];
  readonly listed: string | undefined;
}

export const UNREAD_ROUTE_ACCESS: RouteAccess = {
  admin: true,
  workspaces: NO_WORKSPACES,
  listed: undefined,
};

function stepOf(workspace: GateWorkspace | undefined): string | undefined {
  return workspace === undefined ? undefined : (workspace.slug ?? workspace.id);
}

function selectAdminStands(state: AppStateSnapshot): boolean {
  return state.access.pending === true || state.access.admin === true;
}

function selectWorkspaces(state: AppStateSnapshot): readonly GateWorkspace[] {
  return selectListedTasks(state).workspaces;
}

function selectRouteAccess(state: AppStateSnapshot): Omit<RouteAccess, "listed"> {
  return {
    admin: selectAdminStands(state),
    workspaces: selectWorkspaces(state),
  };
}

export function useRouteAccess(): RouteAccess {
  const read = useAppStateSlice(selectRouteAccess) ?? UNREAD_ROUTE_ACCESS;

  const listed = stepOf(useKeptChoice(read.workspaces));

  return useMemo((): RouteAccess => ({ ...read, listed }), [read, listed]);
}

export function routeAccessIn(client: QueryClient): RouteAccess {
  const state = appStateIn(client);

  if (state === undefined) return UNREAD_ROUTE_ACCESS;
  const read = selectRouteAccess(state);

  return { ...read, listed: stepOf(keptChoiceNow(read.workspaces)) };
}

export function sameRouteAccess(left: RouteAccess, right: RouteAccess): boolean {
  return (
    left.admin === right.admin &&
    left.workspaces === right.workspaces &&
    left.listed === right.listed
  );
}

export function workspaceRouteStands(workspace: string, access: RouteAccess): boolean {
  return (
    access.workspaces.length === 0 || workspaceOfSlug(access.workspaces, workspace) !== undefined
  );
}

export function adminRouteStands(access: RouteAccess): boolean {
  return access.admin;
}

export function settingsSubRouteStands(page: string, sub: string): boolean {
  const view = settingsViewNamed(page);

  return view !== undefined && settingsSubNamed(view, sub) !== undefined;
}

export function pathUnder(pathname: string, workspace: string): string {
  const [, , ...rest] = pathname.split("/");

  return ["", encodeURIComponent(workspace), ...rest].join("/");
}
