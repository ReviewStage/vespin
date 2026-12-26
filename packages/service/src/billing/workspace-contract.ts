import { utcMonthOf } from "@repo/database/models/usage-charges";
import {
  recordMetronomeContract,
  recordMetronomeCustomer,
  type WorkspaceBilling,
} from "@repo/database/models/workspace-billing";
import { Effect } from "effect";
import type { MetronomeAccount } from "./billing-environment.js";
import { createMetronomeContract, createMetronomeCustomer } from "./metronome.js";

export const workspaceContract = Effect.fn("web/workspaceContract")(function* (
  account: MetronomeAccount,
  organizationId: string,
  standing: WorkspaceBilling | undefined,
  startingIn: Date,
) {
  const customerId =
    standing?.metronomeCustomerId ??
    (yield* recordMetronomeCustomer(
      organizationId,
      yield* createMetronomeCustomer(account, organizationId),
    )).metronomeCustomerId;

  if (standing?.metronomeContractId != null) {
    return { customerId, contractId: standing.metronomeContractId };
  }

  const contractId = yield* createMetronomeContract(account, {
    organizationId,
    customerId,
    startingAt: utcMonthOf(startingIn).from,
  });

  yield* recordMetronomeContract(organizationId, contractId);

  return { customerId, contractId };
});
