import { Schema as EffectSchema } from "effect";
import { HOSTED_API_ERROR } from "../hosted-api-error.js";
import { HTTP_METHOD } from "../json.js";
import { exactInput } from "../operation/exact-input.js";
import { call, OPERATION_SCOPE, query } from "../operation/operation.js";
import { workspaceIdSchema } from "../tasks/task-wire.js";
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
} from "./billing-wire.js";
import { BILLING_PATH } from "./paths.js";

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

const SINCE = 36;

export const billingOperations = [
  query({
    name: "billing.status",
    scope: OPERATION_SCOPE.WORKSPACE,
    since: SINCE,
    method: HTTP_METHOD.GET,
    path: BILLING_PATH.STATUS,
    input: billingQuerySchema,
    output: billingStatusAnswerSchema,
    refuses: [HOSTED_API_ERROR.NOT_FOUND, HOSTED_API_ERROR.NOT_PERMITTED],
  }),
  query({
    name: "billing.members",
    scope: OPERATION_SCOPE.WORKSPACE,
    since: SINCE,
    method: HTTP_METHOD.GET,
    path: BILLING_PATH.MEMBERS,
    input: billingQuerySchema,
    output: billingMemberUsageAnswerSchema,
    refuses: [HOSTED_API_ERROR.NOT_FOUND],
  }),
  query({
    name: "billing.daily",
    scope: OPERATION_SCOPE.WORKSPACE,
    since: SINCE,
    method: HTTP_METHOD.GET,
    path: BILLING_PATH.DAILY,
    input: billingMonthRequestSchema,
    output: billingDailyUsageAnswerSchema,
    refuses: [HOSTED_API_ERROR.NOT_FOUND],
  }),
  query({
    name: "billing.breakdown",
    scope: OPERATION_SCOPE.WORKSPACE,
    since: SINCE,
    method: HTTP_METHOD.GET,
    path: BILLING_PATH.BREAKDOWN,
    input: billingMonthRequestSchema,
    output: billingBreakdownAnswerSchema,
    refuses: [HOSTED_API_ERROR.NOT_FOUND],
  }),
  query({
    name: "billing.tokens",
    scope: OPERATION_SCOPE.WORKSPACE,
    since: SINCE,
    method: HTTP_METHOD.GET,
    path: BILLING_PATH.TOKENS,
    input: billingRangeRequestSchema,
    output: billingTokensAnswerSchema,
    refuses: [HOSTED_API_ERROR.NOT_FOUND],
  }),
  query({
    name: "billing.activity",
    scope: OPERATION_SCOPE.WORKSPACE,
    since: SINCE,
    method: HTTP_METHOD.GET,
    path: BILLING_PATH.ACTIVITY,
    input: billingActivityRequestSchema,
    output: billingActivityAnswerSchema,
    refuses: [HOSTED_API_ERROR.NOT_FOUND],
  }),
  call({
    name: "billing.setup",
    scope: OPERATION_SCOPE.WORKSPACE,
    since: SINCE,
    method: HTTP_METHOD.POST,
    path: BILLING_PATH.SETUP,
    input: exactInput(billingSessionRequestSchema),
    output: billingSessionAnswerSchema,
    bodyCapBytes: SESSION_BODY_BYTES,
    refuses: SESSION_REFUSALS,
  }),
  call({
    name: "billing.portal",
    scope: OPERATION_SCOPE.WORKSPACE,
    since: SINCE,
    method: HTTP_METHOD.POST,
    path: BILLING_PATH.PORTAL,
    input: exactInput(billingSessionRequestSchema),
    output: billingSessionAnswerSchema,
    bodyCapBytes: SESSION_BODY_BYTES,
    refuses: SESSION_REFUSALS,
  }),
] as const;
