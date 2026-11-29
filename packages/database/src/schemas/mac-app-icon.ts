import { COMPUTER_BOUNDS } from "@repo/features/machine-command-wire";
import { sql } from "drizzle-orm";
import { check, pgTable, primaryKey, text } from "drizzle-orm/pg-core";
import { bound, literal, timestamptz } from "./_helpers.js";
import { user } from "./auth.js";

/**
 * mac-app-icon.ts -- an app's icon as one of the account's own Macs drew it, kept by its bundle id for the account's readers off the Mac.
 *
 * A reader off the Mac, the web's or the phone's, asks for the icon of an
 * app a chip names (`hosts.appIcon`); a miss asks one of the account's own
 * Macs for that one app, and what it answered stands here: the icon, that
 * the Mac holds no such app, or that no Mac answered in time. Each is read
 * again once it is old enough (`packages/service/src/agents/mac-app-icon.ts`).
 * The row is the account's alone, so one member's Mac never draws the icon
 * another member sees, and it leaves with the account by its cascade.
 */

/** What an account's Macs last answered for an app: its icon, that none holds it, or nothing in time. */
export const MAC_APP_ICON_STANDING = {
  DRAWN: "drawn",
  MISSING: "missing",
  UNHEARD: "unheard",
} as const;

export type MacAppIconStanding = (typeof MAC_APP_ICON_STANDING)[keyof typeof MAC_APP_ICON_STANDING];

export const macAppIcon = pgTable(
  "mac_app_icon",
  {
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    /** The app by its bundle id, or by its name where it has none, as a chip names it. */
    app: text("app").notNull(),
    standing: text("standing").$type<MacAppIconStanding>().notNull(),
    /** The icon as a 64px PNG in base64, as the Mac drew it; null for every other standing. */
    iconPng: text("icon_png"),
    /** When a Mac answered, or the ask went unheard, which the row is read again after. */
    readAt: timestamptz("read_at").notNull(),
  },
  (table) => [
    primaryKey({ columns: [table.userId, table.app] }),
    check(
      "mac_app_icon_app_bound",
      sql`char_length(${table.app}) between 1 and ${bound(COMPUTER_BOUNDS.MAX_APP_CHARS)}`,
    ),
    check(
      "mac_app_icon_standing",
      sql`${table.standing} in (${sql.join(
        Object.values(MAC_APP_ICON_STANDING).map((standing) => literal(standing)),
        sql`, `,
      )})`,
    ),
    // Note that an icon stands exactly where the Mac drew one, within the bound the wire holds it to.
    check(
      "mac_app_icon_png",
      sql`(${table.standing} = ${literal(MAC_APP_ICON_STANDING.DRAWN)}) = (${table.iconPng} is not null) and (${table.iconPng} is null or char_length(${table.iconPng}) <= ${bound(COMPUTER_BOUNDS.MAX_ICON_CHARS)})`,
    ),
  ],
);
