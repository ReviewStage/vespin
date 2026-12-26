import { Schema as EffectSchema } from "effect";
import { AGENTS_PATH } from "../agents/paths.js";
import { numberedQuerySchema } from "../github/repository-query.js";
import { HOSTED_API_ERROR } from "../hosted-api-error.js";
import { HTTP_METHOD } from "../json.js";
import { CLI_INPUT } from "../operation/cli-input.js";
import { exactInput } from "../operation/exact-input.js";
import { mutation, OPERATION_SCOPE, OPERATION_STRUCTURE, query } from "../operation/operation.js";
import { PULL_REQUESTS_PATH } from "../pull-requests/paths.js";
import {
  pullRequestChaptersAnswerSchema,
  pullRequestChaptersReadRequestSchema,
  pullRequestChaptersRequestSchema,
} from "./pull-request-chapters-wire.js";

const GENERATE_BODY_BYTES = 1_024;

const AGENT_CHAPTERS_PATH = `${AGENTS_PATH}/{id}/chapters` as const;

const REPOSITORY_CHAPTERS_PATH = `${PULL_REQUESTS_PATH}/chapters` as const;

const generateInput = exactInput(
  EffectSchema.Struct({
    params: EffectSchema.Struct({ id: pullRequestChaptersRequestSchema.fields.id }),
    query: EffectSchema.optionalKey(
      EffectSchema.StructWithRest(
        EffectSchema.Struct({ number: pullRequestChaptersRequestSchema.fields.number }),
        [EffectSchema.Record(EffectSchema.String, EffectSchema.Unknown)],
      ),
    ),
    headers: EffectSchema.optionalKey(EffectSchema.Unknown),
    body: EffectSchema.optional(EffectSchema.Record(EffectSchema.String, EffectSchema.Never)),
  }),
);

const repositoryGenerateInput = exactInput(
  EffectSchema.Struct({
    params: EffectSchema.optionalKey(EffectSchema.Unknown),
    query: EffectSchema.StructWithRest(numberedQuerySchema, [
      EffectSchema.Record(EffectSchema.String, EffectSchema.Unknown),
    ]),
    headers: EffectSchema.optionalKey(EffectSchema.Unknown),
    body: EffectSchema.optional(EffectSchema.Record(EffectSchema.String, EffectSchema.Never)),
  }),
);

const SINCE = 36;

export const pullRequestChapterOperations = [
  query({
    name: "pullRequestChapters.read",
    scope: OPERATION_SCOPE.AGENT,
    since: SINCE,
    method: HTTP_METHOD.GET,
    path: AGENT_CHAPTERS_PATH,
    input: pullRequestChaptersReadRequestSchema,
    output: pullRequestChaptersAnswerSchema,
    refuses: [HOSTED_API_ERROR.NOT_FOUND, HOSTED_API_ERROR.REPOSITORY_NOT_REACHABLE],
  }),
  mutation({
    name: "pullRequestChapters.generate",
    scope: OPERATION_SCOPE.AGENT,
    since: SINCE,
    method: HTTP_METHOD.POST,
    path: AGENT_CHAPTERS_PATH,
    input: generateInput,
    output: pullRequestChaptersAnswerSchema,
    inputStructure: OPERATION_STRUCTURE.DETAILED,
    bodyCapBytes: GENERATE_BODY_BYTES,
    refuses: [
      HOSTED_API_ERROR.NOT_FOUND,
      HOSTED_API_ERROR.REPOSITORY_NOT_REACHABLE,
      HOSTED_API_ERROR.GITHUB_UNANSWERED,
    ],
  }),
  query({
    name: "pullRequestChapters.repositoryRead",
    scope: OPERATION_SCOPE.WORKSPACE,
    since: SINCE,
    method: HTTP_METHOD.GET,
    path: REPOSITORY_CHAPTERS_PATH,
    input: numberedQuerySchema,
    output: pullRequestChaptersAnswerSchema,
    refuses: [HOSTED_API_ERROR.NOT_FOUND, HOSTED_API_ERROR.REPOSITORY_NOT_REACHABLE],
    expose: {
      cli: {
        command: ["pr", "chapters"],
        description:
          "Read a pull request's chapters, the story of its diff in reading order; --generate makes them",
        flagByInput: {
          repository: CLI_INPUT.REPO,
          number: CLI_INPUT.NUMBER,
        },
      },
    },
  }),
  mutation({
    name: "pullRequestChapters.repositoryGenerate",
    scope: OPERATION_SCOPE.WORKSPACE,
    since: SINCE,
    method: HTTP_METHOD.POST,
    path: REPOSITORY_CHAPTERS_PATH,
    input: repositoryGenerateInput,
    output: pullRequestChaptersAnswerSchema,
    inputStructure: OPERATION_STRUCTURE.DETAILED,
    bodyCapBytes: GENERATE_BODY_BYTES,
    refuses: [
      HOSTED_API_ERROR.NOT_FOUND,
      HOSTED_API_ERROR.REPOSITORY_NOT_REACHABLE,
      HOSTED_API_ERROR.GITHUB_UNANSWERED,
    ],
  }),
] as const;
