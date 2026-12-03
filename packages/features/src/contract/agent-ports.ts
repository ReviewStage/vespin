import { openapi } from "@orpc/openapi";
import { HTTP_METHOD } from "@repo/wire";
import { Schema as EffectSchema } from "effect";
import {
  listeningPortsAnswerSchema,
  portShareAnswerSchema,
  portShareRequestSchema,
  sharedPortAnswerSchema,
} from "../listening-ports-wire.js";
import { HOSTED_SERVICE_PATH } from "../service-paths.js";
import { HOSTED_API_ERROR } from "../service-wire.js";
import { bodyCap, declaredProcedure, exactBodyInput, refuses } from "./base.js";

const agentParamsSchema = EffectSchema.Struct({ id: EffectSchema.String });

export const AGENT_PORTS_FORWARDING = {
  ON: "on",
  OFF: "off",
} as const;

export type AgentPortsForwarding =
  (typeof AGENT_PORTS_FORWARDING)[keyof typeof AGENT_PORTS_FORWARDING];

const FORWARDER_MAX_CHARS = 64;

const SHARE_PATH = `${HOSTED_SERVICE_PATH.AGENTS}/{id}/ports/share` as const;

const SHARE_BODY_BYTES = 256;

const portsProcedure = declaredProcedure.errors(
  refuses(
    HOSTED_API_ERROR.NOT_FOUND,
    HOSTED_API_ERROR.NOT_PERMITTED,
    HOSTED_API_ERROR.AGENT_RETIRED,
    HOSTED_API_ERROR.SANDBOX_SNAPSHOT_GONE,
    HOSTED_API_ERROR.UPSTREAM_ERROR,
  ),
);

export const agentPortsContract = {
  list: portsProcedure
    .meta(openapi({ method: HTTP_METHOD.GET, path: `${HOSTED_SERVICE_PATH.AGENTS}/{id}/ports` }))
    .input(
      EffectSchema.Struct({
        ...agentParamsSchema.fields,
        forwarding: EffectSchema.optionalKey(
          EffectSchema.Literals(Object.values(AGENT_PORTS_FORWARDING)),
        ),
        forwarder: EffectSchema.optionalKey(
          EffectSchema.NonEmptyString.check(EffectSchema.isMaxLength(FORWARDER_MAX_CHARS)),
        ),
      }),
    )
    .output(EffectSchema.flip(listeningPortsAnswerSchema)),
  share: portsProcedure
    .errors(refuses(HOSTED_API_ERROR.SANDBOX_STOPPED))
    .meta(bodyCap(SHARE_BODY_BYTES))
    .meta(openapi({ method: HTTP_METHOD.PUT, path: SHARE_PATH, inputStructure: "detailed" }))
    .input(exactBodyInput(agentParamsSchema, portShareRequestSchema))
    .output(EffectSchema.flip(portShareAnswerSchema)),
  unshare: portsProcedure
    .meta(openapi({ method: HTTP_METHOD.DELETE, path: SHARE_PATH }))
    .input(agentParamsSchema)
    .output(EffectSchema.flip(sharedPortAnswerSchema)),
  shared: portsProcedure
    .meta(openapi({ method: HTTP_METHOD.GET, path: SHARE_PATH }))
    .input(agentParamsSchema)
    .output(EffectSchema.flip(sharedPortAnswerSchema)),
};
