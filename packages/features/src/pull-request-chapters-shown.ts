import { CHAPTERS_MODEL_LABEL, OPENAI_CHAPTERS_MODEL_LABEL } from "./chapters-model-choice.js";
import { CHAPTER_KIND, type Chapter } from "./pull-request-chapters.js";
import type { PullRequestChaptersAnswerView } from "./pull-request-chapters-view.js";
import {
  type ChaptersRunsOn,
  PULL_REQUEST_CHAPTERS_FAILURE_KIND,
  PULL_REQUEST_CHAPTERS_STATE,
} from "./pull-request-chapters-wire.js";
import { countWords, TERM } from "./words.js";

export const CHAPTERS_SHOWN = {
  READING: "reading",
  FAILED: "failed",
  NO_PULL_REQUEST: "no-pull-request",
  NONE: "none",
  GENERATING: "generating",
  GENERATION_FAILED: "generation-failed",
  READY: "ready",
} as const;

type Failure = Extract<PullRequestChaptersAnswerView, { failure: unknown }>["failure"];

type Answered = Extract<PullRequestChaptersAnswerView, { pullRequest: unknown }>;

type Answer = NonNullable<Answered["pullRequest"]>;

type FailureKind = Extract<Answer["chapters"], { failureKind: unknown }>["failureKind"];

export type ChaptersShown =
  | { readonly kind: typeof CHAPTERS_SHOWN.READING }
  | { readonly kind: typeof CHAPTERS_SHOWN.FAILED; readonly failure: Failure }
  | { readonly kind: typeof CHAPTERS_SHOWN.NO_PULL_REQUEST }
  | {
      readonly kind: typeof CHAPTERS_SHOWN.NONE;
      readonly generatable: boolean;
      readonly runsOn: ChaptersRunsOn | undefined;
      readonly runsOnChoices: readonly ChaptersRunsOn[] | undefined;
    }
  | {
      readonly kind: typeof CHAPTERS_SHOWN.GENERATING;
      readonly startedAt: number;
      readonly ours: boolean;
    }
  | {
      readonly kind: typeof CHAPTERS_SHOWN.GENERATION_FAILED;
      readonly failureKind: FailureKind;
      readonly generatable: boolean;
    }
  | {
      readonly kind: typeof CHAPTERS_SHOWN.READY;
      readonly chapters: readonly Chapter[];
      readonly model: string;
      readonly stale: boolean;
      readonly generatable: boolean;
    };

const MODEL_LABELS: ReadonlyMap<string, string> = new Map([
  ...Object.entries(CHAPTERS_MODEL_LABEL),
  ...Object.entries(OPENAI_CHAPTERS_MODEL_LABEL),
]);

export function chaptersModelLabel(model: string): string {
  return MODEL_LABELS.get(model) ?? model;
}

export const CHAPTERS_WORDS = {
  CHAPTERS: "Chapters",
  READING: "Reading chapters",
  FAILED: "The chapters could not be read.",
  NO_PULL_REQUEST: "No pull request yet.",
  NO_CHAPTERS: "No chapters yet.",
  generate: (runsOn: ChaptersRunsOn | undefined) =>
    runsOn === undefined
      ? "Generate chapters"
      : `Generate with ${chaptersModelLabel(runsOn.model)}`,
  GENERATING: "Generating chapters",
  REGENERATE: "Regenerate",
  REGENERATE_CHAPTERS: "Regenerate chapters",
  NOTHING: "This pull request has nothing to chapter.",
  credit: (model: string) => `Chapters by ${model}`,
  STALE: "New commits since these chapters",
  WHAT_TO_REVIEW: "What to review",
  RISK_REASONS: "Why",
  files: (count: number) => countWords(count, TERM.FILE, { grouped: true }),
  place: (at: number) => `${at}. `,
} as const;

export const CHAPTERS_FAILURE_WORDS = {
  [PULL_REQUEST_CHAPTERS_FAILURE_KIND.TOO_LARGE]: "This pull request is too large to chapter.",
  [PULL_REQUEST_CHAPTERS_FAILURE_KIND.TIMEOUT]: "Generating chapters took too long.",
  [PULL_REQUEST_CHAPTERS_FAILURE_KIND.MODEL_REFUSED]:
    "The model declined to chapter this pull request.",
  [PULL_REQUEST_CHAPTERS_FAILURE_KIND.INVALID_ANSWER]: "The model's chapters could not be read.",
  [PULL_REQUEST_CHAPTERS_FAILURE_KIND.UNEXPECTED]: "The chapters could not be generated.",
} as const satisfies Record<
  (typeof PULL_REQUEST_CHAPTERS_FAILURE_KIND)[keyof typeof PULL_REQUEST_CHAPTERS_FAILURE_KIND],
  string
>;

export type ChapterRisk = NonNullable<Chapter["risk"]>;

export const CHAPTER_RISK_WORDS = {
  high: "High risk",
  medium: "Medium risk",
  low: "Low risk",
} as const satisfies Record<ChapterRisk, string>;

export interface ChaptersHeads {
  readonly pullRequest: string | undefined;
  readonly files: string | undefined;
}

function chaptersStale(chapters: Answer["chapters"], heads: ChaptersHeads): boolean {
  if (chapters.status === PULL_REQUEST_CHAPTERS_STATE.NONE) return false;
  const { pullRequest, files } = heads;

  return (
    files !== chapters.headSha || (pullRequest !== undefined && pullRequest !== chapters.headSha)
  );
}

function orderedChapters(chapters: readonly Chapter[]): readonly Chapter[] {
  return [
    ...chapters.filter((chapter) => chapter.kind !== CHAPTER_KIND.OTHER),
    ...chapters.filter((chapter) => chapter.kind === CHAPTER_KIND.OTHER),
  ];
}

export interface ChaptersLoaded {
  readonly files: boolean;
  readonly pullRequest: string | undefined;
}

export function chaptersStaleWarned(shown: ChaptersShown, loaded: ChaptersLoaded): boolean {
  return (
    shown.kind === CHAPTERS_SHOWN.READY &&
    shown.stale &&
    (loaded.files || loaded.pullRequest !== undefined)
  );
}

export function chaptersShown(
  answer: PullRequestChaptersAnswerView | undefined,
  generating: number | undefined,
  heads: ChaptersHeads = { pullRequest: undefined, files: undefined },
): ChaptersShown {
  if (generating !== undefined) {
    return { kind: CHAPTERS_SHOWN.GENERATING, startedAt: generating, ours: true };
  }

  if (answer === undefined) return { kind: CHAPTERS_SHOWN.READING };

  if ("failure" in answer) return { kind: CHAPTERS_SHOWN.FAILED, failure: answer.failure };
  const { pullRequest } = answer;

  if (pullRequest === null) return { kind: CHAPTERS_SHOWN.NO_PULL_REQUEST };
  const { chapters, generatable } = pullRequest;

  switch (chapters.status) {
    case PULL_REQUEST_CHAPTERS_STATE.NONE:
      return {
        kind: CHAPTERS_SHOWN.NONE,
        generatable,
        runsOn: pullRequest.runsOn,
        runsOnChoices: pullRequest.runsOnChoices,
      };
    case PULL_REQUEST_CHAPTERS_STATE.GENERATING:
      return { kind: CHAPTERS_SHOWN.GENERATING, startedAt: chapters.startedAt, ours: false };
    case PULL_REQUEST_CHAPTERS_STATE.FAILED:
      return {
        kind: CHAPTERS_SHOWN.GENERATION_FAILED,
        failureKind: chapters.failureKind,
        generatable,
      };
    case PULL_REQUEST_CHAPTERS_STATE.READY:
      return {
        kind: CHAPTERS_SHOWN.READY,
        chapters: orderedChapters(chapters.chapters),
        model: chapters.model,
        stale: chaptersStale(chapters, heads),
        generatable,
      };
  }
}
