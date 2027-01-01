import type { UnparsedWireValue } from "@repo/wire";
import { Schema } from "effect";

export const CHAPTERS_MODEL = {
  HAIKU: "claude-haiku-5-5",
  SONNET: "claude-sonnet-5-5",
  OPUS: "claude-opus-5-5",
} as const;

export type ChaptersModelId = (typeof CHAPTERS_MODEL)[keyof typeof CHAPTERS_MODEL];

const CHAPTERS_MODEL_LIST: readonly ChaptersModelId[] = [
  CHAPTERS_MODEL.HAIKU,
  CHAPTERS_MODEL.SONNET,
  CHAPTERS_MODEL.OPUS,
];

export const CHAPTERS_MODEL_DEFAULT: ChaptersModelId = CHAPTERS_MODEL.HAIKU;

const OPENAI_CHAPTERS_MODEL = {
  [CHAPTERS_MODEL.HAIKU]: "gpt-6-luna",
  [CHAPTERS_MODEL.SONNET]: "gpt-6.1-sol",
  [CHAPTERS_MODEL.OPUS]: "gpt-6-astra",
} as const satisfies Record<ChaptersModelId, string>;

export type ChaptersPick =
  | ChaptersModelId
  | (typeof OPENAI_CHAPTERS_MODEL)[keyof typeof OPENAI_CHAPTERS_MODEL];

export const CHAPTERS_PICK_LIST: readonly ChaptersPick[] = [
  ...CHAPTERS_MODEL_LIST,
  ...Object.values(OPENAI_CHAPTERS_MODEL),
];

const chaptersModelSchema = Schema.Literals(CHAPTERS_PICK_LIST);

export const isChaptersModel = Schema.is(chaptersModelSchema);

export function chaptersModelFrom(stored: UnparsedWireValue): ChaptersPick {
  return isChaptersModel(stored) ? stored : CHAPTERS_MODEL_DEFAULT;
}
