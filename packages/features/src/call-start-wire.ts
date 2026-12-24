import type { WireBoundaryInput } from "@repo/wire";
import { Schema as EffectSchema, Option } from "effect";

const CALL_START_PROVIDER_KEY = "app";

const callStartMetadataSchema = EffectSchema.Struct({
  [CALL_START_PROVIDER_KEY]: EffectSchema.Struct({ startedAt: EffectSchema.Finite }),
});

type CallStartMetadata = typeof callStartMetadataSchema.Type;

const readCallStartMetadata = EffectSchema.decodeUnknownOption(callStartMetadataSchema);

export function callStartMetadata(startedAt: number): CallStartMetadata {
  return { [CALL_START_PROVIDER_KEY]: { startedAt } };
}

export function callStartOf(callProviderMetadata: WireBoundaryInput): number | undefined {
  return Option.getOrUndefined(
    Option.map(
      readCallStartMetadata(callProviderMetadata),
      (read) => read[CALL_START_PROVIDER_KEY].startedAt,
    ),
  );
}
