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
      memberTool: {
        name: "read_pull_request_chapters",
        description:
          "Read a pull request's chapters as its Pull request tab shows them: the story of its diff told as chapters a reviewer reads in order. Name the pull request by its number, of a coding agent's repository by the agent's id or of any repository the workspace's GitHub installation reaches by its repository. It only reads, and never generates: generate_pull_request_chapters does, where none stand or they are stale. Chapters told for a head older than the pull request's now are stale.",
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
    expose: {
      memberTool: {
        name: "generate_pull_request_chapters",
        description:
          "Generate a pull request's chapters for its head now, as its Pull request tab's Generate does, then answer them as read_pull_request_chapters does. It runs one model call on the member's own API key, which costs them money, and is far slower than reading, often a minute or more: read first with read_pull_request_chapters, and generate only where no chapters stand, they are stale, or they failed. Where another Generate of the same head is under way, it answers that one as generating rather than starting a second. A pull request too large to tell is answered as failed, too_large. It runs on the provider named, whose API key the member saved, as chaptersProviders in list_models lists them, and is refused where they saved none of it. Name the pull request as the read does. Chapters told for a head older than the pull request's now are stale.",
      },
    },
  }),
] as const;
