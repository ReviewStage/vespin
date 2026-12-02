import { spendDictationMeter } from "@repo/database/models/quota";
import { base64Bytes } from "@repo/features/agent-wire";
import { DICTATION_AUDIO, DICTATION_BOUNDS } from "@repo/features/dictation-wire";
import { Clock, Effect } from "effect";
import { openAiKeyMiddleware } from "../accounts/openai-key-middleware.js";
import { dictationDurationOf, recordServerEvent, SERVER_EVENT } from "../events/server-events.js";
import { HOSTED_REFUSAL, type UserIdResolver } from "../http/http-effect.js";
import { logStoreFailure } from "../http/store-failure.js";
import { accountMiddleware, hosted } from "../orpc/base.js";
import { transcribeClip } from "./transcription.js";

const MS_PER_SECOND = 1_000;

export interface DictationProcedureSeams {
  resolveUserId: UserIdResolver;
}

function clipBytes(base64: string): Uint8Array<ArrayBuffer> {
  return Uint8Array.from(Buffer.from(base64, "base64"));
}

export function dictationProcedures(seams: DictationProcedureSeams) {
  const dictation = hosted.dictation
    .use(accountMiddleware(seams.resolveUserId))
    .use(openAiKeyMiddleware);

  return {
    transcribe: dictation.transcribe.effect(function* ({ input, context }) {
      const { audio, audioType = DICTATION_AUDIO.WEBM, durationMs, keywords } = input;

      if (
        durationMs > DICTATION_BOUNDS.MAX_DURATION_MS ||
        base64Bytes(audio) > DICTATION_BOUNDS.MAX_AUDIO_BYTES
      ) {
        return yield* Effect.fail(HOSTED_REFUSAL.REQUEST_TOO_LARGE);
      }

      const transcribed = yield* transcribeClip({
        key: context.openAiKey,
        audio: clipBytes(audio),
        audioType,
        keywords,
      }).pipe(
        Effect.tapError((failed) =>
          Effect.logWarning(`The transcription failed with status ${failed.status ?? "none"}`),
        ),
        Effect.mapError(() => HOSTED_REFUSAL.UNAVAILABLE),
      );

      const seconds = transcribed.billedSeconds ?? durationMs / MS_PER_SECOND;
      const now = yield* Clock.currentTimeMillis;
      yield* spendDictationMeter({ userId: context.userId, seconds, now }).pipe(
        Effect.catch(logStoreFailure),
      );
      yield* recordServerEvent(
        SERVER_EVENT.DICTATION_USE,
        { userId: context.userId },
        { duration: dictationDurationOf(durationMs) },
      );

      return { text: transcribed.text };
    }),
  };
}
