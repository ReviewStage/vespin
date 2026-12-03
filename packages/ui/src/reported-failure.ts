import { Predicate } from "effect";
import type { ReactNode } from "react";
import { said } from "./said.js";

export interface ReportedFailure {
  readonly shown: () => string | undefined;
  readonly hidden: () => void;
  readonly copy: (text: string) => Promise<void>;
  readonly saidByConnection?: boolean;
}

export const UNREPORTED = {
  INPUT: "input",
  TOOL: "tool",
  NO_REPORTER: "no-reporter",
} as const;

export type Unreported = (typeof UNREPORTED)[keyof typeof UNREPORTED];

export interface ShownError {
  readonly words: ReactNode;
  readonly failure: ReportedFailure | Unreported;
}

export function inputProblem(words: ReactNode): ShownError | undefined {
  return said(words) ? { words, failure: UNREPORTED.INPUT } : undefined;
}

export function isReported(
  failure: ReportedFailure | Unreported | undefined,
): failure is ReportedFailure {
  return Predicate.isObjectKeyword(failure);
}
