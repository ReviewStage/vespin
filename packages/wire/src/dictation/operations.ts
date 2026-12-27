import { base64Chars } from "../agents/agent-attachments.js";
import { HTTP_METHOD } from "../json.js";
import { exactInput } from "../operation/exact-input.js";
import { call, OPERATION_SCOPE } from "../operation/operation.js";
import {
  DICTATION_BOUNDS,
  dictationAnswerSchema,
  dictationRequestSchema,
} from "./dictation-wire.js";

const ENVELOPE_BYTES = 64 * 1_024;

const BODY_BYTES = base64Chars(DICTATION_BOUNDS.MAX_AUDIO_BYTES) + ENVELOPE_BYTES;

const SINCE = 36;

export const dictationOperations = [
  call({
    name: "dictation.transcribe",
    scope: OPERATION_SCOPE.ACCOUNT,
    since: SINCE,
    method: HTTP_METHOD.POST,
    path: "/api/dictation",
    input: exactInput(dictationRequestSchema),
    output: dictationAnswerSchema,
    bodyCapBytes: BODY_BYTES,
  }),
] as const;
