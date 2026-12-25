import { MODEL_PROVIDER, type ModelProvider } from "@repo/features/models-wire";

export const LETTER_SCALE = 0.5;

export const TILE_ROUNDING = 0.28;

export const TILE_DOT_SCALE = 0.25;

export const TILE_GLYPH_SCALE = 0.5;

export const TILE_MARK_SCALE = 0.72;

export const AGENT_TILE_LOOK = {
  TILE: "tile",
  BARE: "bare",
} as const;

export type AgentTileLook = (typeof AGENT_TILE_LOOK)[keyof typeof AGENT_TILE_LOOK];

export const HARNESS_MARK_ASSET = {
  [MODEL_PROVIDER.ANTHROPIC]: "ClaudeMark",
  [MODEL_PROVIDER.OPENAI]: "OpenAIMark",
  [MODEL_PROVIDER.CURSOR]: "CursorMark",
  [MODEL_PROVIDER.GOOGLE]: "GeminiMark",
  [MODEL_PROVIDER.XAI]: "ClaudeMark",
} as const satisfies Record<ModelProvider, string>;

export const HARNESS_MARK_TEMPLATE = {
  [MODEL_PROVIDER.ANTHROPIC]: false,
  [MODEL_PROVIDER.OPENAI]: true,
  [MODEL_PROVIDER.CURSOR]: true,
  [MODEL_PROVIDER.GOOGLE]: false,
  [MODEL_PROVIDER.XAI]: false,
} as const satisfies Record<ModelProvider, boolean>;

export function harnessMarkInk(harness: ModelProvider, ink: string): string | undefined {
  return HARNESS_MARK_TEMPLATE[harness] ? ink : undefined;
}

export const BRAND_MARK_ASSET = "BrandMark";

export const REPOSITORY_CORNER = 0.25;

export const WORKING_SIDE = 16;
