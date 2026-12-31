import {
  SOUND_CLIP_BOUNDS,
  SOUND_CLIP_SLOT,
  type SoundClipSlot,
  type SoundClipType,
} from "@repo/features/sound-clip-wire";
import { sql } from "drizzle-orm";
import {
  check,
  foreignKey,
  index,
  integer,
  pgTable,
  primaryKey,
  text,
  unique,
  uuid,
} from "drizzle-orm/pg-core";
import { bound, bytea, literal, timestamptz } from "./_helpers.js";
import { user } from "./auth.js";

export const accountSound = pgTable(
  "account_sound",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    contentType: text("content_type").$type<SoundClipType>().notNull(),
    sha256: text("sha256").notNull(),
    byteCount: integer("byte_count").notNull(),
    bytes: bytea("bytes").notNull(),
    createdAt: timestamptz("created_at").notNull(),
  },
  (table) => [
    index("account_sound_user").on(table.userId, table.createdAt),
    unique("account_sound_user_id").on(table.userId, table.id),
    check(
      "account_sound_bytes_bound",
      sql`octet_length(${table.bytes}) <= ${bound(SOUND_CLIP_BOUNDS.MAX_BYTES)} and octet_length(${table.bytes}) = ${table.byteCount}`,
    ),
    check(
      "account_sound_name_bound",
      sql`char_length(${table.name}) between 1 and ${bound(SOUND_CLIP_BOUNDS.MAX_NAME_CHARS)}`,
    ),
  ],
);

export const accountSoundChoice = pgTable(
  "account_sound_choice",
  {
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    slot: text("slot").$type<SoundClipSlot>().notNull(),
    soundId: uuid("sound_id").notNull(),
  },
  (table) => [
    primaryKey({ columns: [table.userId, table.slot] }),
    foreignKey({
      name: "account_sound_choice_sound_fkey",
      columns: [table.userId, table.soundId],
      foreignColumns: [accountSound.userId, accountSound.id],
    }).onDelete("cascade"),
    check(
      "account_sound_choice_slot",
      sql`${table.slot} in (${sql.join(
        Object.values(SOUND_CLIP_SLOT).map((slot) => literal(slot)),
        sql`, `,
      )})`,
    ),
    index("account_sound_choice_user_id_sound_id").on(table.userId, table.soundId),
  ],
);
