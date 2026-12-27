import { Schema as EffectSchema } from "effect";
import { operationsContract } from "./contract/operations.js";
import {
  customMcpAddAnswerSchema,
  customMcpAddRequestSchema,
  customMcpDeleteRequestSchema,
  customMcpListRequestSchema,
  customMcpServersAnswerSchema,
  customMcpSignInAnswerSchema,
  customMcpSignInRequestSchema,
  customMcpUpdateAnswerSchema,
  customMcpUpdateRequestSchema,
} from "./custom-mcp-wire.js";
import { failureFactsSchema } from "./failure-facts.js";
import { answerView, failureSetOf } from "./hosted-failure.js";

export const CUSTOM_MCP_CALL_FAILURE = {
  ...failureSetOf(operationsContract.customMcpServers),
  NOT_OPENED: "not-opened",
} as const;

const failedViewSchema = EffectSchema.Struct({
  failure: EffectSchema.Literals(Object.values(CUSTOM_MCP_CALL_FAILURE)),
  cause: EffectSchema.optionalKey(failureFactsSchema),
});

export type CustomMcpFailedView = typeof failedViewSchema.Type;

export const customMcpServersViewSchema = answerView(operationsContract.customMcpServers.list);

export type CustomMcpServersView = typeof customMcpServersViewSchema.Type;

export const customMcpAddViewSchema = EffectSchema.Union([
  EffectSchema.Struct({
    added: EffectSchema.Literal(true),
    servers: customMcpServersAnswerSchema.fields.servers,
  }),
  customMcpAddAnswerSchema.members[1],
  failedViewSchema,
]);

export type CustomMcpAddView = typeof customMcpAddViewSchema.Type;

export const customMcpListParamsSchema = customMcpListRequestSchema;

export type CustomMcpListParams = typeof customMcpListParamsSchema.Type;

export const customMcpAddParamsSchema = customMcpAddRequestSchema;

export type CustomMcpAddParams = typeof customMcpAddParamsSchema.Type;

export const customMcpUpdateViewSchema = EffectSchema.Union([
  EffectSchema.Struct({
    updated: EffectSchema.Literal(true),
    servers: customMcpServersAnswerSchema.fields.servers,
  }),
  customMcpUpdateAnswerSchema.members[1],
  failedViewSchema,
]);

export type CustomMcpUpdateView = typeof customMcpUpdateViewSchema.Type;

export const customMcpUpdateParamsSchema = customMcpUpdateRequestSchema;

export type CustomMcpUpdateParams = typeof customMcpUpdateParamsSchema.Type;

export const customMcpRemoveParamsSchema = customMcpDeleteRequestSchema;

export type CustomMcpRemoveParams = typeof customMcpRemoveParamsSchema.Type;

export const customMcpSignInParamsSchema = customMcpSignInRequestSchema;

export type CustomMcpSignInParams = typeof customMcpSignInParamsSchema.Type;

export const customMcpSignInViewSchema = EffectSchema.Union([
  EffectSchema.Struct({ started: EffectSchema.Literal(true) }),
  customMcpSignInAnswerSchema.members[1],
  failedViewSchema,
]);
