import {
  DEFAULT_LIVE_VOICE,
  LIVE_VOICE_LANGUAGE,
  LIVE_VOICE_LIST,
  LIVE_VOICE_PRESENTATION,
  LIVE_VOICE_PROFILE,
  LIVE_VOICE_REGION,
  type LiveVoice,
  type LiveVoiceLanguage,
  type LiveVoicePresentation,
  type LiveVoiceProfile,
  type LiveVoiceRegion,
  LiveVoiceSchema,
} from "@repo/features/voices";
import type { UnparsedWireValue } from "@repo/wire";
import { Schema } from "effect";

type Names<Value extends string> = { readonly [Each in Value]: string };

const LANGUAGE_NAME = {
  [LIVE_VOICE_LANGUAGE.ENGLISH]: "English",
  [LIVE_VOICE_LANGUAGE.PORTUGUESE]: "Portuguese",
  [LIVE_VOICE_LANGUAGE.FRENCH]: "French",
  [LIVE_VOICE_LANGUAGE.GERMAN]: "German",
  [LIVE_VOICE_LANGUAGE.HINDI]: "Hindi",
  [LIVE_VOICE_LANGUAGE.JAPANESE]: "Japanese",
  [LIVE_VOICE_LANGUAGE.KOREAN]: "Korean",
} satisfies Names<LiveVoiceLanguage>;

const REGION_NAME = {
  [LIVE_VOICE_REGION.NORTH_AMERICAN]: "North American",
  [LIVE_VOICE_REGION.SOUTHERN_US]: "Southern U.S.",
  [LIVE_VOICE_REGION.BRITISH]: "British",
  [LIVE_VOICE_REGION.IRISH]: "Irish",
  [LIVE_VOICE_REGION.AUSTRALIAN]: "Australian",
  [LIVE_VOICE_REGION.FILIPINO]: "Filipino",
  [LIVE_VOICE_REGION.BRAZILIAN]: "Brazilian",
} satisfies Names<LiveVoiceRegion>;

const PRESENTATION_NAME = {
  [LIVE_VOICE_PRESENTATION.FEMININE]: "Feminine",
  [LIVE_VOICE_PRESENTATION.MASCULINE]: "Masculine",
} satisfies Names<LiveVoicePresentation>;

const LANGUAGE_ORDER: readonly LiveVoiceLanguage[] = Object.values(LIVE_VOICE_LANGUAGE);
const REGION_ORDER: readonly LiveVoiceRegion[] = Object.values(LIVE_VOICE_REGION);

const readsLiveVoice = Schema.is(LiveVoiceSchema);

export function isLiveVoice(value: UnparsedWireValue): value is LiveVoice {
  return readsLiveVoice(value);
}

function groupRank(profile: LiveVoiceProfile): readonly [number, number] {
  const region = profile.region === undefined ? -1 : REGION_ORDER.indexOf(profile.region);

  return [LANGUAGE_ORDER.indexOf(profile.language), region];
}

export const OFFERED_VOICE_LIST: readonly LiveVoice[] = LIVE_VOICE_LIST.map((voice, index) => ({
  voice,
  index,
  rank: groupRank(LIVE_VOICE_PROFILE[voice]),
}))
  .sort((a, b) => a.rank[0] - b.rank[0] || a.rank[1] - b.rank[1] || a.index - b.index)
  .map(({ voice }) => voice);

export function voiceOptionLabel(voice: LiveVoice): string {
  const name = voice.charAt(0).toUpperCase() + voice.slice(1);

  return voice === DEFAULT_LIVE_VOICE ? `${name} (default)` : name;
}

export function voiceGroup(voice: LiveVoice): string {
  const { language, region }: LiveVoiceProfile = LIVE_VOICE_PROFILE[voice];
  const languageName = LANGUAGE_NAME[language];

  return region === undefined ? languageName : `${REGION_NAME[region]} ${languageName}`;
}

export function voiceSamplePath(voice: LiveVoice): string {
  return `voices/${voice}.m4a`;
}

export function voiceTag(voice: LiveVoice): string | undefined {
  const { presentation }: LiveVoiceProfile = LIVE_VOICE_PROFILE[voice];

  return presentation === undefined ? undefined : PRESENTATION_NAME[presentation];
}
