import { openapi } from "@orpc/openapi";
import { HTTP_METHOD } from "@repo/wire";
import { Schema as EffectSchema } from "effect";
import { HOSTED_SERVICE_PATH } from "../service-paths.js";
import { HOSTED_API_ERROR } from "../service-wire.js";
import {
  slackManagerAppCreateAnswerSchema,
  slackManagerAppCreateRequestSchema,
  slackManagerAppInstallUrlAnswerSchema,
} from "../slack-manager-app-wire.js";
import { bodyCap, declaredProcedure, exactInput, refuses } from "./base.js";

const BODY_BYTES = 1_024;

export const slackManagerAppContract = {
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
};
