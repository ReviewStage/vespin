import type { AppStateSnapshot } from "@repo/host/app-state";
import { useQuery } from "@tanstack/react-query";
import { createContext, useContext, useEffect, useState } from "react";
import type { PlaceLeave } from "../places/place-leave.js";
import { useSteadyDoor } from "../steady-door.js";
import { appStateQuery, selectFixtureStaged, selectSignedIn } from "../use-app-state.js";

interface FoundingAccount {
  readonly signedIn: boolean;
  readonly accountId: string | undefined;
}

const NOTHING = () => undefined;

const selectFoundingAccount = (state: AppStateSnapshot): FoundingAccount => {
  const account = selectSignedIn(state);

  return {
    signedIn: selectFixtureStaged(state) || account !== undefined,
    accountId: account?.id,
  };
};

const NewWorkspaceContext = createContext<() => void>(NOTHING);

export const NewWorkspaceOpener = NewWorkspaceContext.Provider;

export function useOpenNewWorkspace(): () => void {
  return useContext(NewWorkspaceContext);
}

export interface NewWorkspace {
  readonly open: boolean;
  readonly onOpen: () => void;
  readonly onClose: () => void;
}

export function useNewWorkspace(placeLeave: PlaceLeave): NewWorkspace {
  const { signedIn, accountId } = useQuery({
    ...appStateQuery,
    select: selectFoundingAccount,
  }).data ?? { signedIn: false, accountId: undefined };

  const [founding, setFounding] = useState<{ accountId: string | undefined } | undefined>(
    undefined,
  );

  if (founding !== undefined && (!signedIn || founding.accountId !== accountId)) {
    setFounding(undefined);
  }

  const onOpen = useSteadyDoor(() => placeLeave.arrive(NOTHING, () => setFounding({ accountId })));
  // Throwaway: the changelog picture of Connect GitHub opens New workspace at launch.
  useEffect(() => {
    if ((globalThis as { shotProfile?: string }).shotProfile !== "tasks" || !signedIn) return;
    const timer = setTimeout(() => setFounding({ accountId }), 1500);

    return () => clearTimeout(timer);
  }, [signedIn, accountId]);

  return {
    open: signedIn && founding !== undefined && founding.accountId === accountId,
    onOpen,
    onClose: () => setFounding(undefined),
  };
}
