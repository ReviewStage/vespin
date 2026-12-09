import { PRODUCT_NAME } from "@repo/features/product-name";

const SOURCE_MISSED_CHANNEL = "source_missed";

export const SOURCE_MISSED_NOTE =
  `From ${PRODUCT_NAME}: you were started from another agent's work, but the copy of its sandbox was gone when yours opened, so you start from a fresh checkout. ` +
  "Its uncommitted files and anything not pushed to its branch are not here. " +
  "Check what its branch holds before you go on, and tell the member what is missing if your task needs it.";

export function sourceMissedKey(agentId: string): string {
  return JSON.stringify([SOURCE_MISSED_CHANNEL, agentId]);
}
