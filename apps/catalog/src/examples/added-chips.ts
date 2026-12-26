import { inviteesOf } from "@repo/features/workspace-invitation-wire";
import { EMAIL_CHIP_STATE, type EmailChip } from "@repo/ui";

export function addedChips(chips: readonly EmailChip[], words: string): readonly EmailChip[] {
  const added = inviteesOf(words)
    .filter((one) => !chips.some((chip) => chip.id === one.email.toLowerCase()))
    .map((one) => ({
      id: one.email.toLowerCase(),
      words: one.name ?? one.email,
      typed: one.typed,
      state: one.invitable ? EMAIL_CHIP_STATE.DRAFT : EMAIL_CHIP_STATE.BAD,
      reason: one.invitable ? undefined : "Not an email address",
    }));

  return [...chips, ...added];
}
