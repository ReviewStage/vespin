import { openapi } from "@orpc/openapi";
import { HTTP_METHOD } from "@repo/wire";
import { Schema as EffectSchema } from "effect";
import {
  agentBrowserTabAddressRequestSchema,
  agentBrowserTabAnswerSchema,
  agentBrowserTabOpenRequestSchema,
  agentBrowserTabsAnswerSchema,
} from "../agent-browser-tab-wire.js";
import { HOSTED_SERVICE_PATH } from "../service-paths.js";
import { HOSTED_API_ERROR } from "../service-wire.js";
import { bodyCap, declaredProcedure, exactBodyInput, refuses } from "./base.js";

const TABS_PATH = `${HOSTED_SERVICE_PATH.TASKS}/{id}/browser-tabs` as const;

const DRIVER_PATH = `${TABS_PATH}/{tab}/driver` as const;

const AGENT_TABS_PATH = `${HOSTED_SERVICE_PATH.AGENTS}/{id}/browser-tabs` as const;

const AGENT_DRIVER_PATH = `${AGENT_TABS_PATH}/{tab}/driver` as const;

const OPEN_BODY_BYTES = 2_048 * 6 + 1_024;

const OPEN_REFUSALS = [
  HOSTED_API_ERROR.NOT_FOUND,
  HOSTED_API_ERROR.NOT_PERMITTED,
  HOSTED_API_ERROR.AGENT_NOT_READY,
  HOSTED_API_ERROR.AGENT_RETIRED,
  HOSTED_API_ERROR.UPSTREAM_ERROR,
] as const;

const holderParamsSchema = EffectSchema.Struct({ id: EffectSchema.String });

const tabParamsSchema = EffectSchema.Struct({ id: EffectSchema.String, tab: EffectSchema.String });

export const agentBrowserTabsContract = {
  list: declaredProcedure
    .errors(refuses(HOSTED_API_ERROR.NOT_FOUND))
    .meta(openapi({ method: HTTP_METHOD.GET, path: TABS_PATH }))
    .input(holderParamsSchema)
    .output(EffectSchema.flip(agentBrowserTabsAnswerSchema)),
  agentList: declaredProcedure
    .errors(refuses(HOSTED_API_ERROR.NOT_FOUND))
    .meta(openapi({ method: HTTP_METHOD.GET, path: AGENT_TABS_PATH }))
    .input(holderParamsSchema)
    .output(EffectSchema.flip(agentBrowserTabsAnswerSchema)),
  agentOpen: declaredProcedure
    .errors(refuses(...OPEN_REFUSALS))
    .meta(bodyCap(OPEN_BODY_BYTES))
    .meta(openapi({ method: HTTP_METHOD.POST, path: AGENT_TABS_PATH, inputStructure: "detailed" }))
    .input(exactBodyInput(holderParamsSchema, agentBrowserTabAddressRequestSchema))
    .output(EffectSchema.flip(agentBrowserTabAnswerSchema)),
  open: declaredProcedure
    .errors(refuses(...OPEN_REFUSALS))
    .meta(bodyCap(OPEN_BODY_BYTES))
    .meta(openapi({ method: HTTP_METHOD.POST, path: TABS_PATH, inputStructure: "detailed" }))
    .input(exactBodyInput(holderParamsSchema, agentBrowserTabOpenRequestSchema))
    .output(EffectSchema.flip(agentBrowserTabAnswerSchema)),
  agentTakeOver: declaredProcedure
    .errors(refuses(HOSTED_API_ERROR.NOT_FOUND, HOSTED_API_ERROR.NOT_PERMITTED))
    .meta(openapi({ method: HTTP_METHOD.POST, path: AGENT_DRIVER_PATH }))
    .input(tabParamsSchema)
    .output(EffectSchema.flip(agentBrowserTabAnswerSchema)),
  agentHandBack: declaredProcedure
    .errors(refuses(HOSTED_API_ERROR.NOT_FOUND))
    .meta(openapi({ method: HTTP_METHOD.DELETE, path: AGENT_DRIVER_PATH }))
    .input(tabParamsSchema)
    .output(EffectSchema.flip(agentBrowserTabAnswerSchema)),
  takeOver: declaredProcedure
    .errors(refuses(HOSTED_API_ERROR.NOT_FOUND, HOSTED_API_ERROR.NOT_PERMITTED))
    .meta(openapi({ method: HTTP_METHOD.POST, path: DRIVER_PATH }))
    .input(tabParamsSchema)
    .output(EffectSchema.flip(agentBrowserTabAnswerSchema)),
  handBack: declaredProcedure
    .errors(refuses(HOSTED_API_ERROR.NOT_FOUND))
    .meta(openapi({ method: HTTP_METHOD.DELETE, path: DRIVER_PATH }))
    .input(tabParamsSchema)
    .output(EffectSchema.flip(agentBrowserTabAnswerSchema)),
};
