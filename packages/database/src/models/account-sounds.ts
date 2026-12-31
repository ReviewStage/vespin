import {
  type Sound,
  type SoundClipSlot,
  type SoundClipType,
  soundClipSlotSchema,
  soundClipTypeSchema,
} from "@repo/features/sound-clip-wire";
import { and, eq, isNotNull } from "drizzle-orm";
import { DateTime, Effect, Option, Schema } from "effect";
import { SqlSchema } from "effect/sql";
import {
  Database,
  type DatabaseServices,
  inTransaction,
  type StoreFailure,
} from "../core/query.js";
import { findRow, findRowOption } from "../core/rows.js";
import type { MemberDatabase } from "../core/scoped-db.js";
import { CURRENT_TXID, TXID_RETURNING, TxidRowSchema } from "../core/txid.js";
import { accountSound, accountSoundChoice } from "../schemas/account-sound.js";
import { deletingAttachments } from "./attachment-blob-tombstones.js";

type SoundEffect<A> = Effect.Effect<A, StoreFailure, DatabaseServices>;

export interface KeptSoundClip {
  readonly contentType: SoundClipType;
  readonly sha256: string;
  readonly blobKey: string;
}

export interface StoredSoundClip extends KeptSoundClip {
  readonly id: string;
  readonly byteCount: number;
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

const SOUND_COLUMNS = { id: accountSound.id, name: accountSound.name, sha256: accountSound.sha256 };

const insertSound = findRow({
  Request: Schema.Struct({
    ...SoundKeySchema.fields,
    name: Schema.String,
    contentType: soundClipTypeSchema,
    sha256: Schema.String,
    byteCount: Schema.Int,
    blobKey: Schema.String,
    createdAt: Schema.Date,
  }),
  execute: (sound) =>
    Database.use((db) => db.insert(accountSound).values(sound).returning(SOUND_COLUMNS)),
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

const renameRow = findRowOption({
  Request: Schema.Struct({ ...SoundKeySchema.fields, name: Schema.String }),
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

const findSound = findRowOption({
  Request: SoundKeySchema,
  execute: (key) =>
    Database.use((db) => db.select(SOUND_COLUMNS).from(accountSound).where(owned(key))),
});

const findClip = SqlSchema.findOneOption({
  Request: SoundKeySchema,
  Result: Schema.Struct({
    contentType: soundClipTypeSchema,
    sha256: Schema.String,
    blobKey: Schema.String,
  }),
  execute: (key) =>
    Database.use((db) =>
      db
        .select({
          contentType: accountSound.contentType,
          sha256: accountSound.sha256,
          blobKey: accountSound.blobKey,
        })
        .from(accountSound)
        .where(and(owned(key), isNotNull(accountSound.blobKey))),
    ),
});

export function addSound(
  db: MemberDatabase,
  name: string,
  clip: StoredSoundClip,
  slot?: SoundClipSlot,
): SoundEffect<Sound> {
  const { userId } = db;

  return inTransaction(
    Effect.gen(function* () {
      const createdAt = yield* DateTime.nowAsDate;

      const sound = yield* insertSound({ ...clip, userId, name, createdAt }).pipe(
        Effect.catchTag("NoSuchElementError", Effect.die),
      );

      if (slot !== undefined) {
        yield* upsertChoice({ userId, slot, soundId: sound.id }).pipe(
          Effect.catchTag("NoSuchElementError", Effect.die),
        );
      }

      return sound;
    }),
  );
}

export function renameSound(
  db: MemberDatabase,
  id: string,
  name: string,
): SoundEffect<Option.Option<RenamedSound>> {
  return Effect.map(
    renameRow({ userId: db.userId, id, name }),
    Option.map(({ txid, ...sound }) => ({ sound, txid })),
  );
}

export function removeSound(db: MemberDatabase, id: string): SoundEffect<void> {
  return deletingAttachments(deleteSound({ userId: db.userId, id }));
}

export function readSoundClip(
  db: MemberDatabase,
  id: string,
): SoundEffect<Option.Option<KeptSoundClip>> {
  return findClip({ userId: db.userId, id });
}

export function chooseSound(
  db: MemberDatabase,
  slot: SoundClipSlot,
  id: string | null,
): SoundEffect<ChosenSound> {
  const { userId } = db;

  return inTransaction(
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
  );
}
