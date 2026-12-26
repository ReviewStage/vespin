import { Schema as EffectSchema } from "effect";

export const READ_MARK = {
  READ: "read",
  SEEN: "seen",
  UNREAD: "unread",
} as const;

export type ReadMark = (typeof READ_MARK)[keyof typeof READ_MARK];

export const readMarkSchema = EffectSchema.Literals(Object.values(READ_MARK));
