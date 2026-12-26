export interface CacheGenerations {
  readonly claimCacheGeneration?:
    | ((collectionId: string) => Promise<{ readonly claimId: string }>)
    | undefined;
  readonly rotateCacheGeneration?:
    | ((collectionId: string, claimId: string) => Promise<{ readonly claimId: string }>)
    | undefined;
  readonly releaseCacheGenerationClaim?: ((claimId: string) => Promise<void>) | undefined;
  readonly settleCacheClaims?: () => Promise<void>;
}

export async function generationDropped(
  generations: CacheGenerations,
  name: string,
): Promise<void> {
  const claim = await generations.claimCacheGeneration?.(name);

  if (claim === undefined) return;
  const rotated = await generations.rotateCacheGeneration?.(name, claim.claimId);

  if (rotated !== undefined) await generations.releaseCacheGenerationClaim?.(rotated.claimId);
}
