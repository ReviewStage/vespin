import { openapi } from "@orpc/openapi";
import { HTTP_METHOD } from "@repo/wire";
import { Schema as EffectSchema } from "effect";
import {
  BILLING_QUERY,
  billingActivityAnswerSchema,
  billingActivityRequestSchema,
  billingBreakdownAnswerSchema,
  billingDailyUsageAnswerSchema,
  billingMemberUsageAnswerSchema,
  billingMonthRequestSchema,
  billingRangeRequestSchema,
  billingSessionAnswerSchema,
  billingSessionRequestSchema,
  billingStatusAnswerSchema,
  billingTokensAnswerSchema,
} from "../billing-wire.js";
import { HOSTED_SERVICE_PATH } from "../service-paths.js";
import { HOSTED_API_ERROR } from "../service-wire.js";
import { workspaceIdSchema } from "../task-wire.js";
import { bodyCap, declaredProcedure, exactInput, refuses } from "./base.js";

const SESSION_BODY_BYTES = 1_024;

const billingQuerySchema = EffectSchema.Struct({
  [BILLING_QUERY.WORKSPACE_ID]: workspaceIdSchema,
});

const SESSION_REFUSALS = [
  HOSTED_API_ERROR.NOT_FOUND,
  HOSTED_API_ERROR.NOT_PERMITTED,
  HOSTED_API_ERROR.UNAVAILABLE,
  HOSTED_API_ERROR.UPSTREAM_ERROR,
] as const;

export const billingContract = {
  status: declaredProcedure
    .errors(refuses(HOSTED_API_ERROR.NOT_FOUND, HOSTED_API_ERROR.NOT_PERMITTED))
    .meta(openapi({ method: HTTP_METHOD.GET, path: HOSTED_SERVICE_PATH.BILLING_STATUS }))
    .input(billingQuerySchema)
    .output(EffectSchema.flip(billingStatusAnswerSchema)),
  members: declaredProcedure
    .errors(refuses(HOSTED_API_ERROR.NOT_FOUND))
    .meta(openapi({ method: HTTP_METHOD.GET, path: HOSTED_SERVICE_PATH.BILLING_MEMBERS }))
    .input(billingQuerySchema)
    .output(EffectSchema.flip(billingMemberUsageAnswerSchema)),
  daily: declaredProcedure
    .errors(refuses(HOSTED_API_ERROR.NOT_FOUND))
    .meta(openapi({ method: HTTP_METHOD.GET, path: HOSTED_SERVICE_PATH.BILLING_DAILY }))
    .input(billingMonthRequestSchema)
    .output(EffectSchema.flip(billingDailyUsageAnswerSchema)),
  breakdown: declaredProcedure
    .errors(refuses(HOSTED_API_ERROR.NOT_FOUND))
    .meta(openapi({ method: HTTP_METHOD.GET, path: HOSTED_SERVICE_PATH.BILLING_BREAKDOWN }))
    .input(billingMonthRequestSchema)
    .output(EffectSchema.flip(billingBreakdownAnswerSchema)),
  tokens: declaredProcedure
    .errors(refuses(HOSTED_API_ERROR.NOT_FOUND))
    .meta(openapi({ method: HTTP_METHOD.GET, path: HOSTED_SERVICE_PATH.BILLING_TOKENS }))
    .input(billingRangeRequestSchema)
    .output(EffectSchema.flip(billingTokensAnswerSchema)),
  activity: declaredProcedure
    .errors(refuses(HOSTED_API_ERROR.NOT_FOUND))
    .meta(openapi({ method: HTTP_METHOD.GET, path: HOSTED_SERVICE_PATH.BILLING_ACTIVITY }))
    .input(billingActivityRequestSchema)
    .output(EffectSchema.flip(billingActivityAnswerSchema)),
  setup: declaredProcedure
    .errors(refuses(...SESSION_REFUSALS))
    .meta(bodyCap(SESSION_BODY_BYTES))
    .meta(openapi({ method: HTTP_METHOD.POST, path: HOSTED_SERVICE_PATH.BILLING_SETUP }))
    .input(exactInput(billingSessionRequestSchema))
    .output(EffectSchema.flip(billingSessionAnswerSchema)),
  portal: declaredProcedure
    .errors(refuses(...SESSION_REFUSALS))
    .meta(bodyCap(SESSION_BODY_BYTES))
    .meta(openapi({ method: HTTP_METHOD.POST, path: HOSTED_SERVICE_PATH.BILLING_PORTAL }))
    .input(exactInput(billingSessionRequestSchema))
    .output(EffectSchema.flip(billingSessionAnswerSchema)),
};
