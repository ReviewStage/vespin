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
    expose: {
      cli: {
        command: ["github", "token", "show"],
        description:
          "Whether your GitHub token is set: the login it belongs to, its status, and its expiry",
        flagByInput: {},
      },
    },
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
    expose: {
      cli: {
        command: ["github", "token", "set"],
        description:
          "Save your classic GitHub token from stdin, replacing the one set; GitHub checks it first",
        flagByInput: {},
      },
    },
  }),
  mutation({
    name: "githubToken.remove",
    scope: OPERATION_SCOPE.ACCOUNT,
    since: SINCE,
    method: HTTP_METHOD.DELETE,
    path: GITHUB_TOKEN_PATH,
    input: undefined,
    output: githubTokenAnswerSchema,
    expose: {
      cli: {
        command: ["github", "token", "remove"],
        description: "Remove your GitHub token; asks first, or takes --yes",
        flagByInput: {},
      },
    },
  }),
] as const;
