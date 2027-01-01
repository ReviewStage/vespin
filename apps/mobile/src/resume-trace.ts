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
  let leftAt: number | undefined;
  let returns = lastReturn()?.returns ?? 0;

  const end = (outcome: ResumeOutcome) => {
    if (current === undefined) return;
    const { cap, returns: startedOn, ...resume } = current;
    current = undefined;
    clearTimeout(cap);
    const leftBeforeHeard = returnAfter(lastReturn, startedOn)?.leftAt;

    record({
      ...resume,
      endedAt: Math.max(
        resume.activeAt,
        Math.min(leftBeforeHeard ?? Date.now(), resume.startedAt + RESUME_CAP_MS),
      ),
      outcome: leftBeforeHeard === undefined ? outcome : RESUME_OUTCOME.BACKGROUNDED,
    });
  };

  const begin = (heardLeavingAt: number) => {
    end(RESUME_OUTCOME.BACKGROUNDED);
    const activeAt = Date.now();
    const told = returnAfter(lastReturn, returns);
    returns = told?.returns ?? returns;
    const startedAt = told?.at ?? activeAt;

    const resuming: Resuming = {
      startedAt,
      activeAt,
      awaySeconds: productElapsedSeconds(startedAt - (told?.leftAt ?? heardLeavingAt)),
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
    if (next === "background") {
      end(RESUME_OUTCOME.BACKGROUNDED);
      leftAt = Date.now();
    } else if (next === "active" && leftAt !== undefined) {
      const left = leftAt;
      leftAt = undefined;
      begin(left);
    }
  });

  return () => {
    change.remove();
    clearTimeout(current?.cap);
    current = undefined;
  };
}
