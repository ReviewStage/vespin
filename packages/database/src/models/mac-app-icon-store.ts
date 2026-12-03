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

const insertIconIfNone = SqlSchema.void({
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
        .onConflictDoNothing({ target: [macAppIcon.userId, macAppIcon.app] }),
    ),
});

const updateIconIfRead = SqlSchema.void({
  Request: Schema.Struct({
    userId: Schema.String,
    app: Schema.String,
    standing: StandingSchema,
    iconPng: Schema.NullOr(Schema.String),
    readAt: Schema.Date,
    now: Schema.Date,
  }),
  execute: ({ userId, app, standing, iconPng, readAt, now }) =>
    Database.use((db) =>
      db
        .update(macAppIcon)
        .set({ standing, iconPng, readAt: now })
        .where(
          and(
            eq(macAppIcon.userId, userId),
            eq(macAppIcon.app, app),
            eq(macAppIcon.readAt, readAt),
          ),
        ),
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

export function keepMacAppIconUnlessMoved(
  userId: string,
  app: string,
  kept: { readonly standing: MacAppIconStanding; readonly iconPng?: string },
  found: Date | undefined,
): IconEffect<void> {
  return Effect.flatMap(DateTime.nowAsDate, (now) => {
    const row = {
      userId,
      app,
      standing: kept.standing,
      iconPng: kept.standing === MAC_APP_ICON_STANDING.DRAWN ? (kept.iconPng ?? null) : null,
      now,
    };

    return found === undefined
      ? insertIconIfNone(row)
      : updateIconIfRead({ ...row, readAt: found });
  });
}

export function readMacAppIcon(
  userId: string,
  app: string,
): IconEffect<Option.Option<KeptMacAppIcon>> {
  return Effect.map(
    findIcon({ userId, app }),
    Option.map(({ standing, iconPng, readAt }): KeptMacAppIcon => {
      if (standing === MAC_APP_ICON_STANDING.DRAWN && iconPng !== null)
        return { standing, iconPng, readAt };

      return {
        standing:
          standing === MAC_APP_ICON_STANDING.DRAWN ? MAC_APP_ICON_STANDING.MISSING : standing,
        readAt,
      };
    }),
  );
}
