// setup-place.tsx -- where setup stands for the account (`APP_SETTING_SCHEMA.setupPlace`), as setup's steps read and keep it, so setup left on one device resumes at the same step on another; and New task opened once setup lets the app in.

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

/** Where setup starts, for an account of its own or one a team invited. */
const SETUP_START: SetupPlace = { audience: SETUP_AUDIENCE.ME, at: 0 };
const INVITED_START: SetupPlace = { audience: SETUP_AUDIENCE.INVITED, at: 0 };

/** The route each step stands at, by its `step`. */
export const SETUP_STEP_ROUTE = "/setup/[step]";

/** The route New task opens on once setup lets the app in. */
const START_TASK_ROUTE = "/start-task";

/** The place last written, shared by every step of setup's stack, and whether this launch moved it. */
interface WrittenPlaceRefs {
  readonly written: RefObject<SetupPlace | undefined>;
  /** Whether a step of this launch moved the place, so a live place read after it never takes its step away. */
  readonly movedHere: RefObject<boolean>;
}

const WrittenPlace = createContext<WrittenPlaceRefs | undefined>(undefined);

/**
 * Whether setup's Finish asked for New task once the app stands, which the
 * tabs take as they come up (`useNewTaskAfterSetup`). Note that it is held
 * here rather than sent as a route, because the app's screens join the
 * stack only once the account's finish is drawn, after the press.
 */
let newTaskOwed = false;

/** Where setup stands, as its steps read it, and the move that keeps a step's change. */
export interface SetupPlaceRead {
  readonly place: SetupPlace;
  /** The steps the place's audience walks, every client's alike, so a place's `at` names the same step everywhere. */
  readonly steps: readonly SetupStep[];
  /** The step the place stands at, held to the steps, since a place kept by an earlier build may stand past the last. */
  readonly at: number;
  /** The steps of the place last written, read as it is called, so a press goes on along an audience picked a moment before, while its write is still out. */
  readonly latestSteps: () => readonly SetupStep[];
  /** Keeps a change over the place last written. */
  readonly move: (change: Partial<SetupPlace>) => void;
  /** Keeps `at` as the step setup stands at, where the place last written stands elsewhere, as a step come back to by Back does. */
  readonly keepAt: (at: number) => void;
}

/**
 * Holds the place last written for setup's stack. Note that each move is
 * merged over the last one written, because two may land before the
 * account's place comes back, as a team's workspace made and the step after
 * it do; the account's own place takes its stead as it arrives.
 */
export function SetupPlaceProvider({ children }: { readonly children: ReactNode }) {
  const stored = useQuery({ ...appStateQuery, select: selectAppSettingsView }).data?.setupPlace;
  const written = useRef<SetupPlace | undefined>(undefined);
  const movedHere = useRef(false);
  useEffect(() => {
    written.current = setupPlaceFrom(stored);
  }, [stored]);

  return <WrittenPlace.Provider value={{ written, movedHere }}>{children}</WrittenPlace.Provider>;
}

/**
 * Where setup stands: the account's place, else where it starts, for a team
 * that invited the account its survey and agent alone. Note that the place
 * is first kept on the first move rather than as setup opens, because a
 * preferences read that failed lets setup open without the account's place,
 * and nothing written unasked may then put back another device's.
 */
export function useSetupPlace(): SetupPlaceRead {
  const refs = useContext(WrittenPlace);
  const acts = useHostActs();
  const write = useWrite();
  const stored = useQuery({ ...appStateQuery, select: selectAppSettingsView }).data?.setupPlace;
  const { data: workspaces = [] } = useQuery({ ...appStateQuery, select: selectWorkspaces });

  if (refs === undefined) throw new Error("A setup step stood outside setup's stack.");
  const { written, movedHere } = refs;

  const invited = workspaces.some((workspace) => workspace.personal !== true);
  // Note that a place this launch wrote stands over the account's until it comes back, because Welcome's next step differs by audience, and the step pushed on a pick just made would otherwise be read against the audience before it.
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

/**
 * Moves the step `step`'s screen shows to the one the account's place stands
 * at, once, as the account's preferences are first read this launch, where
 * the screen stood on the place the phone kept and nothing of this launch
 * moved it since: another device may have moved setup on meanwhile, and a
 * Continue from the kept step would write over it.
 */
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

/** Asks for New task once setup lets the app in. */
export function askNewTaskAfterSetup(): void {
  newTaskOwed = true;
}

/** Lets go of New task asked for, as a finish refused does. */
export function letGoNewTaskAfterSetup(): void {
  newTaskOwed = false;
}

/** Opens New task as the app's tabs come up after setup's Finish asked for it, once. */
export function useNewTaskAfterSetup(): void {
  const router = useRouter();
  useEffect(() => {
    if (!newTaskOwed) return;
    newTaskOwed = false;
    router.push(START_TASK_ROUTE);
  }, [router]);
}
