import { openapi } from "@orpc/openapi";
import { HTTP_METHOD } from "@repo/wire";
import { Schema as EffectSchema } from "effect";
import { supportAccessAnswerSchema } from "../account-wire.js";
import { HOSTED_SERVICE_PATH } from "../service-paths.js";
import { HOSTED_API_ERROR } from "../service-wire.js";
import { declaredProcedure, refuses } from "./base.js";

const supportAccessProcedure = declaredProcedure.errors(
  refuses(
    HOSTED_API_ERROR.NOT_PERMITTED,
    HOSTED_API_ERROR.ALREADY_INVITED,
    HOSTED_API_ERROR.NOT_FOUND,
  ),
);

export const supportAccessContract = {
  grant: supportAccessProcedure
    .meta(openapi({ method: HTTP_METHOD.POST, path: HOSTED_SERVICE_PATH.ACCOUNT_SUPPORT_ACCESS }))
    .output(EffectSchema.flip(supportAccessAnswerSchema)),
  revoke: supportAccessProcedure
    .meta(openapi({ method: HTTP_METHOD.DELETE, path: HOSTED_SERVICE_PATH.ACCOUNT_SUPPORT_ACCESS }))
    .output(EffectSchema.flip(supportAccessAnswerSchema)),
};
