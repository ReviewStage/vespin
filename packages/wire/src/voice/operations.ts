import { HOSTED_API_ERROR } from "../hosted-api-error.js";
import { HTTP_METHOD } from "../json.js";
import { exactInput } from "../operation/exact-input.js";
import { call, OPERATION_SCOPE } from "../operation/operation.js";
import { VOICE_BOUNDS, voiceSessionAnswerSchema, voiceSessionRequestSchema } from "./voice-wire.js";

const SESSION_BODY_BYTES = 6 * VOICE_BOUNDS.MAX_SDP_CHARS + 1_024;

const SINCE = 36;

export const voiceOperations = [
  call({
    name: "voice.open",
    scope: OPERATION_SCOPE.AGENT,
    since: SINCE,
    method: HTTP_METHOD.POST,
    path: "/api/voice/session",
    input: exactInput(voiceSessionRequestSchema),
    output: voiceSessionAnswerSchema,
    bodyCapBytes: SESSION_BODY_BYTES,
    refuses: [
      HOSTED_API_ERROR.OPENAI_KEY_MISSING,
      HOSTED_API_ERROR.NOT_FOUND,
      HOSTED_API_ERROR.NOT_PERMITTED,
      HOSTED_API_ERROR.AGENT_RETIRED,
      HOSTED_API_ERROR.AGENT_CREDENTIAL_MISSING,
    ],
  }),
] as const;
