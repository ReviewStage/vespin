import { openapi } from "@orpc/openapi";
import { HTTP_METHOD } from "@repo/wire";
import { Schema as EffectSchema } from "effect";
import { HOSTED_SERVICE_PATH } from "../service-paths.js";
import { HOSTED_API_ERROR } from "../service-wire.js";
import { workspaceIdSchema } from "../task-wire.js";
import {
  WORKSPACE_RULE_BOUNDS,
  WORKSPACE_RULE_QUERY,
  workspaceRuleAddRequestSchema,
  workspaceRuleApproveRequestSchema,
  workspaceRuleEditRequestSchema,
  workspaceRuleKeySchema,
  workspaceRulesAnswerSchema,
  workspaceRuleWriteAnswerSchema,
} from "../workspace-rule-wire.js";
import { bodyCap, declaredProcedure, exactInput, refuses } from "./base.js";

const RULE_BODY_BYTES = 6 * WORKSPACE_RULE_BOUNDS.MAX_CHARS + 1_024;

const KEY_BODY_BYTES = 1_024;

export const workspaceRulesContract = {
  list: declaredProcedure
    .errors(refuses(HOSTED_API_ERROR.NOT_FOUND))
    .meta(openapi({ method: HTTP_METHOD.GET, path: HOSTED_SERVICE_PATH.WORKSPACE_RULES }))
    .input(EffectSchema.Struct({ [WORKSPACE_RULE_QUERY.WORKSPACE_ID]: workspaceIdSchema }))
    .output(EffectSchema.flip(workspaceRulesAnswerSchema)),
  add: declaredProcedure
    .errors(refuses(HOSTED_API_ERROR.NOT_FOUND, HOSTED_API_ERROR.WORKSPACE_RULES_FULL))
    .meta(bodyCap(RULE_BODY_BYTES))
    .meta(openapi({ method: HTTP_METHOD.POST, path: HOSTED_SERVICE_PATH.WORKSPACE_RULES }))
    .input(exactInput(workspaceRuleAddRequestSchema))
    .output(EffectSchema.flip(workspaceRuleWriteAnswerSchema)),
  edit: declaredProcedure
    .errors(refuses(HOSTED_API_ERROR.NOT_FOUND))
    .meta(bodyCap(RULE_BODY_BYTES))
    .meta(openapi({ method: HTTP_METHOD.PATCH, path: HOSTED_SERVICE_PATH.WORKSPACE_RULES }))
    .input(exactInput(workspaceRuleEditRequestSchema))
    .output(EffectSchema.flip(workspaceRuleWriteAnswerSchema)),
  delete: declaredProcedure
    .errors(refuses(HOSTED_API_ERROR.NOT_FOUND))
    .meta(
      openapi({
        method: HTTP_METHOD.DELETE,
        path: HOSTED_SERVICE_PATH.WORKSPACE_RULES,
        inputStructure: "detailed",
      }),
    )
    .input(EffectSchema.Struct({ query: workspaceRuleKeySchema }))
    .output(EffectSchema.flip(workspaceRuleWriteAnswerSchema)),
  approve: declaredProcedure
    .errors(refuses(HOSTED_API_ERROR.NOT_FOUND, HOSTED_API_ERROR.WORKSPACE_RULES_FULL))
    .meta(bodyCap(RULE_BODY_BYTES))
    .meta(openapi({ method: HTTP_METHOD.POST, path: HOSTED_SERVICE_PATH.WORKSPACE_RULES_APPROVE }))
    .input(exactInput(workspaceRuleApproveRequestSchema))
    .output(EffectSchema.flip(workspaceRuleWriteAnswerSchema)),
  dismiss: declaredProcedure
    .errors(refuses(HOSTED_API_ERROR.NOT_FOUND))
    .meta(bodyCap(KEY_BODY_BYTES))
    .meta(openapi({ method: HTTP_METHOD.POST, path: HOSTED_SERVICE_PATH.WORKSPACE_RULES_DISMISS }))
    .input(exactInput(workspaceRuleKeySchema))
    .output(EffectSchema.flip(workspaceRuleWriteAnswerSchema)),
};
