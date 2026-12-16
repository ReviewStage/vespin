import { openapi } from "@orpc/openapi";
import { HTTP_METHOD } from "@repo/wire";
import { Schema as EffectSchema } from "effect";
import { HOSTED_SERVICE_PATH } from "../service-paths.js";
import { HOSTED_API_ERROR } from "../service-wire.js";
import {
  SLACK_MANAGER_APP_QUERY,
  slackManagerAppCreateAnswerSchema,
  slackManagerAppCreateRequestSchema,
  slackManagerAppInstallUrlAnswerSchema,
  slackManagerAppListAnswerSchema,
  slackManagerAppRenameAnswerSchema,
  slackManagerAppRenameRequestSchema,
} from "../slack-manager-app-wire.js";
import { workspaceIdSchema } from "../task-wire.js";
import { bodyCap, declaredProcedure, exactInput, refuses } from "./base.js";

const BODY_BYTES = 1_024;

const slackManagerAppQuerySchema = EffectSchema.Struct({
  [SLACK_MANAGER_APP_QUERY.WORKSPACE_ID]: workspaceIdSchema,
});

export const slackManagerAppContract = {
  list: declaredProcedure
    .errors(refuses(HOSTED_API_ERROR.NOT_FOUND))
    .meta(openapi({ method: HTTP_METHOD.GET, path: HOSTED_SERVICE_PATH.SLACK_MANAGER_APP_LIST }))
    .input(slackManagerAppQuerySchema)
    .output(EffectSchema.flip(slackManagerAppListAnswerSchema)),
  create: declaredProcedure
    .errors(refuses(HOSTED_API_ERROR.NOT_FOUND))
    .meta(bodyCap(BODY_BYTES))
    .meta(openapi({ method: HTTP_METHOD.POST, path: HOSTED_SERVICE_PATH.SLACK_MANAGER_APP_CREATE }))
    .input(exactInput(slackManagerAppCreateRequestSchema))
    .output(EffectSchema.flip(slackManagerAppCreateAnswerSchema)),
  installUrl: declaredProcedure
    .errors(refuses(HOSTED_API_ERROR.NOT_FOUND))
    .meta(bodyCap(BODY_BYTES))
    .meta(
      openapi({
        method: HTTP_METHOD.POST,
        path: HOSTED_SERVICE_PATH.SLACK_MANAGER_APP_INSTALL_URL,
      }),
    )
    .input(exactInput(slackManagerAppCreateRequestSchema))
    .output(EffectSchema.flip(slackManagerAppInstallUrlAnswerSchema)),
  rename: declaredProcedure
    .errors(refuses(HOSTED_API_ERROR.NOT_FOUND))
    .meta(bodyCap(BODY_BYTES))
    .meta(openapi({ method: HTTP_METHOD.POST, path: HOSTED_SERVICE_PATH.SLACK_MANAGER_APP_RENAME }))
    .input(exactInput(slackManagerAppRenameRequestSchema))
    .output(EffectSchema.flip(slackManagerAppRenameAnswerSchema)),
};
