import { Schema } from "effect";

export const USAGE_KIND = {
  SANDBOX_SESSION: "sandbox_session",
} as const;

export type UsageKind = (typeof USAGE_KIND)[keyof typeof USAGE_KIND];

export const usageKindSchema = Schema.Literals(Object.values(USAGE_KIND));

export const SandboxSessionFiguresSchema = Schema.Struct({
  sandboxName: Schema.String,
  status: Schema.String,
  region: Schema.String,
  vcpus: Schema.Number,
  memoryMb: Schema.Number,
  startedAt: Schema.NullOr(Schema.Number),
  stoppedAt: Schema.NullOr(Schema.Number),
  durationMs: Schema.Number,
  billedMinutes: Schema.Number,
  activeCpuMs: Schema.NullOr(Schema.Number),
  ingressBytes: Schema.NullOr(Schema.Number),
  egressBytes: Schema.NullOr(Schema.Number),
  cpuMicroUsdPerHour: Schema.Number,
  memoryMicroUsdPerGbHour: Schema.Number,
  transferMicroUsdPerGb: Schema.Number,
});

export type SandboxSessionFigures = typeof SandboxSessionFiguresSchema.Type;

export const UsageFiguresSchema = SandboxSessionFiguresSchema;

export type UsageFigures = typeof UsageFiguresSchema.Type;

export const INCLUDED_USAGE_MICRO_USD = 10_000_000;

export function billableMicroUsd(usageMicroUsd: number): number {
  return Math.max(0, usageMicroUsd - INCLUDED_USAGE_MICRO_USD);
}

export function withinIncludedUsage(usageMicroUsd: number): boolean {
  return usageMicroUsd < INCLUDED_USAGE_MICRO_USD;
}
