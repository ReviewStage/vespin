/**
 * custom-mcp-view.ts -- a member's own MCP servers (`custom-mcp-wire.ts`) as the window's acts ask and answer them.
 *
 * Each answer is the procedure's own, or the failure its call ended in, so
 * Settings says why a list could not be read, and an add's reasons it saved
 * nothing travel inside its answer as the service gave them. An OAuth
 * server's sign-in address never reaches the window: the host opens it in
 * the browser, as an integration's Connect does, and the window hears only
 * that it was opened, or that the browser could not be (`NOT_OPENED`).
 */

import { Schema as EffectSchema } from "effect";
import { customMcpServersContract } from "./contract/custom-mcp-servers.js";
import {
  customMcpAddAnswerSchema,
  customMcpAddRequestSchema,
  customMcpDeleteRequestSchema,
  customMcpServersAnswerSchema,
  customMcpSignInAnswerSchema,
  customMcpSignInRequestSchema,
} from "./custom-mcp-wire.js";
import { failureFactsSchema } from "./failure-facts.js";
import { answerView, failureSetOf } from "./hosted-failure.js";

export const CUSTOM_MCP_CALL_FAILURE = {
  ...failureSetOf(customMcpServersContract),
  /** The server's sign-in could not be opened in the browser; an OAuth server added stands waiting on it. */
  NOT_OPENED: "not-opened",
} as const;

const failedViewSchema = EffectSchema.Struct({
  failure: EffectSchema.Literals(Object.values(CUSTOM_MCP_CALL_FAILURE)),
  cause: EffectSchema.optionalKey(failureFactsSchema),
});

/** The member's servers, or why they could not be read. */
export const customMcpServersViewSchema = answerView(customMcpServersContract.list);

export type CustomMcpServersView = typeof customMcpServersViewSchema.Type;

/** A server added, an OAuth one's sign-in already opened in the browser; why nothing was; or the failure the add ended in. */
export const customMcpAddViewSchema = EffectSchema.Union([
  EffectSchema.Struct({
    added: EffectSchema.Literal(true),
    servers: customMcpServersAnswerSchema.fields.servers,
  }),
  customMcpAddAnswerSchema.members[1],
  failedViewSchema,
]);

export type CustomMcpAddView = typeof customMcpAddViewSchema.Type;

export const customMcpAddParamsSchema = customMcpAddRequestSchema;

export type CustomMcpAddParams = typeof customMcpAddParamsSchema.Type;

export const customMcpRemoveParamsSchema = customMcpDeleteRequestSchema;

export type CustomMcpRemoveParams = typeof customMcpRemoveParamsSchema.Type;

export const customMcpSignInParamsSchema = customMcpSignInRequestSchema;

export type CustomMcpSignInParams = typeof customMcpSignInParamsSchema.Type;

/** A sign-in opened in the browser, why none could begin, or the failure it ended in. */
export const customMcpSignInViewSchema = EffectSchema.Union([
  EffectSchema.Struct({ started: EffectSchema.Literal(true) }),
  customMcpSignInAnswerSchema.members[1],
  failedViewSchema,
]);
