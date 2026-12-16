import { Schema } from "effect";
import { AGENT_MACHINE, CONTEXT_WINDOW } from "./agent-wire.js";
import { type ChaptersPick, chaptersModelFrom } from "./chapters-model-choice.js";
import {
  LIVE_MODE,
  LIVE_PARAM,
  type LiveReadAnswer,
  type LiveRowOf,
  liveRead,
  liveRows,
  ORDER,
  orderedLiveRows,
} from "./live-read.js";
import { LIVE_READ, LIVE_USER_QUERY } from "./live-wire.js";
import {
  AGENT_DEFAULT_CHOICE,
  agentFallbackChoice,
  type CatalogModel,
  defaultChoiceIn,
  type ModelChoice,
} from "./models-wire.js";
import { HOSTED_SERVICE_PATH } from "./service-paths.js";
import { countedNumber } from "./service-wire.js";
import { SOUND_CLIP_SLOT, type Sound, type SoundClipSlot } from "./sound-clip-wire.js";
import type { TaskRunsOnRequest } from "./task-wire.js";

export const ACCOUNT_PREFERENCES_READ = liveRead({
  name: LIVE_READ.ACCOUNT_PREFERENCES,
  path: HOSTED_SERVICE_PATH.LIVE_ACCOUNT_PREFERENCES,
  params: { [LIVE_USER_QUERY]: LIVE_PARAM.USER },
  mode: LIVE_MODE.SNAPSHOT,
  parts: {
    preferences: liveRows({
      row: Schema.Struct({
        agentModel: Schema.NullOr(Schema.String),
        agentEffort: Schema.NullOr(Schema.String),
        agentContextWindow: Schema.NullOr(Schema.String),
        chaptersModel: Schema.NullOr(Schema.String),
        slackNotifications: Schema.NullOr(Schema.Boolean),
        runsOnMachine: Schema.optionalKey(Schema.NullOr(Schema.String)),
        runsOnDeviceId: Schema.optionalKey(Schema.NullOr(Schema.String)),
        storedDigest: Schema.optionalKey(Schema.String),
      }),
      key: "agentModel",
      order: [["agentModel", ORDER.ASC]],
    }),
    sounds: liveRows({
      row: Schema.Struct({
        id: Schema.String,
        name: Schema.String,
        sha256: Schema.String,
        createdAt: countedNumber,
      }),
      key: "id",
      order: [
        ["createdAt", ORDER.ASC],
        ["id", ORDER.ASC],
      ],
    }),
    soundChoices: liveRows({
      row: Schema.Struct({ slot: Schema.String, soundId: Schema.String }),
      key: "slot",
      order: [["slot", ORDER.ASC]],
    }),
  },
});

export type AccountPreferencesLiveAnswer = LiveReadAnswer<typeof ACCOUNT_PREFERENCES_READ>;

export type AccountPreferencesLiveRow = LiveRowOf<
  typeof ACCOUNT_PREFERENCES_READ.parts.preferences
>;

export type AccountSoundLiveRow = LiveRowOf<typeof ACCOUNT_PREFERENCES_READ.parts.sounds>;

export type AccountSoundChoiceLiveRow = LiveRowOf<
  typeof ACCOUNT_PREFERENCES_READ.parts.soundChoices
>;

export interface AccountSounds {
  readonly list: readonly Sound[];
  readonly choices: Readonly<Record<SoundClipSlot, string | undefined>>;
}

export function accountSoundsOfLiveRows(
  sounds: readonly AccountSoundLiveRow[],
  choices: readonly AccountSoundChoiceLiveRow[],
): AccountSounds {
  const of = (slot: SoundClipSlot) => choices.find((row) => row.slot === slot)?.soundId;

  return {
    list: orderedLiveRows(ACCOUNT_PREFERENCES_READ.parts.sounds, sounds).map(
      ({ id, name, sha256 }) => ({ id, name, sha256 }),
    ),
    choices: {
      [SOUND_CLIP_SLOT.FINISH]: of(SOUND_CLIP_SLOT.FINISH),
      [SOUND_CLIP_SLOT.ASK]: of(SOUND_CLIP_SLOT.ASK),
    },
  };
}

export interface AccountPreferencesLive {
  readonly agent: ModelChoice | undefined;
  readonly chaptersModel: ChaptersPick;
  readonly slackNotifications: boolean;
  readonly sounds: AccountSounds;
  readonly runsOn?: TaskRunsOnRequest | undefined;
}

interface OfferedModelsRead {
  readonly rows?: {
    readonly models: readonly Pick<
      CatalogModel,
      "id" | "provider" | "efforts" | "credentialMissing"
    >[];
  };
  readonly failed?: true;
}

export function storedAgentChoice(
  row: Pick<AccountPreferencesLiveRow, "agentModel" | "agentEffort" | "agentContextWindow">,
): ModelChoice | undefined {
  if (row.agentModel === null || row.agentEffort === null) return undefined;
  const standard = row.agentContextWindow === CONTEXT_WINDOW.STANDARD;

  return {
    model: row.agentModel,
    effort: row.agentEffort,
    ...(standard ? { contextWindow: CONTEXT_WINDOW.STANDARD } : undefined),
  };
}

export function storedRunsOn(row: {
  readonly runsOnMachine?: string | null | undefined;
  readonly runsOnDeviceId?: string | null | undefined;
}): TaskRunsOnRequest | undefined {
  if (row.runsOnMachine === AGENT_MACHINE.VERCEL) return { machine: AGENT_MACHINE.VERCEL };

  const deviceId = row.runsOnDeviceId ?? undefined;

  if (row.runsOnMachine === AGENT_MACHINE.DEVICE && deviceId !== undefined) {
    return { machine: AGENT_MACHINE.DEVICE, deviceId };
  }

  return undefined;
}

export function accountPreferencesOfLiveRows(
  rows: readonly AccountPreferencesLiveRow[],
  sounds: AccountSounds,
): AccountPreferencesLive {
  const [row] = rows;

  return {
    agent: row === undefined ? undefined : storedAgentChoice(row),
    chaptersModel: chaptersModelFrom(row?.chaptersModel),
    slackNotifications: row?.slackNotifications !== false,
    sounds,
    runsOn: row === undefined ? undefined : storedRunsOn(row),
  };
}

export function agentDefaultOf(
  stored: ModelChoice | undefined,
  models: OfferedModelsRead,
): ModelChoice | undefined {
  if (stored !== undefined) {
    return models.rows === undefined ? stored : defaultChoiceIn(models.rows.models, stored);
  }

  if (models.rows !== undefined) return agentFallbackChoice(models.rows.models);

  return models.failed === true ? AGENT_DEFAULT_CHOICE : undefined;
}
