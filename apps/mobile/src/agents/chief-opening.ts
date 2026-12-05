import { PRODUCT_LANDING } from "@repo/features/analytics";
import {
  IOS_AGENTS_ROUTE,
  IOS_TAB,
  iosAgentRoute,
  iosRouteOnTab,
  iosTabOfGroup,
} from "@repo/features/ios-app-links";
import { useRouter } from "expo-router";
import { useEffect, useState } from "react";
import { noteLanding } from "../app-ready.js";
import { APP_SIDEBAR } from "../sidebar-shown.js";
import { SPLIT_TAB, usePickInPlace } from "../split-route.js";
import { tabSegmentsOf } from "../tab-route.js";
import { useTasksWorkspace } from "../tasks/use-tasks.js";
import { useChiefOfStaff } from "./use-managers.js";

const AGENTS_LIST = iosRouteOnTab(IOS_AGENTS_ROUTE, IOS_TAB.AGENTS);

let owed = false;

function chiefRoute(chiefId: string): string {
  if (APP_SIDEBAR)
    return iosRouteOnTab(
      `${IOS_AGENTS_ROUTE}?selected=${encodeURIComponent(chiefId)}`,
      IOS_TAB.AGENTS,
    );

  return iosRouteOnTab(iosAgentRoute(chiefId), IOS_TAB.AGENTS);
}

function useChiefId(): string | undefined {
  return useChiefOfStaff(useTasksWorkspace()?.id).agent?.id;
}

function onAgentsList(segments: readonly string[]): boolean | undefined {
  const [group, first, ...rest] = tabSegmentsOf(segments);
  const tab = iosTabOfGroup(group);

  if (tab === undefined) return undefined;

  return tab === IOS_TAB.AGENTS && first === IOS_TAB.AGENTS && rest.length === 0;
}

export function useChiefOpening(): string {
  const chiefId = useChiefId();

  const [opening] = useState(() => (chiefId === undefined ? AGENTS_LIST : chiefRoute(chiefId)));

  useEffect(() => {
    owed = opening === AGENTS_LIST;

    if (!owed) noteLanding(PRODUCT_LANDING.CHIEF);
  }, [opening]);

  return opening;
}

export function useOwedChiefOpening(segments: readonly string[]): void {
  const chiefId = useChiefId();
  const router = useRouter();
  const pickAgent = usePickInPlace(SPLIT_TAB.AGENTS);
  const listed = onAgentsList(segments);

  useEffect(() => {
    if (!owed || listed === undefined) return;

    if (!listed) {
      owed = false;

      return;
    }

    if (chiefId === undefined) return;
    owed = false;
    noteLanding(PRODUCT_LANDING.CHIEF);

    if (APP_SIDEBAR) pickAgent(chiefId);
    else router.push(chiefRoute(chiefId));
  }, [listed, chiefId, router, pickAgent]);
}

export function useChiefOpeningOwed(segments: readonly string[]): boolean {
  const { agent, listed } = useChiefOfStaff(useTasksWorkspace()?.id);

  return owed && onAgentsList(segments) === true && !(listed && agent === undefined);
}
