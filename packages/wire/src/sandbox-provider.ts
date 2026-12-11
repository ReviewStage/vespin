import { Schema } from "effect";
import { readingUnknownAs } from "./lenient-read.js";

export const SANDBOX_PROVIDER = {
  VERCEL: "vercel",
  HOST: "host",
} as const;

export type SandboxProviderKey = (typeof SANDBOX_PROVIDER)[keyof typeof SANDBOX_PROVIDER];

export const SANDBOX_PROVIDER_KEYS: readonly SandboxProviderKey[] = Object.values(SANDBOX_PROVIDER);

export const DEFAULT_SANDBOX_PROVIDER: SandboxProviderKey = SANDBOX_PROVIDER.VERCEL;

export const StoredSandboxProviderSchema = readingUnknownAs(
  Schema.NullOr(Schema.Literals(SANDBOX_PROVIDER_KEYS)),
  null,
);
