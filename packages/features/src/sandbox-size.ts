export const SANDBOX_VCPUS = {
  TWO: 2,
  FOUR: 4,
  EIGHT: 8,
} as const;

export type SandboxVcpus = (typeof SANDBOX_VCPUS)[keyof typeof SANDBOX_VCPUS];

export const SANDBOX_VCPU_SIZES: readonly SandboxVcpus[] = Object.values(SANDBOX_VCPUS);

export const SANDBOX_SIZE = {
  VCPUS: SANDBOX_VCPUS.TWO,
  MEMORY_GB_PER_VCPU: 2,
} as const;

export function sandboxMemoryGb(vcpus: number): number {
  return vcpus * SANDBOX_SIZE.MEMORY_GB_PER_VCPU;
}

export function sandboxSizeWords(vcpus: number): string {
  return `${vcpus} vCPUs · ${sandboxMemoryGb(vcpus)} GB`;
}

export function sandboxVcpusOf(raw: string): SandboxVcpus | undefined {
  return SANDBOX_VCPU_SIZES.find((size) => String(size) === raw);
}

export const OUT_OF_MEMORY_OFFER = {
  RAISE: "raise",
  RAISED: "raised",
  NONE: "none",
} as const;

export type OutOfMemoryOffer =
  | {
      readonly kind: typeof OUT_OF_MEMORY_OFFER.RAISE;
      readonly vcpus: SandboxVcpus;
      readonly memoryGb: number;
    }
  | { readonly kind: typeof OUT_OF_MEMORY_OFFER.RAISED; readonly memoryGb: number }
  | { readonly kind: typeof OUT_OF_MEMORY_OFFER.NONE };

export function outOfMemoryOffer(killedGb: number, vcpus: number): OutOfMemoryOffer {
  const standingGb = sandboxMemoryGb(vcpus);

  if (standingGb > killedGb) return { kind: OUT_OF_MEMORY_OFFER.RAISED, memoryGb: standingGb };
  const next = SANDBOX_VCPU_SIZES.find((size) => size > vcpus);

  if (next === undefined) return { kind: OUT_OF_MEMORY_OFFER.NONE };

  return { kind: OUT_OF_MEMORY_OFFER.RAISE, vcpus: next, memoryGb: sandboxMemoryGb(next) };
}
