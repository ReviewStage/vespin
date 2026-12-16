import { Schema } from "effect";
import { readingUnknownAs } from "./lenient-read.js";

export const SANDBOX_PROVIDER = {
  VERCEL: "vercel",
  SAIL: "sail",
  INSTABOX: "instabox",
  HOST: "host",
} as const;

export type SandboxProviderKey = (typeof SANDBOX_PROVIDER)[keyof typeof SANDBOX_PROVIDER];

export const SANDBOX_PROVIDER_KEYS: readonly SandboxProviderKey[] = Object.values(SANDBOX_PROVIDER);

export const DEFAULT_SANDBOX_PROVIDER: SandboxProviderKey = SANDBOX_PROVIDER.INSTABOX;

export const StoredSandboxProviderSchema = readingUnknownAs(
  Schema.NullOr(Schema.Literals(SANDBOX_PROVIDER_KEYS)),
  null,
);

export const SANDBOX_VCPUS = {
  TWO: 2,
  FOUR: 4,
  EIGHT: 8,
} as const;

export type SandboxVcpus = (typeof SANDBOX_VCPUS)[keyof typeof SANDBOX_VCPUS];

export const SANDBOX_VCPU_SIZES: readonly SandboxVcpus[] = Object.values(SANDBOX_VCPUS);

export const SANDBOX_RECORD_KIND = {
  SANDBOX: "sandbox",
  SNAPSHOT: "snapshot",
} as const;

export type SandboxRecordKind = (typeof SANDBOX_RECORD_KIND)[keyof typeof SANDBOX_RECORD_KIND];

export const DEVICE_ARCH = {
  ARM64: "arm64",
  X64: "x64",
} as const;

export type DeviceArch = (typeof DEVICE_ARCH)[keyof typeof DEVICE_ARCH];
