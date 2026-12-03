import {
  type Sound,
  type SoundClip,
  type SoundClipSlot,
  soundClipSlotSchema,
  soundClipTypeSchema,
} from "@repo/features/sound-clip-wire";
import { sha256Hex } from "@repo/wire";
import { and, eq } from "drizzle-orm";
import { DateTime, Effect, Option, Schema } from "effect";
import { SqlClient, SqlSchema } from "effect/sql";
import { Database, type DatabaseServices, type StoreFailure } from "../core/query.js";
import { CURRENT_TXID, TXID_RETURNING, TxidRowSchema } from "../core/txid.js";
import { accountSound, accountSoundChoice } from "../schemas/account-sound.js";

type SoundEffect<A> = Effect.Effect<A, StoreFailure, DatabaseServices>;

export interface KeptSoundClip extends SoundClip {
  readonly sha256: string;
}

export interface RenamedSound {
  readonly sound: Sound;
  readonly txid: string;
}

export interface ChosenSound {
  readonly id: string | null;
  readonly txid?: string;
}

const SoundKeySchema = Schema.Struct({ userId: Schema.String, id: Schema.String });

function owned({ userId, id }: typeof SoundKeySchema.Type) {
  return and(eq(accountSound.userId, userId), eq(accountSound.id, id));
}

const SoundRowSchema = Schema.Struct({
  id: Schema.String,
  name: Schema.String,
  sha256: Schema.String,
});

const SOUND_COLUMNS = { id: accountSound.id, name: accountSound.name, sha256: accountSound.sha256 };

const insertSound = SqlSchema.findOne({
  Request: Schema.Struct({
    userId: Schema.String,
    name: Schema.String,
    contentType: soundClipTypeSchema,
    sha256: Schema.String,
    bytes: Schema.Uint8Array,
    now: Schema.Date,
  }),
  Result: SoundRowSchema,
  execute: ({ userId, name, contentType, sha256, bytes, now }) =>
    Database.use((db) =>
      db
        .insert(accountSound)
        .values({
          userId,
          name,
          contentType,
          sha256,
          byteCount: bytes.length,
          bytes,
          createdAt: now,
        })
        .returning(SOUND_COLUMNS),
    ),
});

const upsertChoice = SqlSchema.findOne({
  Request: Schema.Struct({
    userId: Schema.String,
    slot: soundClipSlotSchema,
    soundId: Schema.String,
  }),
  Result: TxidRowSchema,
  execute: ({ userId, slot, soundId }) =>
    Database.use((db) =>
      db
        .insert(accountSoundChoice)
        .values({ userId, slot, soundId })
        .onConflictDoUpdate({
          target: [accountSoundChoice.userId, accountSoundChoice.slot],
          set: { soundId },
        })
        .returning(TXID_RETURNING),
    ),
});

const deleteChoice = SqlSchema.findOneOption({
  Request: Schema.Struct({ userId: Schema.String, slot: soundClipSlotSchema }),
  Result: TxidRowSchema,
  execute: ({ userId, slot }) =>
    Database.use((db) =>
      db
        .delete(accountSoundChoice)
        .where(and(eq(accountSoundChoice.userId, userId), eq(accountSoundChoice.slot, slot)))
        .returning(TXID_RETURNING),
    ),
});

const findChoice = SqlSchema.findOneOption({
  Request: Schema.Struct({ userId: Schema.String, slot: soundClipSlotSchema }),
  Result: Schema.Struct({ soundId: Schema.String }),
  execute: ({ userId, slot }) =>
    Database.use((db) =>
      db
        .select({ soundId: accountSoundChoice.soundId })
        .from(accountSoundChoice)
        .where(and(eq(accountSoundChoice.userId, userId), eq(accountSoundChoice.slot, slot))),
    ),
});

const renameRow = SqlSchema.findOneOption({
  Request: Schema.Struct({ ...SoundKeySchema.fields, name: Schema.String }),
  Result: Schema.Struct({ ...SoundRowSchema.fields, txid: Schema.String }),
  execute: ({ name, ...key }) =>
    Database.use((db) =>
      db
        .update(accountSound)
        .set({ name })
        .where(owned(key))
        .returning({ ...SOUND_COLUMNS, txid: CURRENT_TXID }),
    ),
});

const deleteSound = SqlSchema.void({
  Request: SoundKeySchema,
  execute: (key) => Database.use((db) => db.delete(accountSound).where(owned(key))),
});

const findSound = SqlSchema.findOneOption({
  Request: SoundKeySchema,
  Result: SoundRowSchema,
  execute: (key) =>
    Database.use((db) => db.select(SOUND_COLUMNS).from(accountSound).where(owned(key))),
});

const findClip = SqlSchema.findOneOption({
  Request: SoundKeySchema,
  Result: Schema.Struct({
    contentType: soundClipTypeSchema,
    sha256: Schema.String,
    bytes: Schema.Uint8Array,
  }),
  execute: (key) =>
    Database.use((db) =>
      db
        .select({
          contentType: accountSound.contentType,
          sha256: accountSound.sha256,
          bytes: accountSound.bytes,
        })
        .from(accountSound)
        .where(owned(key)),
    ),
});

export function addSound(
  userId: string,
  name: string,
  clip: SoundClip,
  slot?: SoundClipSlot,
): SoundEffect<Sound> {
  return Effect.flatMap(SqlClient.SqlClient, (client) =>
    client.withTransaction(
      Effect.gen(function* () {
        const now = yield* DateTime.nowAsDate;
        const sha256 = sha256Hex(clip.bytes);

        const sound = yield* insertSound({
          userId,
          name,
          contentType: clip.contentType,
          sha256,
          bytes: clip.bytes,
          now,
        }).pipe(Effect.catchTag("NoSuchElementError", Effect.die));

        if (slot !== undefined) {
          yield* upsertChoice({ userId, slot, soundId: sound.id }).pipe(
            Effect.catchTag("NoSuchElementError", Effect.die),
          );
        }

        return sound;
      }),
    ),
  );
}

export function renameSound(
  userId: string,
  id: string,
  name: string,
): SoundEffect<Option.Option<RenamedSound>> {
  return Effect.map(
    renameRow({ userId, id, name }),
    Option.map(({ txid, ...sound }) => ({ sound, txid })),
  );
}

export function removeSound(userId: string, id: string): SoundEffect<void> {
  return deleteSound({ userId, id });
}

export function readSoundClip(
  userId: string,
  id: string,
): SoundEffect<Option.Option<KeptSoundClip>> {
  return findClip({ userId, id });
}

export function chooseSound(
  userId: string,
  slot: SoundClipSlot,
  id: string | null,
): SoundEffect<ChosenSound> {
  return Effect.flatMap(SqlClient.SqlClient, (client) =>
    client.withTransaction(
      Effect.gen(function* () {
        if (id === null) {
          const deleted = yield* deleteChoice({ userId, slot });

          return Option.match(deleted, {
            onNone: () => ({ id: null }),
            onSome: ({ txid }) => ({ id: null, txid }),
          });
        }

        const sound = yield* findSound({ userId, id });

        if (Option.isNone(sound)) {
          const standing = yield* findChoice({ userId, slot });

          return {
            id: Option.match(standing, { onNone: () => null, onSome: (choice) => choice.soundId }),
          };
        }

        const { txid } = yield* upsertChoice({ userId, slot, soundId: id }).pipe(
          Effect.catchTag("NoSuchElementError", Effect.die),
        );

        return { id, txid };
      }),
    ),
  );
}
