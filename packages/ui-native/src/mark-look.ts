import { MODEL_PROVIDER, type ModelProvider } from "@repo/features/models-wire";

export const LETTER_SCALE = 0.5;

export const TILE_ROUNDING = 0.28;

export const TILE_GLYPH_SCALE = 0.5;

export const TILE_MARK_SCALE = 0.72;

export const HARNESS_MARK_ASSET = {
  [MODEL_PROVIDER.ANTHROPIC]: "ClaudeMark",
  [MODEL_PROVIDER.OPENAI]: "OpenAIMark",
  [MODEL_PROVIDER.CURSOR]: "CursorMark",
  [MODEL_PROVIDER.GOOGLE]: "GeminiMark",
} as const satisfies Record<ModelProvider, string>;

export const REPOSITORY_CORNER = 0.25;

export const WORKING_CELL = 3;

export const WORKING_PITCH = 5;

export const WORKING_SIDE = 16;

export const WORKING_INSET = (WORKING_SIDE - (2 * WORKING_PITCH + WORKING_CELL)) / 2;

export const WORKING_TRACK = [
  [0, 0],
  [1, 0],
  [2, 0],
  [2, 1],
  [2, 2],
  [1, 2],
  [0, 2],
  [0, 1],
] as const;

export const WORKING_DOTS = [
  { restsOn: 1, tail: false },
  { restsOn: 0, tail: true },
  { restsOn: 5, tail: false },
  { restsOn: 4, tail: true },
] as const;

export const WORKING_OPACITY = { TRACK: 0.3, TAIL: 0.6, LEAD: 1 } as const;
