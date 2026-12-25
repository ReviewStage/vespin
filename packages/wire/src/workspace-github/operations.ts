import { Schema as EffectSchema } from "effect";
import { HOSTED_API_ERROR } from "../hosted-api-error.js";
import { HTTP_METHOD } from "../json.js";
import { exactInput } from "../operation/exact-input.js";
import { mutation, OPERATION_SCOPE } from "../operation/operation.js";
import { workspaceAnswerSchema } from "../workspaces/workspaces-wire.js";
import { WORKSPACE_GITHUB_PATH } from "./paths.js";
import {
  workspaceGithubConnectAnswerSchema,
  workspaceGithubMoveAnswerSchema,
  workspaceGithubMoveRequestSchema,
  workspaceGithubRequestSchema,
} from "./workspace-github-wire.js";

const BODY_BYTES = 1_024;

const SINCE = 36;

export const workspaceGithubOperations = [
  mutation({
    name: "workspaceGithub.connect",
    scope: OPERATION_SCOPE.WORKSPACE,
    since: SINCE,
    method: HTTP_METHOD.POST,
    path: WORKSPACE_GITHUB_PATH.CONNECT,
    input: exactInput(workspaceGithubRequestSchema),
    output: workspaceGithubConnectAnswerSchema,
    bodyCapBytes: BODY_BYTES,
    refuses: [HOSTED_API_ERROR.NOT_FOUND, HOSTED_API_ERROR.NOT_PERMITTED],
  }),
  mutation({
    name: "workspaceGithub.disconnect",
    scope: OPERATION_SCOPE.WORKSPACE,
    since: SINCE,
    method: HTTP_METHOD.POST,
    path: WORKSPACE_GITHUB_PATH.DISCONNECT,
    input: EffectSchema.Unknown,
    output: workspaceAnswerSchema,
    bodyCapBytes: BODY_BYTES,
    refuses: [HOSTED_API_ERROR.NOT_FOUND, HOSTED_API_ERROR.NOT_PERMITTED],
  }),
  mutation({
    name: "workspaceGithub.move",
    scope: OPERATION_SCOPE.WORKSPACE,
    since: SINCE,
    method: HTTP_METHOD.POST,
    path: WORKSPACE_GITHUB_PATH.MOVE,
    input: exactInput(workspaceGithubMoveRequestSchema),
    output: workspaceGithubMoveAnswerSchema,
    bodyCapBytes: BODY_BYTES,
    refuses: [HOSTED_API_ERROR.NOT_FOUND, HOSTED_API_ERROR.NOT_PERMITTED],
  }),
] as const;
