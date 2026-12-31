import { index, pgTable, primaryKey, text } from "drizzle-orm/pg-core";
import { timestamptz } from "./_helpers.js";
import { user } from "./auth.js";
import { slackInstallation } from "./slack-installation.js";

export const slackConfigToken = pgTable(
  "slack_config_token",
  {
    organizationId: text("organization_id")
      .notNull()
      .references(() => slackInstallation.organizationId, { onDelete: "cascade" }),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    teamId: text("team_id").notNull(),
    sealedAccessToken: text("sealed_access_token").notNull(),
    sealedRefreshToken: text("sealed_refresh_token").notNull(),
    accessTokenExpiresAt: timestamptz("access_token_expires_at").notNull(),
    createdAt: timestamptz("created_at").notNull(),
    updatedAt: timestamptz("updated_at").notNull(),
  },
  (t) => [
    primaryKey({ columns: [t.organizationId, t.userId] }),
    index("slack_config_token_user_id").on(t.userId),
  ],
);
