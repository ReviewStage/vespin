import { openapi } from "@orpc/openapi";
import { HTTP_METHOD } from "@repo/wire";
import { Schema as EffectSchema } from "effect";
import { HOSTED_SERVICE_PATH } from "../service-paths.js";
import { HOSTED_API_ERROR } from "../service-wire.js";
import {
  VOICE_BOUNDS,
  voiceSessionAnswerSchema,
  voiceSessionRequestSchema,
} from "../voice-wire.js";
import { bodyCap, declaredProcedure, exactInput, refuses } from "./base.js";

const SESSION_BODY_BYTES = 6 * VOICE_BOUNDS.MAX_SDP_CHARS + 1_024;

export const voiceContract = {
  open: declaredProcedure
    .errors(
      refuses(
        HOSTED_API_ERROR.OPENAI_KEY_MISSING,
        HOSTED_API_ERROR.NOT_FOUND,
        HOSTED_API_ERROR.NOT_PERMITTED,
        HOSTED_API_ERROR.AGENT_RETIRED,
        HOSTED_API_ERROR.AGENT_CREDENTIAL_MISSING,
      ),
    )
    .meta(bodyCap(SESSION_BODY_BYTES))
    .meta(openapi({ method: HTTP_METHOD.POST, path: HOSTED_SERVICE_PATH.VOICE_SESSION }))
    .input(exactInput(voiceSessionRequestSchema))
    .output(EffectSchema.flip(voiceSessionAnswerSchema)),
};
