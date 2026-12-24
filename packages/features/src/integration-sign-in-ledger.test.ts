import { Duration } from "effect";
import { expect, it } from "vitest";
import type { IntegrationStatusesAnswer } from "./integration-live.js";
import { nextSignInDeadline, SIGN_IN } from "./integration-sign-in.js";
import { signInLedgers } from "./integration-sign-in-ledger.js";
import {
  INTEGRATION_PROVIDER,
  INTEGRATION_STATUS,
  type IntegrationStatus,
} from "./integration-wire.js";

const SERVER = INTEGRATION_PROVIDER.LINEAR;

function answered(status: IntegrationStatus): IntegrationStatusesAnswer {
  // SAFETY: the ledger reads every provider by name, and one left out reads as not connected.
  const integrations = { [SERVER]: status } as IntegrationStatusesAnswer["integrations"];

  return { integrations };
}

function begun() {
  const clock = { now: 0 };
  const ledgerOf = signInLedgers(() => clock.now);
  const ledger = ledgerOf("ada", "acme");
  ledger.read(answered(INTEGRATION_STATUS.DISCONNECTED));
  ledger.begin(SERVER);

  return { clock, ledgerOf, ledger, kind: () => ledger.signIns().get(SERVER)?.kind };
}

it("shows a begun sign-in to every reader of the account's workspace, and to no other", () => {
  const { ledgerOf } = begun();

  expect(ledgerOf("ada", "acme").signIns().get(SERVER)?.kind).toBe(SIGN_IN.WAITING);
  expect(ledgerOf("ada", "other").signIns().size).toBe(0);
  expect(ledgerOf("bob", "other").signIns().size).toBe(0);
});

it("drops a canceled sign-in", async () => {
  const { ledger, kind } = begun();

  const canceled = ledger.cancel(SERVER, () =>
    Promise.resolve({ status: INTEGRATION_STATUS.DISCONNECTED }),
  );

  expect(kind()).toBeUndefined();
  expect(await canceled).toBe(true);
  expect(kind()).toBeUndefined();
});

it("puts a waiting sign-in back when its cancel is refused", async () => {
  const { ledger, kind } = begun();
  const waited = ledger.signIns().get(SERVER);

  expect(await ledger.cancel(SERVER, () => Promise.reject(new Error("offline")))).toBe(false);
  expect(kind()).toBe(SIGN_IN.WAITING);
  expect(ledger.signIns().get(SERVER)).toBe(waited);
});

it("waits anew when a cancel answers that the sign-in is still pending", async () => {
  const { clock, ledger } = begun();
  clock.now = 1_000;
  await ledger.cancel(SERVER, () => Promise.resolve({ status: INTEGRATION_STATUS.PENDING }));

  expect(nextSignInDeadline(ledger.signIns())).toBe(1_000 + Duration.toMillis("3 minutes"));
});

it("ends a sign-in still pending at its deadline as unfinished", () => {
  const { clock, ledger, kind } = begun();
  ledger.read(answered(INTEGRATION_STATUS.PENDING));
  clock.now = Duration.toMillis("3 minutes");
  ledger.deadlinePassed();

  expect(kind()).toBe(SIGN_IN.UNFINISHED);
  expect(nextSignInDeadline(ledger.signIns())).toBeUndefined();
});
