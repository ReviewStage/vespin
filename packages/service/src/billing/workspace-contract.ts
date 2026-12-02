import {
  recordMetronomeContract,
  recordMetronomeCustomer,
  type WorkspaceBilling,
} from "@repo/database/models/workspace-billing";
import { Effect } from "effect";
import type { MetronomeAccount } from "./billing-environment.js";
import { createMetronomeContract, createMetronomeCustomer } from "./metronome.js";

function utcMonthStart(instant: Date): Date {
  return new Date(Date.UTC(instant.getUTCFullYear(), instant.getUTCMonth(), 1));
}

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
    startingAt: utcMonthStart(startingIn),
  });

  yield* recordMetronomeContract(organizationId, contractId);

  return { customerId, contractId };
});
