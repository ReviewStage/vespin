import {
  addSound,
  chooseSound,
  readSoundClip,
  removeSound,
  renameSound,
} from "@repo/database/models/account-sounds";
import { SOUND_CLIP_QUERY, soundClipOfDataUrl } from "@repo/features/sound-clip-wire";
import { Effect, Option } from "effect";
import { Base64 } from "effect/encoding";
import {
  HOSTED_REFUSAL,
  hostedStoreOrUnavailable,
  type UserIdResolver,
} from "../http/http-effect.js";
import { accountMiddleware, hosted } from "../orpc/base.js";

export interface SoundsProcedureSeams {
  resolveUserId: UserIdResolver;
}

const GONE = { sound: null } as const;

export function soundsProcedures(seams: SoundsProcedureSeams) {
  const signedIn = hosted.account.use(accountMiddleware(seams.resolveUserId));

  return {
    sound: signedIn.sound.effect(function* ({ context, input }) {
      const kept = yield* hostedStoreOrUnavailable(
        readSoundClip(context.userId, input[SOUND_CLIP_QUERY.ID]),
      );

      return {
        clip: Option.match(kept, {
          onNone: () => null,
          onSome: ({ contentType, bytes, sha256 }) => ({
            contentType,
            base64: Base64.encode(bytes),
            sha256,
          }),
        }),
      };
    }),

    addSound: signedIn.addSound.effect(function* ({ context, input }) {
      const clip = soundClipOfDataUrl(input.clip);

      if (clip === undefined) return yield* Effect.fail(HOSTED_REFUSAL.INVALID_REQUEST);

      const sound = yield* hostedStoreOrUnavailable(
        addSound(context.userId, input.name, clip, input.slot),
      );

      return { sound };
    }),

    renameSound: signedIn.renameSound.effect(function* ({ context, input }) {
      const renamed = yield* hostedStoreOrUnavailable(
        renameSound(context.userId, input.id, input.name),
      );

      return Option.match(renamed, {
        onNone: () => GONE,
        onSome: ({ sound, txid }) => ({ sound, txid }),
      });
    }),

    removeSound: signedIn.removeSound.effect(function* ({ context, input }) {
      yield* hostedStoreOrUnavailable(
        removeSound(context.userId, input.query[SOUND_CLIP_QUERY.ID]),
      );

      return GONE;
    }),

    chooseSound: signedIn.chooseSound.effect(function* ({ context, input }) {
      const chosen = yield* hostedStoreOrUnavailable(
        chooseSound(context.userId, input.slot, input.id),
      );

      return { slot: input.slot, ...chosen };
    }),
  };
}
