import { HTTP_METHOD } from "../json.js";
import { exactInput } from "../operation/exact-input.js";
import { mutation, OPERATION_SCOPE, query } from "../operation/operation.js";
import { githubTokenAnswerSchema, githubTokenSaveRequestSchema } from "./github-token-wire.js";

const GITHUB_TOKEN_PATH = "/api/github/token";

const SAVE_BODY_BYTES = 1_024;

const SINCE = 36;

export const githubTokenOperations = [
  query({
    name: "githubToken.read",
    scope: OPERATION_SCOPE.ACCOUNT,
    since: SINCE,
    method: HTTP_METHOD.GET,
    path: GITHUB_TOKEN_PATH,
    output: githubTokenAnswerSchema,
  }),
  mutation({
    name: "githubToken.save",
    scope: OPERATION_SCOPE.ACCOUNT,
    since: SINCE,
    method: HTTP_METHOD.PUT,
    path: GITHUB_TOKEN_PATH,
    input: exactInput(githubTokenSaveRequestSchema),
    output: githubTokenAnswerSchema,
    bodyCapBytes: SAVE_BODY_BYTES,
  }),
  mutation({
    name: "githubToken.remove",
    scope: OPERATION_SCOPE.ACCOUNT,
    since: SINCE,
    method: HTTP_METHOD.DELETE,
    path: GITHUB_TOKEN_PATH,
    input: undefined,
    output: githubTokenAnswerSchema,
  }),
] as const;
