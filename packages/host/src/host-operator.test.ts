import { ACCOUNT_STATUS, type AccountSnapshot } from "@repo/credentials/snapshot";
import { GATEWAY_CLIENT_ROLE, GATEWAY_EVENT, GATEWAY_METHOD, gatewayHost } from "@repo/gateway";
import type { WireValue } from "@repo/wire";
import { Effect, Option } from "effect";
import { expect, it } from "vitest";
import { createHostOperator } from "./host-operator.js";

const SIGNED_OUT: AccountSnapshot = { status: ACCOUNT_STATUS.SIGNED_OUT };

function operatorOver(account: WireValue) {
  const reported: string[] = [];

  const gateway = gatewayHost({
    methods: { [GATEWAY_METHOD.ACCOUNT_SNAPSHOT]: () => Effect.succeed({ account }) },
    client: { clientId: "operator", role: GATEWAY_CLIENT_ROLE.OPERATOR },
  });

  const operator = createHostOperator({
    client: gateway,
    report: (message) => reported.push(message),
  });

  return { gateway, operator, reported };
}

it("an event told in another shape is reported and never heard, and the next is heard as the same object", () => {
  const { gateway, operator, reported } = operatorOver(SIGNED_OUT);
  const heard: AccountSnapshot[] = [];
  operator.on(GATEWAY_EVENT.ACCOUNT_CHANGED, (account) => heard.push(account));

  gateway.emit(GATEWAY_EVENT.ACCOUNT_CHANGED, { status: "elsewhere" });
  gateway.emit(GATEWAY_EVENT.ACCOUNT_CHANGED, SIGNED_OUT);

  expect(heard).toHaveLength(1);
  expect(heard[0]).toBe(SIGNED_OUT);
  expect(reported).toEqual(["the host told account.changed in a shape its client does not read"]);
});

it("a snapshot answered in another shape reads as none", () => {
  const read = (account: WireValue) =>
    Effect.runSync(operatorOver(account).operator.accountSnapshot());

  expect(read(SIGNED_OUT)).toEqual(Option.some(SIGNED_OUT));
  expect(read({ status: ACCOUNT_STATUS.SIGNED_IN })).toEqual(Option.none());
});
