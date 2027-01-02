import { Schema as EffectSchema } from "effect";

const OWN_PART_FIELDS = {
  linkOpen: EffectSchema.optionalKey(EffectSchema.Unknown),
  pullRequestOpen: EffectSchema.optionalKey(EffectSchema.Unknown),
  agentEnter: EffectSchema.optionalKey(EffectSchema.Unknown),
  commitAuthor: EffectSchema.optionalKey(EffectSchema.Unknown),
  agentPermissionMode: EffectSchema.optionalKey(EffectSchema.Unknown),
  workingStyle: EffectSchema.optionalKey(EffectSchema.Unknown),
  setupFinished: EffectSchema.optionalKey(EffectSchema.Unknown),
  setupPlace: EffectSchema.optionalKey(EffectSchema.Unknown),
  soundWhen: EffectSchema.optionalKey(EffectSchema.Unknown),
  completionSound: EffectSchema.optionalKey(EffectSchema.Unknown),
  askSound: EffectSchema.optionalKey(EffectSchema.Unknown),
  voice: EffectSchema.optionalKey(EffectSchema.Unknown),
  turnNotifications: EffectSchema.optionalKey(EffectSchema.Unknown),
  onboardingSurvey: EffectSchema.optionalKey(EffectSchema.Unknown),
  introsSeen: EffectSchema.optionalKey(EffectSchema.Unknown),
  tipsSeen: EffectSchema.optionalKey(EffectSchema.Unknown),
  githubWakesOff: EffectSchema.optionalKey(EffectSchema.Unknown),
  newAgentServersOff: EffectSchema.optionalKey(EffectSchema.Unknown),
  workspaceOrder: EffectSchema.optionalKey(EffectSchema.Unknown),
  usageInSidebar: EffectSchema.optionalKey(EffectSchema.Unknown),
  usageDisplayMode: EffectSchema.optionalKey(EffectSchema.Unknown),
  pinnedUsageWindows: EffectSchema.optionalKey(EffectSchema.Unknown),
  usageProviderOrder: EffectSchema.optionalKey(EffectSchema.Unknown),
  inbox: EffectSchema.optionalKey(EffectSchema.Unknown),
  developerMode: EffectSchema.optionalKey(EffectSchema.Unknown),
  showTips: EffectSchema.optionalKey(EffectSchema.Unknown),
  lineNumbers: EffectSchema.optionalKey(EffectSchema.Unknown),
  wordWrap: EffectSchema.optionalKey(EffectSchema.Unknown),
  diffLayout: EffectSchema.optionalKey(EffectSchema.Unknown),
  diffIndicators: EffectSchema.optionalKey(EffectSchema.Unknown),
  inlineDiff: EffectSchema.optionalKey(EffectSchema.Unknown),
  diffBackgrounds: EffectSchema.optionalKey(EffectSchema.Unknown),
  diffDarkTheme: EffectSchema.optionalKey(EffectSchema.Unknown),
  diffLightTheme: EffectSchema.optionalKey(EffectSchema.Unknown),
  diffFont: EffectSchema.optionalKey(EffectSchema.Unknown),
  diffLigatures: EffectSchema.optionalKey(EffectSchema.Unknown),
  diffMinimizeComments: EffectSchema.optionalKey(EffectSchema.Unknown),
  agent: EffectSchema.optionalKey(EffectSchema.Unknown),
  chaptersModel: EffectSchema.optionalKey(EffectSchema.Unknown),
};

export const accountPreferencesAnswerSchema = EffectSchema.Struct({
  preferences: EffectSchema.Record(EffectSchema.String, EffectSchema.Unknown),
  ...OWN_PART_FIELDS,
  experiments: EffectSchema.optionalKey(
    EffectSchema.Record(EffectSchema.String, EffectSchema.Unknown),
  ),
  updatedAt: EffectSchema.optionalKey(EffectSchema.Number),
  txid: EffectSchema.optionalKey(EffectSchema.String),
});

export type AccountPreferencesAnswerWire = typeof accountPreferencesAnswerSchema.Type;

export const accountPreferencesReadSchema = EffectSchema.UndefinedOr(
  EffectSchema.Struct({ workspaceId: EffectSchema.optionalKey(EffectSchema.NonEmptyString) }),
);

export const accountPreferencesWriteSchema = EffectSchema.Struct({
  workspaceId: EffectSchema.optionalKey(EffectSchema.NonEmptyString),
  preferences: EffectSchema.optionalKey(EffectSchema.Unknown),
  ...OWN_PART_FIELDS,
  experiments: EffectSchema.optionalKey(EffectSchema.Unknown),
});

export const accountAccessAnswerSchema = EffectSchema.Struct({
  admin: EffectSchema.Boolean,
  supportAccessUntil: EffectSchema.optionalKey(EffectSchema.NullOr(EffectSchema.Number)),
});
