import { Schema } from "effect";

export const LIVE_VOICE = {
  ALLOY: "alloy",
  ASH: "ash",
  BALLAD: "ballad",
  BEACON: "beacon",
  BOSSA: "bossa",
  BRISE: "brise",
  CEDAR: "cedar",
  CINDER: "cinder",
  CORAL: "coral",
  DELTA: "delta",
  ECHO: "echo",
  FLITZ: "flitz",
  GLEAM: "gleam",
  HAREMA: "harema",
  JUNI: "juni",
  MARIN: "marin",
  MERIDIAN: "meridian",
  NIRA: "nira",
  NOEUL: "noeul",
  NURI: "nuri",
  QUARTZ: "quartz",
  RIPPLE: "ripple",
  SAGE: "sage",
  SHIDA: "shida",
  SHIMMER: "shimmer",
  SILLAGE: "sillage",
  STONE: "stone",
  TEMPO: "tempo",
  VERSE: "verse",
  VESPER: "vesper",
  WILLOW: "willow",
} as const;

export type LiveVoice = (typeof LIVE_VOICE)[keyof typeof LIVE_VOICE];

export const LiveVoiceSchema = Schema.Literals(Object.values(LIVE_VOICE));

export const LIVE_VOICE_LIST: readonly LiveVoice[] = Object.values(LIVE_VOICE);

export const DEFAULT_LIVE_VOICE: LiveVoice = LIVE_VOICE.MARIN;

export const LIVE_VOICE_LANGUAGE = {
  ENGLISH: "english",
  PORTUGUESE: "portuguese",
  FRENCH: "french",
  GERMAN: "german",
  HINDI: "hindi",
  JAPANESE: "japanese",
  KOREAN: "korean",
} as const;

export type LiveVoiceLanguage = (typeof LIVE_VOICE_LANGUAGE)[keyof typeof LIVE_VOICE_LANGUAGE];

export const LIVE_VOICE_REGION = {
  NORTH_AMERICAN: "north-american",
  SOUTHERN_US: "southern-us",
  BRITISH: "british",
  IRISH: "irish",
  AUSTRALIAN: "australian",
  FILIPINO: "filipino",
  BRAZILIAN: "brazilian",
} as const;

export type LiveVoiceRegion = (typeof LIVE_VOICE_REGION)[keyof typeof LIVE_VOICE_REGION];

export const LIVE_VOICE_PRESENTATION = {
  FEMININE: "feminine",
  MASCULINE: "masculine",
} as const;

export type LiveVoicePresentation =
  (typeof LIVE_VOICE_PRESENTATION)[keyof typeof LIVE_VOICE_PRESENTATION];

export interface LiveVoiceProfile {
  readonly language: LiveVoiceLanguage;
  readonly region?: LiveVoiceRegion;
  readonly presentation?: LiveVoicePresentation;
}

const { ENGLISH, PORTUGUESE, FRENCH, GERMAN, HINDI, JAPANESE, KOREAN } = LIVE_VOICE_LANGUAGE;
const { FEMININE, MASCULINE } = LIVE_VOICE_PRESENTATION;

export const LIVE_VOICE_PROFILE = {
  alloy: { language: ENGLISH },
  ash: { language: ENGLISH },
  ballad: { language: ENGLISH },
  cedar: { language: ENGLISH },
  coral: { language: ENGLISH },
  echo: { language: ENGLISH },
  marin: { language: ENGLISH },
  sage: { language: ENGLISH },
  shimmer: { language: ENGLISH },
  verse: { language: ENGLISH },
  quartz: { language: ENGLISH, region: LIVE_VOICE_REGION.AUSTRALIAN, presentation: FEMININE },
  ripple: { language: ENGLISH, region: LIVE_VOICE_REGION.AUSTRALIAN, presentation: MASCULINE },
  vesper: { language: ENGLISH, region: LIVE_VOICE_REGION.BRITISH, presentation: MASCULINE },
  willow: { language: ENGLISH, region: LIVE_VOICE_REGION.IRISH, presentation: FEMININE },
  stone: { language: ENGLISH, region: LIVE_VOICE_REGION.IRISH, presentation: MASCULINE },
  gleam: { language: ENGLISH, region: LIVE_VOICE_REGION.NORTH_AMERICAN, presentation: FEMININE },
  meridian: {
    language: ENGLISH,
    region: LIVE_VOICE_REGION.NORTH_AMERICAN,
    presentation: MASCULINE,
  },
  bossa: { language: PORTUGUESE, region: LIVE_VOICE_REGION.BRAZILIAN, presentation: FEMININE },
  tempo: { language: PORTUGUESE, region: LIVE_VOICE_REGION.BRAZILIAN, presentation: MASCULINE },
  beacon: { language: ENGLISH, region: LIVE_VOICE_REGION.FILIPINO, presentation: MASCULINE },
  delta: { language: ENGLISH, region: LIVE_VOICE_REGION.SOUTHERN_US, presentation: FEMININE },
  cinder: { language: ENGLISH, region: LIVE_VOICE_REGION.SOUTHERN_US, presentation: MASCULINE },
  nuri: { language: GERMAN, presentation: FEMININE },
  juni: { language: GERMAN, presentation: FEMININE },
  flitz: { language: GERMAN, presentation: MASCULINE },
  brise: { language: FRENCH, presentation: FEMININE },
  sillage: { language: FRENCH, presentation: MASCULINE },
  nira: { language: HINDI, presentation: FEMININE },
  harema: { language: JAPANESE, presentation: FEMININE },
  shida: { language: JAPANESE, presentation: MASCULINE },
  noeul: { language: KOREAN, presentation: FEMININE },
} as const satisfies { readonly [Voice in LiveVoice]: LiveVoiceProfile };
