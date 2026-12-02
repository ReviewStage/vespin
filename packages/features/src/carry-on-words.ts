import { CARRY_ON_REASON, type CarryOnReason } from "@repo/wire";
import { PRODUCT_NAME } from "./product-name.js";

const CARRY_ON_LINE_WORDS = {
  [CARRY_ON_REASON.HOST_RESTART]: `Interrupted when ${PRODUCT_NAME} stopped on the Mac · carried on by itself`,
  [CARRY_ON_REASON.RUNNER_LOST]:
    "Interrupted when the agent stopped answering · carried on by itself",
  [CARRY_ON_REASON.CONNECTION_LOST]:
    "Lost the connection to the provider · carried on when it came back",
} as const satisfies Record<CarryOnReason, string>;

export function carryOnLineWords(reason: CarryOnReason): string {
  return CARRY_ON_LINE_WORDS[reason];
}
