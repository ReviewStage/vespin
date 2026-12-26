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
