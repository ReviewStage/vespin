import { openapi } from "@orpc/openapi";
import { HTTP_METHOD } from "@repo/wire";
import { Schema as EffectSchema } from "effect";
import {
  managerMemberAddRequestSchema,
  managerMembersAnswerSchema,
} from "../manager-members-wire.js";
import { HOSTED_SERVICE_PATH } from "../service-paths.js";
import { HOSTED_API_ERROR } from "../service-wire.js";
import { bodyCap, declaredProcedure, exactBodyInput, refuses } from "./base.js";

const MEMBER_BODY_BYTES = 1_024;

const MANAGER = `${HOSTED_SERVICE_PATH.AGENTS}/{id}` as const;
const MEMBERS = `${MANAGER}/members` as const;

const managerParams = EffectSchema.Struct({ id: EffectSchema.String });

const memberParams = EffectSchema.Struct({
  id: EffectSchema.String,
  userId: EffectSchema.String,
});

const answer = EffectSchema.flip(managerMembersAnswerSchema);

export const managerMembersContract = {
  list: declaredProcedure
    .errors(refuses(HOSTED_API_ERROR.NOT_FOUND))
    .meta(openapi({ method: HTTP_METHOD.GET, path: MEMBERS }))
    .input(managerParams)
    .output(answer),
  add: declaredProcedure
    .errors(refuses(HOSTED_API_ERROR.NOT_FOUND))
    .meta(bodyCap(MEMBER_BODY_BYTES))
    .meta(openapi({ method: HTTP_METHOD.POST, path: MEMBERS, inputStructure: "detailed" }))
    .input(exactBodyInput(managerParams, managerMemberAddRequestSchema))
    .output(answer),
  remove: declaredProcedure
    .errors(refuses(HOSTED_API_ERROR.NOT_FOUND, HOSTED_API_ERROR.NOT_PERMITTED))
    .meta(openapi({ method: HTTP_METHOD.DELETE, path: `${MEMBERS}/{userId}` }))
    .input(memberParams)
    .output(answer),
  makePrivate: declaredProcedure
    .errors(refuses(HOSTED_API_ERROR.NOT_FOUND, HOSTED_API_ERROR.NOT_PERMITTED))
    .meta(openapi({ method: HTTP_METHOD.PUT, path: `${MANAGER}/private` }))
    .input(managerParams)
    .output(answer),
};
