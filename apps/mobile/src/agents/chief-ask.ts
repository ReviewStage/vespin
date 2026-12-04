import type { ListedAgent } from "@repo/features/agent-wire";
import { iosAgentRoute, iosRouteAgent } from "@repo/features/ios-app-links";
import { IOS_CHIEF_ASK } from "@repo/features/ios-chief-ask-link";
import { suggestedWords } from "@repo/features/suggestion-model";
import type { Action } from "expo-quick-actions";
import { useIsFocused, usePathname, useRouter } from "expo-router";
import { useEffect, useEffectEvent, useSyncExternalStore } from "react";
import { SPLIT_TAB } from "../split-route.js";
import { useOnTab } from "../tab-route.js";
import { useTasksWorkspace } from "../tasks/use-tasks.js";
import { useChiefOfStaff } from "./use-managers.js";

export interface ChiefAsk {
  readonly words?: string | undefined;
  readonly pictures?: readonly string[] | undefined;
}

interface OwedAsk {
  readonly ask: ChiefAsk;
  readonly until: number;
}

const ASK_WAITS_MS = 30_000;

let owed: OwedAsk | undefined;

const laid = new Map<string, ChiefAsk>();

const hearers = new Set<() => void>();

let told = 0;

function tell(): void {
  told += 1;

  for (const hear of hearers) hear();
}

function hearAsks(hear: () => void): () => void {
  hearers.add(hear);

  return () => hearers.delete(hear);
}

function toldNow(): number {
  return told;
}

export function askChief(ask: ChiefAsk = {}): void {
  owed = { ask, until: Date.now() + ASK_WAITS_MS };
  tell();
}

export function forgetChiefAsk(): void {
  owed = undefined;
  tell();
}

export function hearChiefQuickAction(action: Action): boolean {
  if (action.id !== IOS_CHIEF_ASK.QUICK_ACTION) return false;
  askChief();

  return true;
}

export function chiefWordsLaid(typed: string, asked: string): string {
  if (asked.trim() === "") return typed;

  return typed.trimEnd().endsWith(asked.trimEnd()) ? typed : suggestedWords(typed, asked);
}

export interface WorkspaceChief {
  readonly chief: ListedAgent | undefined;
  readonly none: boolean;
}

export function useWorkspaceChief(): WorkspaceChief {
  const workspaceId = useTasksWorkspace()?.id;
  const { agent, read } = useChiefOfStaff(workspaceId);

  return { chief: agent, none: workspaceId !== undefined && read && agent === undefined };
}

export function useChiefAsks(): void {
  useSyncExternalStore(hearAsks, toldNow, toldNow);
  const router = useRouter();
  const onTab = useOnTab();
  const pathname = usePathname();
  const { chief, none } = useWorkspaceChief();
  const asked = owed;

  const open = useEffectEvent((chiefId: string, ask: ChiefAsk) => {
    laid.set(chiefId, ask);
    tell();

    if (iosRouteAgent(pathname) !== chiefId) router.push(onTab(iosAgentRoute(chiefId)));
  });

  const goHome = useEffectEvent(() => router.navigate(SPLIT_TAB.TASKS));

  useEffect(() => {
    if (asked === undefined) return;

    if (Date.now() > asked.until) {
      owed = undefined;

      return;
    }

    if (none) {
      owed = undefined;
      goHome();

      return;
    }

    if (chief === undefined) return;
    owed = undefined;
    open(chief.id, asked.ask);
  }, [asked, chief, none]);
}

export function useChiefAskLaid(
  agentId: string,
  hears: boolean,
  lay: (ask: ChiefAsk) => void,
): void {
  useSyncExternalStore(hearAsks, toldNow, toldNow);
  const focused = useIsFocused();
  const ask = laid.get(agentId);
  const lays = useEffectEvent(lay);

  useEffect(() => {
    if (!hears || !focused || ask === undefined) return;
    laid.delete(agentId);
    lays(ask);
  }, [agentId, ask, focused, hears]);
}
