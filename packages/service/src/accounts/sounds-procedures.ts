import {
  addSound,
  chooseSound,
  readSoundClip,
  removeSound,
  renameSound,
} from "@repo/database/models/account-sounds";
import { hostedOperations } from "@repo/features/contract";
import { SOUND_CLIP_QUERY, soundClipOfDataUrl } from "@repo/features/sound-clip-wire";
import { Effect, Option } from "effect";
import { Base64 } from "effect/encoding";
import {
  HOSTED_REFUSAL,
  hostedStoreOrUnavailable,
  type UserIdResolver,
} from "../http/http-effect.js";
import { accountMiddleware, hostedPart } from "../orpc/base.js";
import { handle } from "../orpc/handle.js";

export interface SoundsProcedureSeams {
  resolveUserId: UserIdResolver;
}

const GONE = { sound: null } as const;

export function soundsProcedures(seams: SoundsProcedureSeams) {
  const signedIn = hostedPart.use(accountMiddleware(seams.resolveUserId));

  return signedIn.router({
    sound: handle(hostedOperations["account.sound"], function* ({ input, db }) {
      const kept = yield* hostedStoreOrUnavailable(readSoundClip(db, input[SOUND_CLIP_QUERY.ID]));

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

    addSound: handle(hostedOperations["account.addSound"], function* ({ input, db }) {
      const clip = soundClipOfDataUrl(input.clip);

      if (clip === undefined) return yield* Effect.fail(HOSTED_REFUSAL.INVALID_REQUEST);

      const sound = yield* hostedStoreOrUnavailable(addSound(db, input.name, clip, input.slot));

      return { sound };
    }),

    renameSound: handle(hostedOperations["account.renameSound"], function* ({ input, db }) {
      const renamed = yield* hostedStoreOrUnavailable(renameSound(db, input.id, input.name));

      return Option.match(renamed, {
        onNone: () => GONE,
        onSome: ({ sound, txid }) => ({ sound, txid }),
      });
    }),

    removeSound: handle(hostedOperations["account.removeSound"], function* ({ input, db }) {
      yield* hostedStoreOrUnavailable(removeSound(db, input.query[SOUND_CLIP_QUERY.ID]));

      return GONE;
    }),

    chooseSound: handle(hostedOperations["account.chooseSound"], function* ({ input, db }) {
      const chosen = yield* hostedStoreOrUnavailable(chooseSound(db, input.slot, input.id));

      return { slot: input.slot, ...chosen };
    }),
  });
}
