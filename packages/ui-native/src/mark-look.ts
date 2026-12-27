import { MODEL_PROVIDER, type ModelProvider } from "@repo/features/models-wire";
import { MARK_SIZE } from "./tokens/space.js";

export const LETTER_SCALE = 0.5;

export const TILE_ROUNDING = 0.28;

export const TILE_DOT_SCALE = 0.25;

export const TILE_GLYPH_SCALE = 0.5;

export const TILE_MARK_SCALE = 0.72;

export const HARNESS_MARK_ASSET = {
  [MODEL_PROVIDER.ANTHROPIC]: "ClaudeMark",
  [MODEL_PROVIDER.OPENAI]: "OpenAIMark",
  [MODEL_PROVIDER.CURSOR]: "GrokMark",
  [MODEL_PROVIDER.GOOGLE]: "GeminiMark",
} as const satisfies Record<ModelProvider, string>;

export const HARNESS_MARK_TEMPLATE = {
  [MODEL_PROVIDER.ANTHROPIC]: false,
  [MODEL_PROVIDER.OPENAI]: true,
  [MODEL_PROVIDER.CURSOR]: true,
  [MODEL_PROVIDER.GOOGLE]: false,
} as const satisfies Record<ModelProvider, boolean>;

export function harnessMarkInk(harness: ModelProvider, ink: string): string | undefined {
  return HARNESS_MARK_TEMPLATE[harness] ? ink : undefined;
}

export const BRAND_MARK_ASSET = "BrandMark";

export const REPOSITORY_CORNER = 0.25;

export const WORKING_SIDE = MARK_SIZE.WORKING.SIDE;

export const STATUS_DOT_SCALE = 0.375;
