import type { ListedAgent } from "@repo/features/agent-wire";
import { iosAgentRoute, iosRouteAgent } from "@repo/features/ios-app-links";
import { IOS_CHIEF_ASK } from "@repo/features/ios-chief-ask-link";
import type { Action } from "expo-quick-actions";
import {
  type NativeStackNavigationProp,
  useFocusEffect,
  useNavigation,
  usePathname,
  useRouter,
} from "expo-router";
import { useCallback, useEffect, useEffectEvent, useState, useSyncExternalStore } from "react";
import type { PickedNativeFile } from "../native-interactions-module.js";
import { APP_SIDEBAR } from "../sidebar-shown.js";
import { showPickedPage } from "../split-columns.js";
import { SPLIT_TAB, usePickInPlace, useShownAgent } from "../split-route.js";
import { useOnTab } from "../tab-route.js";
import { useTasksWorkspace } from "../tasks/use-tasks.js";
import { useChiefOfStaff } from "./use-managers.js";

export interface ChiefAsk {
  readonly words?: string | undefined;
  readonly pictures?: readonly string[] | undefined;
  readonly files?: readonly PickedNativeFile[] | undefined;
  readonly pasted?: readonly string[] | undefined;
  readonly unreadable?: number | undefined;
}

interface OwedAsk {
  readonly ask: ChiefAsk;
  readonly until: number | undefined;
}

const ASK_WAITS_MS = 30_000;

const SHARE_ROUTE = "/share";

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

function carries(ask: ChiefAsk): boolean {
  return (
    (ask.words?.trim() ?? "") !== "" ||
    (ask.pictures?.length ?? 0) > 0 ||
    (ask.files?.length ?? 0) > 0 ||
    (ask.pasted?.length ?? 0) > 0 ||
    (ask.unreadable ?? 0) > 0
  );
}

function joined(was: ChiefAsk | undefined, ask: ChiefAsk): ChiefAsk {
  if (was === undefined || !carries(was)) return ask;

  if (!carries(ask)) return was;

  const words = [was.words, ask.words].filter((each) => (each?.trim() ?? "") !== "").join("\n\n");
  const pictures = [...new Set([...(was.pictures ?? []), ...(ask.pictures ?? [])])];
  const files = [...(was.files ?? []), ...(ask.files ?? [])];
  const pasted = [...(was.pasted ?? []), ...(ask.pasted ?? [])];
  const unreadable = (was.unreadable ?? 0) + (ask.unreadable ?? 0);

  return { words, pictures, files, pasted, unreadable };
}

export function layOnAgent(agentId: string, ask: ChiefAsk): void {
  laid.set(agentId, joined(laid.get(agentId), ask));
  tell();
}

export function askChief(ask: ChiefAsk = {}): void {
  const next = joined(owed?.ask, ask);
  owed = { ask: next, until: carries(next) ? undefined : Date.now() + ASK_WAITS_MS };
  tell();
}

export function forgetChiefAsk(): void {
  owed = undefined;
  tell();
}

let wasSignedIn = false;

export function useChiefAsksSignOut(signedIn: boolean): void {
  useEffect(() => {
    if (wasSignedIn && !signedIn) {
      owed = undefined;
      laid.clear();
      tell();
    }

    wasSignedIn = signedIn;
  }, [signedIn]);
}

export function hearChiefQuickAction(action: Action): boolean {
  if (action.id !== IOS_CHIEF_ASK.QUICK_ACTION) return false;
  askChief();

  return true;
}

export interface WorkspaceChief {
  readonly chief: ListedAgent | undefined;
  readonly none: boolean;
}

export function useWorkspaceChief(): WorkspaceChief {
  const workspaceId = useTasksWorkspace()?.id;
  const { agent, listed } = useChiefOfStaff(workspaceId);

  return { chief: agent, none: workspaceId !== undefined && listed && agent === undefined };
}

export function useChiefAsks(): void {
  useSyncExternalStore(hearAsks, toldNow, toldNow);
  const router = useRouter();
  const onTab = useOnTab();
  const pathname = usePathname();
  const shownAgent = useShownAgent();
  const pickAgent = usePickInPlace(SPLIT_TAB.AGENTS);
  const { chief, none } = useWorkspaceChief();
  const asked = owed;

  const open = useEffectEvent((chiefId: string, ask: ChiefAsk) => {
    layOnAgent(chiefId, ask);

    if (APP_SIDEBAR) {
      if (shownAgent !== chiefId) pickAgent(chiefId);

      return showPickedPage();
    }

    if (iosRouteAgent(pathname) !== chiefId) router.push(onTab(iosAgentRoute(chiefId)));
    showPickedPage();
  });

  const goHome = useEffectEvent(() => router.navigate(SPLIT_TAB.TASKS));

  const pickPlace = useEffectEvent((ask: ChiefAsk) =>
    router.push({
      pathname: SHARE_ROUTE,
      params: {
        prompt: ask.words ?? "",
        ...(ask.pictures === undefined ? undefined : { uris: JSON.stringify(ask.pictures) }),
      },
    }),
  );

  useEffect(() => {
    if (asked === undefined) return;

    if (asked.until !== undefined && Date.now() > asked.until) {
      owed = undefined;

      return;
    }

    if (none) {
      owed = undefined;

      if (carries(asked.ask)) pickPlace(asked.ask);
      else goHome();

      return;
    }

    if (chief === undefined) return;
    owed = undefined;
    open(chief.id, asked.ask);
  }, [asked, chief, none]);
}

const SETTLE_WAITS_MS = 700;

type StackNavigation = NativeStackNavigationProp<Record<string, undefined>>;

export function useChiefAskLaid(
  agentId: string,
  hears: boolean,
  lay: (ask: ChiefAsk) => void,
  focus: () => void,
): void {
  useSyncExternalStore(hearAsks, toldNow, toldNow);
  const navigation = useNavigation<StackNavigation>();
  const ask = laid.get(agentId);
  const lays = useEffectEvent(lay);
  const focuses = useEffectEvent(focus);
  const [owedFocus, setOwedFocus] = useState(0);

  useFocusEffect(
    useCallback(() => {
      if (!hears || ask === undefined) return;
      laid.delete(agentId);
      lays(ask);
      focuses();
      setOwedFocus((count) => count + 1);
    }, [agentId, ask, hears]),
  );

  useFocusEffect(
    useCallback(() => {
      if (owedFocus === 0 || !hears) return undefined;
      let done = false;

      const settle = () => {
        if (done) return;
        done = true;
        focuses();
      };

      const stop = navigation.addListener("transitionEnd", (event) => {
        if (!event.data.closing) settle();
      });

      const waited = setTimeout(settle, SETTLE_WAITS_MS);

      return () => {
        stop();
        clearTimeout(waited);
      };
    }, [owedFocus, hears, navigation]),
  );
}
