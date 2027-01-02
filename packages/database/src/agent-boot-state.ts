import { BOOT_FAILURE, BOOT_PHASE, BOOT_STEPS } from "@repo/features/agent-boot";
import { literalsOrNullReadingUnknown, literalsReadingUnknown } from "@repo/wire";
import { Schema } from "effect";

export const AgentBootStateSchema = Schema.Struct({
  attempt: Schema.Int,
  phase: Schema.Literals(Object.values(BOOT_PHASE)),
  phaseAt: Schema.DateFromMillis,
  deadlineAt: Schema.DateFromMillis,
  failure: Schema.NullOr(
    literalsReadingUnknown(Object.values(BOOT_FAILURE), BOOT_FAILURE.MACHINE_UNAVAILABLE),
  ),
  step: literalsOrNullReadingUnknown(BOOT_STEPS),
  createdAt: Schema.DateFromMillis,
});

export type AgentBootState = typeof AgentBootStateSchema.Encoded;
