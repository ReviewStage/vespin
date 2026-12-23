import { openapi } from "@orpc/openapi";
import { HTTP_METHOD } from "@repo/wire";
import { Schema as EffectSchema } from "effect";
import { HOSTED_SERVICE_PATH } from "../service-paths.js";
import { HOSTED_API_ERROR } from "../service-wire.js";
import {
  workspaceAnswerSchema,
  workspaceGithubConnectAnswerSchema,
  workspaceGithubMoveAnswerSchema,
  workspaceGithubMoveRequestSchema,
  workspaceGithubRequestSchema,
} from "../workspace-wire.js";
import { bodyCap, declaredProcedure, exactInput, refuses } from "./base.js";

const BODY_BYTES = 1_024;

export const workspaceGithubContract = {
  connect: declaredProcedure
    .errors(refuses(HOSTED_API_ERROR.NOT_FOUND, HOSTED_API_ERROR.NOT_PERMITTED))
    .meta(bodyCap(BODY_BYTES))
    .meta(openapi({ method: HTTP_METHOD.POST, path: HOSTED_SERVICE_PATH.WORKSPACE_GITHUB_CONNECT }))
    .input(exactInput(workspaceGithubRequestSchema))
    .output(EffectSchema.flip(workspaceGithubConnectAnswerSchema)),
  disconnect: declaredProcedure
    .errors(refuses(HOSTED_API_ERROR.NOT_FOUND, HOSTED_API_ERROR.NOT_PERMITTED))
    .meta(bodyCap(BODY_BYTES))
    .meta(
      openapi({ method: HTTP_METHOD.POST, path: HOSTED_SERVICE_PATH.WORKSPACE_GITHUB_DISCONNECT }),
    )
    .input(EffectSchema.Unknown)
    .output(EffectSchema.flip(workspaceAnswerSchema)),
  move: declaredProcedure
    .errors(refuses(HOSTED_API_ERROR.NOT_FOUND, HOSTED_API_ERROR.NOT_PERMITTED))
    .meta(bodyCap(BODY_BYTES))
    .meta(openapi({ method: HTTP_METHOD.POST, path: HOSTED_SERVICE_PATH.WORKSPACE_GITHUB_MOVE }))
    .input(exactInput(workspaceGithubMoveRequestSchema))
    .output(EffectSchema.flip(workspaceGithubMoveAnswerSchema)),
};
