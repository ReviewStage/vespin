import { queryBuilder } from "@repo/database/core/query";
import { selfScope } from "@repo/database/core/scope";
import { accountSound, accountSoundChoice } from "@repo/database/schemas/account-sound";
import { accountPreference, workspaceMemberPreference } from "@repo/database/schemas/preferences";
import { TOPIC } from "@repo/database/sync/notification";
import {
  accountPreferenceSync,
  accountSoundChoiceSync,
  accountSoundSync,
  workspaceMemberPreferenceSync,
} from "@repo/database/sync/tables";
import { ACCOUNT_PREFERENCES_READ } from "@repo/features/account-preferences-live";
import { and, eq, sql } from "drizzle-orm";
import { bindLiveRead, liveRowsStatement, QUIET_LOOK } from "../live-read-binding.js";
import { LIVE_SCOPE } from "../live-scope.js";

export const accountPreferencesRead = bindLiveRead(ACCOUNT_PREFERENCES_READ, {
  scope: { of: LIVE_SCOPE.SELF },
  reads: [
    accountPreferenceSync,
    workspaceMemberPreferenceSync,
    accountSoundSync,
    accountSoundChoiceSync,
  ],
  look: QUIET_LOOK,
  topics: ({ userId }) => [[TOPIC.ACCOUNT, userId]],
  statements: ({ userId, workspaceId }, viewer) => ({
    preferences: liveRowsStatement(
      ACCOUNT_PREFERENCES_READ.parts.preferences,
      {
        ordered: false,
        columns: {
          agentModel: workspaceMemberPreference.agentModel,
          agentEffort: workspaceMemberPreference.agentEffort,
          agentContextWindow: workspaceMemberPreference.agentContextWindow,
          chaptersModel: accountPreference.chaptersModel,
          slackNotifications: sql<boolean | null>`true`,
          runsOnMachine: accountPreference.runsOnMachine,
          runsOnDeviceId: accountPreference.runsOnDeviceId,
          storedDigest: sql<string>`md5((to_jsonb(${accountPreference}) - 'updated_at')::text || coalesce((to_jsonb(${workspaceMemberPreference}) - 'updated_at' - 'created_at')::text, ''))`,
        },
      },
      (selection) =>
        queryBuilder
          .select(selection)
          .from(accountPreference)
          .leftJoin(
            workspaceMemberPreference,
            and(
              eq(workspaceMemberPreference.userId, accountPreference.userId),
              eq(
                workspaceMemberPreference.organizationId,
                workspaceId === undefined || workspaceId === ""
                  ? sql`home_workspace_of(${userId})`
                  : workspaceId,
              ),
            ),
          )
          .where(selfScope(viewer, accountPreference.userId)),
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
