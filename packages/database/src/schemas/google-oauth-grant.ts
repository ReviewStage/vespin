import type { IntegrationProvider } from "@repo/features/integration-wire";
import { pgTable, primaryKey, text } from "drizzle-orm/pg-core";
import { timestamptz } from "./_helpers.js";
import { user } from "./auth.js";

export const googleOAuthGrant = pgTable(
  "google_oauth_grant",
  {
    provider: text("provider").$type<IntegrationProvider>().notNull(),
    connectSubject: text("connect_subject").notNull(),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    sealedRefreshToken: text("sealed_refresh_token").notNull(),
    sealedAccessToken: text("sealed_access_token").notNull(),
    accessTokenExpiresAt: timestamptz("access_token_expires_at").notNull(),
    createdAt: timestamptz("created_at").notNull(),
    updatedAt: timestamptz("updated_at").notNull(),
  },
  (t) => [primaryKey({ columns: [t.provider, t.connectSubject] })],
);
