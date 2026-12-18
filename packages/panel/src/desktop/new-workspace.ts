import type { AppStateSnapshot } from "@repo/host/app-state";

import { createContext, useContext, useState } from "react";
import { inviteFromDemo, useInDemo } from "../demo-invite.js";
import type { PlaceLeave } from "../places/place-leave.js";
import { useSteadyDoor } from "../steady-door.js";
import { selectFixtureStaged, selectSignedIn, useAppStateSlice } from "../use-app-state.js";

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
  const { signedIn, accountId } = useAppStateSlice(selectFoundingAccount) ?? {
    signedIn: false,
    accountId: undefined,
  };

  const [founding, setFounding] = useState<{ accountId: string | undefined } | undefined>(
    undefined,
  );

  if (founding !== undefined && (!signedIn || founding.accountId !== accountId)) {
    setFounding(undefined);
  }

  const demo = useInDemo();

  const onOpen = useSteadyDoor(() =>
    demo ? inviteFromDemo() : placeLeave.arrive(NOTHING, () => setFounding({ accountId })),
  );

  return {
    open: signedIn && founding !== undefined && founding.accountId === accountId,
    onOpen,
    onClose: () => setFounding(undefined),
  };
}
