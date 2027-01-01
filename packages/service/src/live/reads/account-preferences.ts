import { queryBuilder } from "@repo/database/core/query";
import { selfScope } from "@repo/database/core/scope";
import { accountSound, accountSoundChoice } from "@repo/database/schemas/account-sound";
import { member, user } from "@repo/database/schemas/auth";
import { TOPIC } from "@repo/database/sync/notification";
import {
  accountSoundChoiceSync,
  accountSoundSync,
  memberSync,
  userSync,
} from "@repo/database/sync/tables";
import { ACCOUNT_PREFERENCES_READ } from "@repo/features/account-preferences-live";
import { and, eq, sql } from "drizzle-orm";
import { bindLiveRead, liveRowsStatement, QUIET_LOOK } from "../live-read-binding.js";
import { LIVE_SCOPE } from "../live-scope.js";

export const accountPreferencesRead = bindLiveRead(ACCOUNT_PREFERENCES_READ, {
  scope: { of: LIVE_SCOPE.SELF },
  reads: [userSync, memberSync, accountSoundSync, accountSoundChoiceSync],
  look: QUIET_LOOK,
  topics: ({ userId }) => [[TOPIC.ACCOUNT, userId]],
  statements: ({ userId, workspaceId }, viewer) => ({
    preferences: liveRowsStatement(
      ACCOUNT_PREFERENCES_READ.parts.preferences,
      {
        ordered: false,
        columns: {
          agentModel: sql<string | null>`${member.preferences} ->> 'agentModel'`,
          agentEffort: sql<string | null>`${member.preferences} ->> 'agentEffort'`,
          agentContextWindow: sql<string | null>`${member.preferences} ->> 'agentContextWindow'`,
          chaptersModel: sql<string | null>`${user.preferences} ->> 'chaptersModel'`,
          slackNotifications: sql<boolean | null>`true`,
          runsOnMachine: sql<string | null>`${user.preferences} ->> 'runsOnMachine'`,
          runsOnDeviceId: sql<string | null>`${user.preferences} ->> 'runsOnDeviceId'`,
          storedDigest: sql<string>`md5((${user.preferences} - 'viewChoices' - 'allowedCommands' - 'updatedAt')::text || coalesce((${member.preferences} - 'updatedAt')::text, ''))`,
        },
      },
      (selection) =>
        queryBuilder
          .select(selection)
          .from(user)
          .leftJoin(
            member,
            and(
              eq(member.userId, user.id),
              eq(
                member.organizationId,
                workspaceId === undefined || workspaceId === ""
                  ? sql`home_workspace_of(${userId})`
                  : workspaceId,
              ),
            ),
          )
          .where(selfScope(viewer, user.id)),
    ),
    sounds: liveRowsStatement(
      ACCOUNT_PREFERENCES_READ.parts.sounds,
      {
        ordered: false,
        columns: { id: accountSound.id, name: accountSound.name, sha256: accountSound.sha256 },
        instants: { createdAt: accountSound.createdAt },
      },
      (selection) =>
        queryBuilder
          .select(selection)
          .from(accountSound)
          .where(selfScope(viewer, accountSound.userId)),
    ),
    soundChoices: liveRowsStatement(
      ACCOUNT_PREFERENCES_READ.parts.soundChoices,
      {
        ordered: false,
        columns: { slot: accountSoundChoice.slot, soundId: accountSoundChoice.soundId },
      },
      (selection) =>
        queryBuilder
          .select(selection)
          .from(accountSoundChoice)
          .where(selfScope(viewer, accountSoundChoice.userId)),
    ),
  }),
});
