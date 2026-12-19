import { openapi } from "@orpc/openapi";
import { HTTP_METHOD } from "@repo/wire";
import { Schema as EffectSchema } from "effect";
import {
  chiefOfStaffRoundsAnswerSchema,
  chiefOfStaffRoundsPutRequestSchema,
  chiefOfStaffRoundsQuerySchema,
} from "../chief-of-staff-rounds-wire.js";
import { HOSTED_SERVICE_PATH } from "../service-paths.js";
import { HOSTED_API_ERROR } from "../service-wire.js";
import { bodyCap, declaredProcedure, exactInput, refuses } from "./base.js";

const PUT_BODY_BYTES = 1_024;

export const chiefOfStaffRoundsContract = {
  read: declaredProcedure
    .errors(refuses(HOSTED_API_ERROR.NOT_FOUND))
    .meta(openapi({ method: HTTP_METHOD.GET, path: HOSTED_SERVICE_PATH.CHIEF_OF_STAFF_ROUNDS }))
    .input(chiefOfStaffRoundsQuerySchema)
    .output(EffectSchema.flip(chiefOfStaffRoundsAnswerSchema)),
  put: declaredProcedure
    .errors(refuses(HOSTED_API_ERROR.NOT_FOUND, HOSTED_API_ERROR.NOT_PERMITTED))
    .meta(bodyCap(PUT_BODY_BYTES))
    .meta(openapi({ method: HTTP_METHOD.PUT, path: HOSTED_SERVICE_PATH.CHIEF_OF_STAFF_ROUNDS }))
    .input(exactInput(chiefOfStaffRoundsPutRequestSchema))
    .output(EffectSchema.flip(chiefOfStaffRoundsAnswerSchema)),
};
