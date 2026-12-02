import { COMPOSER_LOOK, type ComposerLook } from "@repo/ui";

export const REPLY_VARIANT = { FIRST: "first", REPLY: "reply", EDIT: "edit" } as const;

export type ReplyVariant = (typeof REPLY_VARIANT)[keyof typeof REPLY_VARIANT];

export const REPLY_LOOK: Record<ReplyVariant, ComposerLook> = {
  [REPLY_VARIANT.FIRST]: COMPOSER_LOOK.BARE,
  [REPLY_VARIANT.REPLY]: COMPOSER_LOOK.CARD,
  [REPLY_VARIANT.EDIT]: COMPOSER_LOOK.BARE,
};
