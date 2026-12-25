import { Schema as EffectSchema } from "effect";

export const COMPOSER_DRAFT_PLACE = {
  AGENT: "agent",
  INBOX: "inbox",
} as const;

export const COMPOSER_DRAFT_BOUNDS = {
  MAX_PLACE_KEY_CHARS: 256,
  MAX_TEXT_CHARS: 64_000,
} as const;

export interface ComposerDraftFile {
  readonly id: string;
  readonly name: string;
  readonly mediaType: string;
  readonly byteCount: number;
}

const agentDraftPlaceSchema = EffectSchema.Struct({
  kind: EffectSchema.Literal(COMPOSER_DRAFT_PLACE.AGENT),
  taskId: EffectSchema.NullOr(EffectSchema.String),
  agentId: EffectSchema.NonEmptyString,
  thread: EffectSchema.optionalKey(EffectSchema.NonEmptyString),
});

const inboxDraftPlaceSchema = EffectSchema.Struct({
  kind: EffectSchema.Literal(COMPOSER_DRAFT_PLACE.INBOX),
  taskId: EffectSchema.NullOr(EffectSchema.String),
  agentId: EffectSchema.NonEmptyString,
  itemId: EffectSchema.NonEmptyString,
});

export const composerDraftPlaceSchema = EffectSchema.Union([
  agentDraftPlaceSchema,
  inboxDraftPlaceSchema,
]);

export type ComposerDraftPlace = typeof composerDraftPlaceSchema.Type;

export function composerDraftPlaceKey(place: ComposerDraftPlace): string {
  if (place.kind === COMPOSER_DRAFT_PLACE.INBOX) return `${place.kind}:${place.itemId}`;

  return place.thread === undefined
    ? `${place.kind}:${place.agentId}`
    : `${place.kind}:${place.agentId}:${place.thread}`;
}
