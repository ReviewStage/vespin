import { spendDictationMeter } from "@repo/database/models/quota";
import { base64Bytes } from "@repo/features/agent-wire";
import { hostedOperations } from "@repo/features/contract";
import { DICTATION_AUDIO, DICTATION_BOUNDS } from "@repo/features/dictation-wire";
import { Cause, Clock, Effect, ErrorReporter, Option } from "effect";
import { dictationDurationOf, recordServerEvent, SERVER_EVENT } from "../events/server-events.js";
import { HOSTED_HTTP_STATUS } from "../http/http.js";
import { HOSTED_REFUSAL, type UserIdResolver } from "../http/http-effect.js";
import { logStoreFailure } from "../http/store-failure.js";
import { accountMiddleware, hosted } from "../orpc/base.js";
import { handle } from "../orpc/handle.js";
import { vespinDictationKey } from "../voice/voice-key.js";
import { type TranscriptionFailed, transcribeClip } from "./transcription.js";

const MS_PER_SECOND = 1_000;

export interface DictationProcedureSeams {
  resolveUserId: UserIdResolver;
}

function isIncident(status: number | undefined): boolean {
  return (
    status === HOSTED_HTTP_STATUS.UNAUTHORIZED ||
    status === HOSTED_HTTP_STATUS.FORBIDDEN ||
    (status !== undefined && status >= HOSTED_HTTP_STATUS.INTERNAL_ERROR)
  );
}

function logTranscriptionFailure(failed: TranscriptionFailed): Effect.Effect<void> {
  const said = `The transcription failed with status ${failed.status ?? "none"}`;

  if (!isIncident(failed.status)) return Effect.logWarning(said);

  return Effect.andThen(Effect.logError(said), ErrorReporter.report(Cause.fail(failed)));
}

function clipBytes(base64: string): Uint8Array<ArrayBuffer> {
  return Uint8Array.from(Buffer.from(base64, "base64"));
}

export function dictationProcedures(seams: DictationProcedureSeams) {
  const dictation = hosted.dictation.use(accountMiddleware(seams.resolveUserId));

  return dictation.router({
    transcribe: handle(hostedOperations["dictation.transcribe"], function* ({ input, userId, db }) {
      const { audio, audioType = DICTATION_AUDIO.WEBM, durationMs, keywords } = input;

      if (
        durationMs > DICTATION_BOUNDS.MAX_DURATION_MS ||
        base64Bytes(audio) > DICTATION_BOUNDS.MAX_AUDIO_BYTES
      ) {
        return yield* Effect.fail(HOSTED_REFUSAL.REQUEST_TOO_LARGE);
      }

      const key = yield* vespinDictationKey;

      if (Option.isNone(key)) {
        yield* Effect.logWarning(
          "a dictation was refused: neither DICTATION_OPENAI_API_KEY nor VOICE_OPENAI_API_KEY is set",
        );

        return yield* Effect.fail(HOSTED_REFUSAL.UNAVAILABLE);
      }

      const transcribed = yield* transcribeClip({
        key: key.value,
        audio: clipBytes(audio),
        audioType,
        keywords,
      }).pipe(
        Effect.tapError(logTranscriptionFailure),
        Effect.mapError(() => HOSTED_REFUSAL.UNAVAILABLE),
      );

      const seconds = Math.ceil(transcribed.billedSeconds ?? durationMs / MS_PER_SECOND);
      const now = yield* Clock.currentTimeMillis;
      yield* spendDictationMeter(db, { seconds, now }).pipe(Effect.catch(logStoreFailure));
      yield* recordServerEvent(
        SERVER_EVENT.DICTATION_USE,
        { userId },
        { duration: dictationDurationOf(durationMs) },
      );

      return { text: transcribed.text };
    }),
  });
}
