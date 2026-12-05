import {
  arrayReadingKnown,
  itemKind,
  literalsReadingUnknown,
  optionalReadingUnknown,
} from "@repo/wire";
import { Schema as EffectSchema, Option } from "effect";
import { refuses } from "./contract/base.js";
import {
  LIVE_MODE,
  LIVE_PARAM,
  type LiveReadAnswer,
  type LiveRowOf,
  liveRead,
  liveRows,
  ORDER,
} from "./live-read.js";
import { LIVE_READ, LIVE_USER_QUERY } from "./live-wire.js";
import { chapterReadSchema } from "./pull-request-chapters.js";
import {
  PULL_REQUEST_CHAPTERS_CALL_FAILURE,
  type PullRequestChaptersAnswerView,
} from "./pull-request-chapters-view.js";
import {
  type ChaptersRunsOn,
  chaptersRunsOnSchema,
  PULL_REQUEST_CHAPTERS_FAILURE_KIND,
  PULL_REQUEST_CHAPTERS_STATE,
  type PullRequestChaptersAnswer,
  type PullRequestChaptersState,
} from "./pull-request-chapters-wire.js";
import { HOSTED_SERVICE_PATH } from "./service-paths.js";
import { countedNumber, HOSTED_API_ERROR } from "./service-wire.js";

const commitSchema = EffectSchema.NonEmptyString;

const chaptersLiveRowSchema = EffectSchema.Struct({
  status: itemKind(
    EffectSchema.Literals([
      PULL_REQUEST_CHAPTERS_STATE.GENERATING,
      PULL_REQUEST_CHAPTERS_STATE.FAILED,
      PULL_REQUEST_CHAPTERS_STATE.READY,
    ]),
  ),
  headSha: commitSchema,
  baseSha: commitSchema,
  failureKind: EffectSchema.NullOr(
    literalsReadingUnknown(
      Object.values(PULL_REQUEST_CHAPTERS_FAILURE_KIND),
      PULL_REQUEST_CHAPTERS_FAILURE_KIND.UNEXPECTED,
    ),
  ),
  model: EffectSchema.NullOr(EffectSchema.String),
  chapters: EffectSchema.NullOr(EffectSchema.Array(chapterReadSchema)),
  startedAt: countedNumber,
});

const chaptersParts = {
  chapters: liveRows({
    row: chaptersLiveRowSchema,
    key: "headSha",
    order: [["startedAt", ORDER.DESC]],
  }),
};

const chaptersBeside = {
  generatable: EffectSchema.Boolean,
  runsOn: optionalReadingUnknown(chaptersRunsOnSchema),
  runsOnChoices: EffectSchema.optionalKey(arrayReadingKnown(chaptersRunsOnSchema)),
};

export const PULL_REQUEST_CHAPTERS_READ = liveRead({
  name: LIVE_READ.PULL_REQUEST_CHAPTERS,
  path: HOSTED_SERVICE_PATH.LIVE_PULL_REQUEST_CHAPTERS,
  params: {
    id: LIVE_PARAM.ID,
    number: LIVE_PARAM.TEXT,
    workspaceId: LIVE_PARAM.SERVED,
    [LIVE_USER_QUERY]: LIVE_PARAM.USER,
  },
  mode: LIVE_MODE.SNAPSHOT,
  parts: chaptersParts,
  beside: chaptersBeside,
  refuses: refuses(HOSTED_API_ERROR.NOT_FOUND, HOSTED_API_ERROR.REPOSITORY_NOT_REACHABLE),
});

export const REPOSITORY_PULL_REQUEST_CHAPTERS_READ = liveRead({
  name: LIVE_READ.REPOSITORY_PULL_REQUEST_CHAPTERS,
  path: HOSTED_SERVICE_PATH.LIVE_REPOSITORY_PULL_REQUEST_CHAPTERS,
  params: {
    workspaceId: LIVE_PARAM.TEXT,
    repository: LIVE_PARAM.TEXT,
    number: LIVE_PARAM.TEXT,
    fullName: LIVE_PARAM.SERVED,
    [LIVE_USER_QUERY]: LIVE_PARAM.USER,
  },
  mode: LIVE_MODE.SNAPSHOT,
  parts: chaptersParts,
  beside: chaptersBeside,
  refuses: refuses(HOSTED_API_ERROR.NOT_FOUND, HOSTED_API_ERROR.REPOSITORY_NOT_REACHABLE),
});

export type PullRequestChaptersLiveAnswer = LiveReadAnswer<typeof PULL_REQUEST_CHAPTERS_READ>;

export type ChaptersGenerator = Pick<
  NonNullable<PullRequestChaptersAnswer["pullRequest"]>,
  "generatable" | "runsOn" | "runsOnChoices"
>;

function sameRunsOn(a: ChaptersRunsOn | undefined, b: ChaptersRunsOn | undefined): boolean {
  return a?.provider === b?.provider && a?.model === b?.model;
}

export function sameGenerator(a: ChaptersGenerator, b: ChaptersGenerator): boolean {
  const choices = a.runsOnChoices ?? [];
  const others = b.runsOnChoices ?? [];

  return (
    a.generatable === b.generatable &&
    sameRunsOn(a.runsOn, b.runsOn) &&
    choices.length === others.length &&
    choices.every((choice, at) => sameRunsOn(choice, others[at]))
  );
}

type ChaptersLiveRow = LiveRowOf<typeof PULL_REQUEST_CHAPTERS_READ.parts.chapters>;

const readRows = EffectSchema.decodeUnknownOption(PULL_REQUEST_CHAPTERS_READ.rows.fields.chapters);

const UNAVAILABLE: PullRequestChaptersAnswerView = {
  failure: PULL_REQUEST_CHAPTERS_CALL_FAILURE.UNAVAILABLE,
};

function stateOf(row: ChaptersLiveRow | undefined): PullRequestChaptersState | undefined {
  if (row === undefined) return { status: PULL_REQUEST_CHAPTERS_STATE.NONE };
  const { headSha, baseSha } = row;

  switch (row.status) {
    case PULL_REQUEST_CHAPTERS_STATE.GENERATING:
      return { status: row.status, headSha, baseSha, startedAt: row.startedAt };
    case PULL_REQUEST_CHAPTERS_STATE.FAILED:
      return {
        status: row.status,
        headSha,
        baseSha,
        failureKind: row.failureKind ?? PULL_REQUEST_CHAPTERS_FAILURE_KIND.UNEXPECTED,
      };
    case PULL_REQUEST_CHAPTERS_STATE.READY:
      if (row.model === null || row.model === "" || row.chapters === null) return undefined;

      return { status: row.status, headSha, baseSha, model: row.model, chapters: row.chapters };
  }
}

export function pullRequestChaptersOfLive(
  rows: readonly unknown[],
  number: number,
  generator: ChaptersGenerator,
): PullRequestChaptersAnswerView {
  const read = readRows(rows);

  if (Option.isNone(read)) return UNAVAILABLE;
  const chapters = stateOf(read.value[0]);

  if (chapters === undefined) return UNAVAILABLE;
  const { generatable, runsOn, runsOnChoices } = generator;

  return {
    pullRequest: {
      number,
      generatable,
      ...(runsOn !== undefined && { runsOn }),
      ...(runsOnChoices !== undefined && { runsOnChoices }),
      chapters,
    },
  };
}
