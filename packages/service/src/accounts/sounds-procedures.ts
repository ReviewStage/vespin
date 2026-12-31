import {
  addSound,
  chooseSound,
  readSoundClip,
  removeSound,
  renameSound,
} from "@repo/database/models/account-sounds";
import { hostedOperations } from "@repo/features/contract";
import {
  SOUND_CLIP_QUERY,
  type SoundClip,
  soundClipOfDataUrl,
} from "@repo/features/sound-clip-wire";
import { sha256Hex } from "@repo/wire";
import { Effect, Option } from "effect";
import { Base64 } from "effect/encoding";
import {
  HOSTED_REFUSAL,
  hostedStoreOrUnavailable,
  type UserIdResolver,
} from "../http/http-effect.js";
import { accountMiddleware, hostedPart } from "../orpc/base.js";
import { handle } from "../orpc/handle.js";
import { soundBlobPath } from "../storage/attachment-blob-paths.js";
import { AttachmentUploads, withAttachmentUploads } from "../storage/attachment-uploads.js";
import { BlobStore } from "../storage/blob-store.js";

export interface SoundsProcedureSeams {
  resolveUserId: UserIdResolver;
}

const GONE = { sound: null } as const;

const storedClip = ({ contentType, bytes }: SoundClip) =>
  Effect.gen(function* () {
    const id = crypto.randomUUID();
    const blobKey = soundBlobPath(id);
    yield* (yield* AttachmentUploads).record({ id, keys: [blobKey] });
    yield* (yield* BlobStore).put(blobKey, bytes, contentType);

    return { id, blobKey, contentType, sha256: sha256Hex(bytes), byteCount: bytes.byteLength };
  });

export function soundsProcedures(seams: SoundsProcedureSeams) {
  const signedIn = hostedPart.use(accountMiddleware(seams.resolveUserId));

  return signedIn.router({
    sound: handle(hostedOperations["account.sound"], function* ({ input, db }) {
      const kept = yield* hostedStoreOrUnavailable(readSoundClip(db, input[SOUND_CLIP_QUERY.ID]));

      if (Option.isNone(kept)) return { clip: null };
      const { contentType, sha256, blobKey } = kept.value;
      const bytes = yield* hostedStoreOrUnavailable((yield* BlobStore).get(blobKey));

      return {
        clip: Option.match(bytes, {
          onNone: () => null,
          onSome: (read) => ({ contentType, base64: Base64.encode(read), sha256 }),
        }),
      };
    }),

    addSound: handle(hostedOperations["account.addSound"], function* ({ input, db }) {
      const clip = soundClipOfDataUrl(input.clip);

      if (clip === undefined) return yield* Effect.fail(HOSTED_REFUSAL.INVALID_REQUEST);

      const sound = yield* hostedStoreOrUnavailable(
        withAttachmentUploads(
          Effect.flatMap(storedClip(clip), (stored) =>
            addSound(db, input.name, stored, input.slot),
          ),
        ),
      );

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
