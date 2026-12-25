export type { PresenceDoneAnswer } from "@repo/wire/account";

export const PRESENCE = {
  WINDOW_MS: 2 * 60_000,
  BEAT_EVERY_MS: 30_000,
} as const;
