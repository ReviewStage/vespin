import { productElapsedSeconds } from "@repo/features/analytics";
import { AppState } from "react-native";
import type { AppReturn } from "./app-returns-module.js";
import { placeShownAt } from "./shown-screen.js";

export const RESUME_CAP_MS = 10_000;

export const RESUME_OUTCOME = {
  SETTLED: "settled",
  BACKGROUNDED: "backgrounded",
  TIMED_OUT: "timed_out",
} as const;

type ResumeOutcome = (typeof RESUME_OUTCOME)[keyof typeof RESUME_OUTCOME];

export interface ResumeEnd {
  readonly startedAt: number;
  readonly activeAt: number;
  readonly endedAt: number;
  readonly outcome: ResumeOutcome;
  readonly awaySeconds: ReturnType<typeof productElapsedSeconds>;
  readonly place: ReturnType<typeof placeShownAt>;
}

interface Resuming extends Pick<ResumeEnd, "startedAt" | "activeAt" | "awaySeconds" | "place"> {
  readonly returns: number;
  readonly cap: ReturnType<typeof setTimeout>;
}

type LastReturn = () => AppReturn | null;

function returnAfter(lastReturn: LastReturn, returns: number) {
  const last = lastReturn();

  if (last === null || last.returns <= returns) return undefined;
  const at = Date.now() - last.sinceMs;

  return { returns: last.returns, at, leftAt: at - last.awayMs };
}

export function watchResumes(
  lastReturn: LastReturn,
  record: (ended: ResumeEnd) => void,
): () => void {
  let current: Resuming | undefined;
  let returns = lastReturn()?.returns ?? 0;

  const end = (outcome: ResumeOutcome) => {
    if (current === undefined) return;
    const { cap, returns: startedOn, ...resume } = current;
    current = undefined;
    clearTimeout(cap);
    const leftBeforeHeard = returnAfter(lastReturn, startedOn)?.leftAt;

    const endedAt = Math.min(leftBeforeHeard ?? Date.now(), resume.startedAt + RESUME_CAP_MS);

    record({
      ...resume,
      activeAt: Math.min(resume.activeAt, endedAt),
      endedAt,
      outcome: leftBeforeHeard === undefined ? outcome : RESUME_OUTCOME.BACKGROUNDED,
    });
  };

  const begin = () => {
    const told = returnAfter(lastReturn, returns);

    if (told === undefined) return;
    end(RESUME_OUTCOME.BACKGROUNDED);
    returns = told.returns;
    const activeAt = Date.now();
    const startedAt = told.at;

    const resuming: Resuming = {
      startedAt,
      activeAt,
      awaySeconds: productElapsedSeconds(startedAt - told.leftAt),
      place: placeShownAt(performance.now()),
      returns,
      cap: setTimeout(
        () => end(RESUME_OUTCOME.TIMED_OUT),
        Math.max(0, startedAt + RESUME_CAP_MS - activeAt),
      ),
    };

    current = resuming;
    requestAnimationFrame(() => {
      if (current === resuming) end(RESUME_OUTCOME.SETTLED);
    });
  };

  const change = AppState.addEventListener("change", (next) => {
    if (next === "background") end(RESUME_OUTCOME.BACKGROUNDED);
    else if (next === "active") begin();
  });

  return () => {
    change.remove();
    clearTimeout(current?.cap);
    current = undefined;
  };
}
