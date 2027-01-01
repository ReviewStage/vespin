import { focusManager, type QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { createContext, type ReactNode, useContext, useEffect, useMemo } from "react";
import type { AppStateStore } from "../app-state-slices.js";
import type { ActPortClient } from "../contract/index.js";
import type { KeptNowRead } from "../kept-now.js";
import { type HoldFollow, type HostFollow, sharedFollows } from "../shared-follows.js";
import type { TaskListCollections } from "../task-list-following.js";

export type AppStateReads = Omit<AppStateStore, "write">;

export type UseHiddenHold = <Subject>(
  subject: Subject | undefined,
  hold: (subject: Subject) => () => void,
) => void;

export type ListenToFocus = (listener: (focused: boolean) => void) => () => void;

interface HostData {
  readonly acts: ActPortClient;
  readonly holdFollow: HoldFollow;
  readonly appState: AppStateReads;
  readonly taskList: TaskListCollections;
  readonly keptNow: KeptNowRead | undefined;
  readonly useHiddenHold: UseHiddenHold;
}

export interface HostDataProviderProps {
  readonly client: QueryClient;
  readonly acts: ActPortClient;
  readonly follows: HostFollow;
  readonly appState: AppStateReads;
  readonly taskList: TaskListCollections;
  readonly keptNow?: KeptNowRead | undefined;
  readonly useHiddenHold?: UseHiddenHold | undefined;
  readonly onFocusChanged?: ListenToFocus | undefined;
  readonly children?: ReactNode;
}

const HostDataContext = createContext<HostData | undefined>(undefined);

const useNoHiddenHold: UseHiddenHold = () => undefined;

export function HostDataProvider({
  client,
  acts,
  follows,
  appState,
  taskList,
  keptNow,
  useHiddenHold = useNoHiddenHold,
  onFocusChanged,
  children,
}: HostDataProviderProps) {
  const holdFollow = useMemo(() => sharedFollows(follows), [follows]);

  const data = useMemo(
    () => ({ acts, holdFollow, appState, taskList, keptNow, useHiddenHold }),
    [acts, holdFollow, appState, taskList, keptNow, useHiddenHold],
  );

  useEffect(() => {
    if (onFocusChanged === undefined) return undefined;
    const stop = onFocusChanged((focused) => focusManager.setFocused(focused));

    return () => {
      stop();
      focusManager.setFocused(undefined);
    };
  }, [onFocusChanged]);

  return (
    <QueryClientProvider client={client}>
      <HostDataContext value={data}>{children}</HostDataContext>
    </QueryClientProvider>
  );
}

export function useHostData(): HostData {
  const data = useContext(HostDataContext);

  if (data === undefined) throw new Error("The host's data is read outside `HostDataProvider`.");

  return data;
}

export function useHostActs(): ActPortClient {
  return useHostData().acts;
}
