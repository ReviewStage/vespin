import type { UsageManager } from "@repo/settings/settings-views";
import { Store, useSelector } from "@tanstack/react-store";
import { createContext, createElement, type ReactNode, useContext, useState } from "react";
import { type MessageSearchKept, NO_MESSAGE_SEARCH_KEPT } from "../tasks/message-search-kept.js";
import type { InboxChoice } from "../tasks/use-tasks-tab.js";
import type { StepsBehind } from "./narrow-backs.js";

export interface RoutedExits {
  leave: () => void;
  stay: () => void;
  behind: StepsBehind;
}

export interface RoutedMemory {
  readonly inboxChoices: Store<ReadonlyMap<string, InboxChoice>>;
  readonly deletedAutomations: Store<ReadonlyMap<string, true>>;
  readonly personNames: Store<ReadonlyMap<string, string>>;
  readonly personLanding: Store<PersonLandings>;
  readonly settingsMachine: Store<MachineLandings>;
  readonly settingsUsage: Store<UsageLandings>;
  readonly messageSearch: Store<MessageSearchKept>;
}

interface PersonLandings {
  readonly asks: number;
  readonly at: PersonLanding | undefined;
}

export interface PersonLanding {
  readonly userId: string;
  readonly machineId: string;
  readonly ask: number;
}

export interface MachineLandings {
  readonly asks: number;
  readonly at: MachineLanding | undefined;
}

export interface MachineLanding {
  readonly machineId: string;
  readonly ask: number;
}

export interface UsageLandings {
  readonly asks: number;
  readonly at: UsageLanding | undefined;
}

export interface UsageLanding {
  readonly workspaceId: string;
  readonly manager: UsageManager;
  readonly ask: number;
}

const NO_STEPS_BEHIND: StepsBehind = {
  backTo: () => false,
  upTo: (_to, stand) => stand(),
  stepBack: () => false,
};

const RoutedExitsContext = createContext<
  { readonly exits: RoutedExits; readonly memory: RoutedMemory } | undefined
>(undefined);

function useRouted(): { readonly exits: RoutedExits; readonly memory: RoutedMemory } {
  const routed = useContext(RoutedExitsContext);

  if (routed === undefined) throw new Error("A route hook is called outside RoutedExitsProvider.");

  return routed;
}

export function useRoutedExits(): RoutedExits {
  return useRouted().exits;
}

export function useRoutedMemory(): RoutedMemory {
  return useRouted().memory;
}

export function useSettingsMachineStore(): Store<MachineLandings> {
  const [own] = useState(() => new Store<MachineLandings>({ asks: 0, at: undefined }));

  return useContext(RoutedExitsContext)?.memory.settingsMachine ?? own;
}

export function useSettingsMachineLanding(): MachineLanding | undefined {
  return useSelector(useSettingsMachineStore(), (held) => held.at);
}

export function useSettingsUsageStore(): Store<UsageLandings> {
  const [own] = useState(() => new Store<UsageLandings>({ asks: 0, at: undefined }));

  return useContext(RoutedExitsContext)?.memory.settingsUsage ?? own;
}

export function useSettingsUsageLanding(workspaceId: string): UsageLanding | undefined {
  const landing = useSelector(useSettingsUsageStore(), (held) => held.at);

  return landing?.workspaceId === workspaceId ? landing : undefined;
}

export function RoutedExitsProvider({ children }: { readonly children?: ReactNode }): ReactNode {
  const [routed] = useState(() => ({
    exits: {
      leave: () => undefined,
      stay: () => undefined,
      behind: NO_STEPS_BEHIND,
    },
    memory: {
      inboxChoices: new Store<ReadonlyMap<string, InboxChoice>>(new Map()),
      deletedAutomations: new Store<ReadonlyMap<string, true>>(new Map()),
      personNames: new Store<ReadonlyMap<string, string>>(new Map()),
      personLanding: new Store<PersonLandings>({ asks: 0, at: undefined }),
      settingsMachine: new Store<MachineLandings>({ asks: 0, at: undefined }),
      settingsUsage: new Store<UsageLandings>({ asks: 0, at: undefined }),
      messageSearch: new Store<MessageSearchKept>(NO_MESSAGE_SEARCH_KEPT),
    },
  }));

  return createElement(RoutedExitsContext.Provider, { value: routed }, children);
}
