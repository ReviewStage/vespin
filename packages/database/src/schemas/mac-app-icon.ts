import { COMPUTER_BOUNDS } from "@repo/features/machine-command-wire";
import { sql } from "drizzle-orm";
import { check, primaryKey, text } from "drizzle-orm/pg-core";
import { bound, literal, timestamptz } from "./_helpers.js";
import { user } from "./auth.js";
import { runtime } from "./domains.js";

export const MAC_APP_ICON_STANDING = {
  DRAWN: "drawn",
  MISSING: "missing",
  UNHEARD: "unheard",
} as const;

export type MacAppIconStanding = (typeof MAC_APP_ICON_STANDING)[keyof typeof MAC_APP_ICON_STANDING];

export const macAppIcon = runtime.table(
  "mac_app_icon",
  {
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    app: text("app").notNull(),
    standing: text("standing").$type<MacAppIconStanding>().notNull(),
    iconPng: text("icon_png"),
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
    check(
      "mac_app_icon_png",
      sql`(${table.standing} = ${literal(MAC_APP_ICON_STANDING.DRAWN)}) = (${table.iconPng} is not null) and (${table.iconPng} is null or char_length(${table.iconPng}) <= ${bound(COMPUTER_BOUNDS.MAX_ICON_CHARS)})`,
    ),
  ],
);
