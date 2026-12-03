import type { WireBoundaryInput } from "@repo/wire";
import type { ProviderMetadata } from "ai";
import { Schema as EffectSchema, Option } from "effect";

const OUT_OF_MEMORY_PROVIDER_KEY = "app";

export interface OutOfMemory {
  readonly memoryGb: number;
}

const outOfMemoryMetadataSchema = EffectSchema.Struct({
  [OUT_OF_MEMORY_PROVIDER_KEY]: EffectSchema.Struct({
    outOfMemory: EffectSchema.Struct({
      memoryGb: EffectSchema.Int.check(EffectSchema.isGreaterThan(0)),
    }),
  }),
});

const readOutOfMemoryMetadata = EffectSchema.decodeUnknownOption(outOfMemoryMetadataSchema);

export function outOfMemoryMetadata(mark: OutOfMemory): ProviderMetadata {
  return { [OUT_OF_MEMORY_PROVIDER_KEY]: { outOfMemory: { memoryGb: mark.memoryGb } } };
}

export function outOfMemoryOf(resultProviderMetadata: WireBoundaryInput): OutOfMemory | undefined {
  return Option.getOrUndefined(
    Option.map(
      readOutOfMemoryMetadata(resultProviderMetadata),
      (read) => read[OUT_OF_MEMORY_PROVIDER_KEY].outOfMemory,
    ),
  );
}
