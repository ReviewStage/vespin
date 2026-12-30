import { SANDBOX_PROVIDER } from "@repo/wire";
import { Schema } from "effect";

export const USAGE_KIND = {
  SANDBOX_SESSION: "sandbox_session",
} as const;

export type UsageKind = (typeof USAGE_KIND)[keyof typeof USAGE_KIND];

export const usageKindSchema = Schema.Literals(Object.values(USAGE_KIND));

const SandboxUsageFiguresSchema = Schema.Struct({
  sandboxName: Schema.String,
  billedMinutes: Schema.Number,
  durationMs: Schema.Number,
  provider: Schema.optionalKey(Schema.String),
});

const VercelSessionFiguresSchema = Schema.Struct({
  ...SandboxUsageFiguresSchema.fields,
  status: Schema.String,
  region: Schema.String,
  vcpus: Schema.Number,
  memoryMb: Schema.Number,
  startedAt: Schema.NullOr(Schema.Number),
  stoppedAt: Schema.NullOr(Schema.Number),
  activeCpuMs: Schema.NullOr(Schema.Number),
  ingressBytes: Schema.NullOr(Schema.Number),
  egressBytes: Schema.NullOr(Schema.Number),
  cpuMicroUsdPerHour: Schema.Number,
  memoryMicroUsdPerGbHour: Schema.Number,
  transferMicroUsdPerGb: Schema.Number,
});

export type VercelSessionFigures = typeof VercelSessionFiguresSchema.Type;

const InstaboxHourFiguresSchema = Schema.Struct({
  ...SandboxUsageFiguresSchema.fields,
  provider: Schema.Literal(SANDBOX_PROVIDER.INSTABOX),
  vcpuSeconds: Schema.Number,
  memGibSeconds: Schema.Number,
  diskGibSeconds: Schema.Number,
  egressBytes: Schema.NullOr(Schema.Number),
  vcpuMicroUsdPerHour: Schema.Number,
  memoryMicroUsdPerGibHour: Schema.Number,
  egressMicroUsdPerGib: Schema.Number,
});

export type InstaboxHourFigures = typeof InstaboxHourFiguresSchema.Type;

export const UsageFiguresSchema = Schema.Union([
  VercelSessionFiguresSchema,
  InstaboxHourFiguresSchema,
  SandboxUsageFiguresSchema,
]);

export type UsageFigures = typeof UsageFiguresSchema.Type;

export const INCLUDED_USAGE_MICRO_USD = 10_000_000;

export function billableMicroUsd(usageMicroUsd: number): number {
  return Math.max(0, usageMicroUsd - INCLUDED_USAGE_MICRO_USD);
}

export function withinIncludedUsage(usageMicroUsd: number): boolean {
  return usageMicroUsd < INCLUDED_USAGE_MICRO_USD;
}
