import { ACT_KIND } from "@repo/host/acts";
import { selectAppSettingsView, selectWorkspaces } from "@repo/host/app-state-reads";
import {
  APP_SETTING_SCHEMA,
  SETUP_AUDIENCE,
  type SetupPlace,
  type SetupStep,
  setupPlaceFrom,
  setupPlaceStored,
  setupSteps,
} from "@repo/settings";
import { actionRefused } from "@repo/wire";
import { useQuery } from "@tanstack/react-query";
import { useRouter } from "expo-router";
import {
  createContext,
  type ReactNode,
  type RefObject,
  useContext,
  useEffect,
  useRef,
  useState,
} from "react";
import { appStateQuery } from "../host/app-state-query.js";
import { useHostActs } from "../host/host-provider.js";
import { useWrite } from "../use-write.js";

const SETUP_START: SetupPlace = { audience: SETUP_AUDIENCE.ME, at: 0 };
const INVITED_START: SetupPlace = { audience: SETUP_AUDIENCE.INVITED, at: 0 };

export const SETUP_STEP_ROUTE = "/setup/[step]";

const START_TASK_ROUTE = "/start-task";

interface WrittenPlaceRefs {
  readonly written: RefObject<SetupPlace | undefined>;
  readonly movedHere: RefObject<boolean>;
}

const WrittenPlace = createContext<WrittenPlaceRefs | undefined>(undefined);

let newTaskOwed = false;

export interface SetupPlaceRead {
  readonly place: SetupPlace;
  readonly steps: readonly SetupStep[];
  readonly at: number;
  readonly latestSteps: () => readonly SetupStep[];
  readonly move: (change: Partial<SetupPlace>) => void;
  readonly keepAt: (at: number) => void;
}

export function SetupPlaceProvider({ children }: { readonly children: ReactNode }) {
  const stored = useQuery({ ...appStateQuery, select: selectAppSettingsView }).data?.setupPlace;
  const written = useRef<SetupPlace | undefined>(undefined);
  const movedHere = useRef(false);
  useEffect(() => {
    written.current = setupPlaceFrom(stored);
  }, [stored]);

  return <WrittenPlace.Provider value={{ written, movedHere }}>{children}</WrittenPlace.Provider>;
}

export function useSetupPlace(): SetupPlaceRead {
  const refs = useContext(WrittenPlace);
  const acts = useHostActs();
  const write = useWrite();
  const stored = useQuery({ ...appStateQuery, select: selectAppSettingsView }).data?.setupPlace;
  const { data: workspaces = [] } = useQuery({ ...appStateQuery, select: selectWorkspaces });

  if (refs === undefined) throw new Error("A setup step stood outside setup's stack.");
  const { written, movedHere } = refs;

  const invited = workspaces.some((workspace) => workspace.personal !== true);
  const own = movedHere.current ? written.current : undefined;
  const place = own ?? setupPlaceFrom(stored) ?? (invited ? INVITED_START : SETUP_START);

  const move = (change: Partial<SetupPlace>) => {
    const next = { ...(written.current ?? place), ...change };
    written.current = next;
    movedHere.current = true;
    void write(
      () =>
        acts[ACT_KIND.SETTING_UPDATE]({
          field: APP_SETTING_SCHEMA.setupPlace.field,
          value: setupPlaceStored(next),
        }),
      { refused: actionRefused },
    );
  };

  const steps = setupSteps(place.audience);

  return {
    place,
    steps,
    at: Math.min(Math.max(place.at, 0), steps.length - 1),
    latestSteps: () => setupSteps((written.current ?? place).audience),
    move,
    keepAt: (at) => {
      if ((written.current ?? place).at !== at) move({ at });
    },
  };
}

export function useLivePlace(step: SetupStep): void {
  const router = useRouter();
  const refs = useContext(WrittenPlace);
  const read = useQuery({ ...appStateQuery, select: selectAppSettingsView }).data?.accountRead;
  const accountRead = read === true;
  const [readAtFirst] = useState(accountRead);
  const { steps, at } = useSetupPlace();
  const live = steps[at];

  useEffect(() => {
    if (readAtFirst || !accountRead || refs?.movedHere.current === true) return;

    if (live !== undefined && live !== step) {
      router.replace({ pathname: SETUP_STEP_ROUTE, params: { step: live } });
    }
  }, [readAtFirst, accountRead, refs, live, step, router]);
}

export function askNewTaskAfterSetup(): void {
  newTaskOwed = true;
}

export function letGoNewTaskAfterSetup(): void {
  newTaskOwed = false;
}

export function useNewTaskAfterSetup(): void {
  const router = useRouter();
  useEffect(() => {
    if (!newTaskOwed) return;
    newTaskOwed = false;
    router.push(START_TASK_ROUTE);
  }, [router]);
}
