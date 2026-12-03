import type { RouterHistory } from "@tanstack/react-router";
import { useRouter } from "@tanstack/react-router";
import { useCallback } from "react";
import { savesStep } from "./window-steps.js";

const movesBeside = new WeakMap<RouterHistory, { count: number }>();

type Moves = { count: number };

function movesOf(history: RouterHistory): Moves {
  const kept = movesBeside.get(history);

  if (kept !== undefined) return kept;
  const made = { count: 0 };
  let path = history.location.pathname;
  history.subscribe(({ location, action }) => {
    const before = path;
    path = location.pathname;

    if (location.pathname === before) return;

    if (action.type === "REPLACE" && savesStep(location)) return;
    made.count += 1;
  });
  movesBeside.set(history, made);

  return made;
}

export type LinkRead = () => () => boolean;

export function useLinkReads(): LinkRead {
  const { history } = useRouter();

  return useCallback(() => {
    const moves = movesOf(history);
    const begun = moves.count;

    return () => moves.count === begun;
  }, [history]);
}
