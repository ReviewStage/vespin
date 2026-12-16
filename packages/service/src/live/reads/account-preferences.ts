import { queryBuilder } from "@repo/database/core/query";
import { accountSound, accountSoundChoice } from "@repo/database/schemas/account-sound";
import { accountPreference } from "@repo/database/schemas/preferences";
import { TOPIC } from "@repo/database/sync/notification";
import {
  accountPreferenceSync,
  accountSoundChoiceSync,
  accountSoundSync,
} from "@repo/database/sync/tables";
import { ACCOUNT_PREFERENCES_READ } from "@repo/features/account-preferences-live";
import { eq, sql } from "drizzle-orm";
import { bindLiveRead, liveRowsStatement } from "../live-read-binding.js";

export const accountPreferencesRead = bindLiveRead(ACCOUNT_PREFERENCES_READ, {
  reads: [accountPreferenceSync, accountSoundSync, accountSoundChoiceSync],
  topics: ({ userId }) => [[TOPIC.ACCOUNT, userId]],
  statements: ({ userId }) => ({
    preferences: liveRowsStatement(
      ACCOUNT_PREFERENCES_READ.parts.preferences,
      {
        ordered: false,
        columns: {
          agentModel: accountPreference.agentModel,
          agentEffort: accountPreference.agentEffort,
          agentContextWindow: accountPreference.agentContextWindow,
          chaptersModel: accountPreference.chaptersModel,
          slackNotifications: accountPreference.slackNotifications,
          runsOnMachine: accountPreference.runsOnMachine,
          runsOnDeviceId: accountPreference.runsOnDeviceId,
          storedDigest: sql<string>`md5((to_jsonb(${accountPreference}) - 'updated_at')::text)`,
        },
      },
      (selection) =>
        queryBuilder
          .select(selection)
          .from(accountPreference)
          .where(eq(accountPreference.userId, userId)),
    ),
    sounds: liveRowsStatement(
      ACCOUNT_PREFERENCES_READ.parts.sounds,
      {
        ordered: false,
        columns: { id: accountSound.id, name: accountSound.name, sha256: accountSound.sha256 },
        instants: { createdAt: accountSound.createdAt },
      },
      (selection) =>
        queryBuilder.select(selection).from(accountSound).where(eq(accountSound.userId, userId)),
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
          .where(eq(accountSoundChoice.userId, userId)),
    ),
  }),
});
