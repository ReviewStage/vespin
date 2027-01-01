import { type ShouldBlockFn, useBlocker, useRouter } from "@tanstack/react-router";
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { useRouteAccess } from "../route-gates.js";
import { sameDraftAt } from "./routed-places.js";

export type LeaveAsk = (leave: () => void, stay: () => void) => void;

export type ShellLeaveAsk = (leave: () => void) => void;

export interface PlaceLeave {
  readonly stand: (ask: LeaveAsk) => () => void;
  readonly pass: (leave: () => void) => void;
  readonly arrive: (move: (free: boolean) => void, landed: () => void) => void;
  readonly free: () => boolean;
  readonly stays: () => void;
  readonly stayed: () => boolean;
  readonly along: (delta: number, to: string) => void;
}

const PlaceLeaveContext = createContext<PlaceLeave | undefined>(undefined);

export const PlaceLeaveProvider = PlaceLeaveContext.Provider;

export function useStandingPlaceLeave(): PlaceLeave | undefined {
  return useContext(PlaceLeaveContext);
}

const PAST_BLOCKER = { ignoreBlocker: true } as const;

const NOTHING = (): void => undefined;

export function usePlaceLeave(onStanding?: (ask: ShellLeaveAsk | undefined) => void): PlaceLeave {
  const router = useRouter();
  const access = useRouteAccess();
  const standing = useRef<LeaveAsk | undefined>(undefined);
  const passing = useRef(false);
  const stayed = useRef(false);
  const landingStays = useRef(false);
  const moves = useRef(0);
  const askedTo = useRef<string | undefined>(undefined);
  const heldMove = useRef(0);

  const landings = useRef<
    { readonly move: number; readonly to: string | undefined; readonly landed: () => void }[]
  >([]);

  const waiting = useRef<(() => void)[]>([]);
  const heard = useRef(onStanding);
  heard.current = onStanding;
  const accessNow = useRef(access);
  accessNow.current = access;

  const leavesDraft = useCallback(
    (from: string, to: string) =>
      from !== to &&
      !sameDraftAt(router.matchRoutes(from), router.matchRoutes(to), accessNow.current),
    [router],
  );

  const [held, setHeld] = useState(false);

  const doors = useMemo(() => {
    const release = (ask: LeaveAsk) => {
      if (standing.current !== ask) return;
      standing.current = undefined;
      setHeld(false);
      heard.current?.(undefined);
    };

    const pass = (leave: () => void) => {
      passing.current = true;

      try {
        leave();
      } finally {
        passing.current = false;
      }
    };

    const land = (stays: boolean, landed: () => void) => {
      const outer = landingStays.current;
      landingStays.current = stays;

      try {
        landed();
      } finally {
        landingStays.current = outer;
      }
    };

    const askUpFront = (ask: LeaveAsk, landed: () => void) => {
      const due = [landed];
      const stays = stayed.current;
      waiting.current = due;
      ask(() => {
        if (!stays) release(ask);
        pass(() =>
          land(stays, () => {
            for (const each of due) each();
          }),
        );
      }, NOTHING);
    };

    const place: PlaceLeave = {
      stand: (ask) => {
        standing.current = ask;
        setHeld(true);
        heard.current?.((leave) => ask(leave, NOTHING));

        return () => {
          if (standing.current === ask) landings.current = [];
          release(ask);
        };
      },
      pass,
      arrive: (move, landed) => {
        if (standing.current === undefined || passing.current) {
          stayed.current = false;
          move(true);
          land(stayed.current, landed);

          return;
        }

        const asked = moves.current;
        const waitingBefore = waiting.current;
        stayed.current = false;
        move(false);

        if (moves.current !== asked) {
          const move = moves.current;

          const kept =
            heldMove.current === move
              ? landings.current.filter((each) => each.move === move)
              : landings.current;

          landings.current = [...kept, { move, to: askedTo.current, landed }];

          return;
        }

        if (waiting.current !== waitingBefore) {
          waiting.current.push(landed);

          return;
        }

        askUpFront(standing.current, landed);
      },
      free: () => standing.current === undefined || passing.current,
      stays: () => {
        stayed.current = true;
      },
      stayed: () => landingStays.current,
      along: (delta, to) => {
        if (delta === 0) return;
        const { history } = router;

        const go = () => {
          history.flush();
          history.go(delta, PAST_BLOCKER);
        };

        const ask = standing.current;

        if (ask === undefined || passing.current || !leavesDraft(history.location.pathname, to)) {
          go();

          return;
        }

        ask(() => {
          release(ask);
          go();
        }, NOTHING);
      },
    };

    return { place, release };
  }, [router, leavesDraft]);

  const shouldBlockFn = useCallback<ShouldBlockFn>(
    ({ current, next }) => {
      moves.current += 1;
      askedTo.current = next.pathname;

      if (standing.current === undefined || passing.current) return false;
      const held = leavesDraft(current.pathname, next.pathname);

      if (held) heldMove.current = moves.current;

      return held;
    },
    [leavesDraft],
  );

  const blocker = useBlocker({
    shouldBlockFn,
    withResolver: true,
    enableBeforeUnload: false,
    disabled: !held,
  });

  const { release } = doors;
  const { history } = router;
  useEffect(
    () =>
      history.subscribe(({ location }) => {
        const due = landings.current;
        landings.current = [];

        for (const { to, landed } of due) if (to === location.pathname) landed();
      }),
    [history],
  );
  useEffect(() => {
    if (blocker.status !== "blocked") return;
    const ask = standing.current;

    if (ask === undefined) {
      blocker.proceed();

      return;
    }

    const held = landings.current;
    ask(
      () => {
        release(ask);
        landings.current = held;
        blocker.proceed();
      },
      () => {
        landings.current = [];
        blocker.reset();
      },
    );
  }, [blocker, release]);

  return doors.place;
}
