/**
 * mac-app-icon-store.ts -- an app's icon as the account's own Macs last answered for it: kept as a Mac answers, read back by the account alone.
 *
 * Every statement is keyed by the caller's own account, so no account reads
 * or writes another's icons (`../schemas/mac-app-icon.ts`): an app another
 * account kept answers as one never asked for. A keep writes over what the
 * account held for the app, so the newest answer stands.
 */

import { and, eq } from "drizzle-orm";
import { DateTime, Effect, Option, Schema } from "effect";
import { SqlSchema } from "effect/sql";
import { Database, type DatabaseServices, type StoreFailure } from "../core/query.js";
import {
  MAC_APP_ICON_STANDING,
  type MacAppIconStanding,
  macAppIcon,
} from "../schemas/mac-app-icon.js";

type IconEffect<A> = Effect.Effect<A, StoreFailure, DatabaseServices>;

/** What the account's Macs last answered for an app, and when. */
export type KeptMacAppIcon =
  | {
      readonly standing: typeof MAC_APP_ICON_STANDING.DRAWN;
      readonly iconPng: string;
      readonly readAt: Date;
    }
  | {
      readonly standing: Exclude<MacAppIconStanding, typeof MAC_APP_ICON_STANDING.DRAWN>;
      readonly readAt: Date;
    };

const KeySchema = Schema.Struct({ userId: Schema.String, app: Schema.String });

const StandingSchema = Schema.Literals(Object.values(MAC_APP_ICON_STANDING));

const upsertIcon = SqlSchema.void({
  Request: Schema.Struct({
    userId: Schema.String,
    app: Schema.String,
    standing: StandingSchema,
    iconPng: Schema.NullOr(Schema.String),
    now: Schema.Date,
  }),
  execute: ({ userId, app, standing, iconPng, now }) =>
    Database.use((db) =>
      db
        .insert(macAppIcon)
        .values({ userId, app, standing, iconPng, readAt: now })
        .onConflictDoUpdate({
          target: [macAppIcon.userId, macAppIcon.app],
          set: { standing, iconPng, readAt: now },
        }),
    ),
});

const findIcon = SqlSchema.findOneOption({
  Request: KeySchema,
  Result: Schema.Struct({
    standing: StandingSchema,
    iconPng: Schema.NullOr(Schema.String),
    readAt: Schema.Date,
  }),
  execute: ({ userId, app }) =>
    Database.use((db) =>
      db
        .select({
          standing: macAppIcon.standing,
          iconPng: macAppIcon.iconPng,
          readAt: macAppIcon.readAt,
        })
        .from(macAppIcon)
        .where(and(eq(macAppIcon.userId, userId), eq(macAppIcon.app, app))),
    ),
});

/** What a Mac of the account answered for an app, or that none did in time: an icon only where it drew one. */
export function keepMacAppIcon(
  userId: string,
  app: string,
  kept: { readonly standing: MacAppIconStanding; readonly iconPng?: string },
): IconEffect<void> {
  return Effect.flatMap(DateTime.nowAsDate, (now) =>
    upsertIcon({
      userId,
      app,
      standing: kept.standing,
      iconPng: kept.standing === MAC_APP_ICON_STANDING.DRAWN ? (kept.iconPng ?? null) : null,
      now,
    }),
  );
}

/** What the account's Macs last answered for an app; none where none was ever asked. */
export function readMacAppIcon(
  userId: string,
  app: string,
): IconEffect<Option.Option<KeptMacAppIcon>> {
  return Effect.map(
    findIcon({ userId, app }),
    Option.map(({ standing, iconPng, readAt }): KeptMacAppIcon => {
      if (standing === MAC_APP_ICON_STANDING.DRAWN && iconPng !== null)
        return { standing, iconPng, readAt };

      // Note that a drawn row with no icon cannot stand (`mac_app_icon_png`), so it reads as missing rather than failing the read.
      return {
        standing:
          standing === MAC_APP_ICON_STANDING.DRAWN ? MAC_APP_ICON_STANDING.MISSING : standing,
        readAt,
      };
    }),
  );
}
