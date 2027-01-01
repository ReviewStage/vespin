import {
  PRODUCT_EVENT,
  PRODUCT_NOTIFICATION_PERMISSION,
  type ProductEvent,
  productEventFromWire,
} from "@repo/features/analytics";
import { expect, it, vi } from "vitest";
import { PERMISSION_STEP, type PermissionStep, permissionFunnel } from "./permission-funnel.js";
import type { PushFailure } from "./push-step.js";

const { UNDETERMINED, GRANTED, DENIED } = PRODUCT_NOTIFICATION_PERMISSION;

function funnelRig() {
  const captured: ProductEvent[] = [];
  const reported: { readonly step: PermissionStep; readonly failure: PushFailure }[] = [];

  const funnel = permissionFunnel({
    report: (step, failure) => reported.push({ step, failure }),
    capture: (event) => captured.push(event),
  });

  return { funnel, captured, reported };
}

it("counts the prompt and each change after it once, and not where a launch finds it", () => {
  const { funnel, captured } = funnelRig();

  funnel.asks();
  funnel.stands(UNDETERMINED);
  funnel.asks();
  funnel.stands(DENIED);
  funnel.stands(DENIED);
  funnel.asks();
  funnel.stands(GRANTED);

  expect(captured.map(({ name, properties }) => [name, properties])).toEqual([
    [PRODUCT_EVENT.NOTIFICATION_PERMISSION_ASK, {}],
    [
      PRODUCT_EVENT.NOTIFICATION_PERMISSION_CHANGE,
      { permission_from: UNDETERMINED, permission_to: DENIED },
    ],
    [
      PRODUCT_EVENT.NOTIFICATION_PERMISSION_CHANGE,
      { permission_from: DENIED, permission_to: GRANTED },
    ],
  ]);

  for (const event of captured) expect(productEventFromWire({ ...event })).toEqual(event);
});

it("reports a failed ask by its step and code, without a credential it names", () => {
  const logged = vi.spyOn(console, "error").mockImplementation(() => undefined);
  const { funnel, captured, reported } = funnelRig();
  const token = "0a1B2c3D".repeat(8);

  funnel.failed(
    PERMISSION_STEP.ASK,
    Object.assign(new Error(`Not allowed ${token}`), {
      code: "ERR_PERMISSIONS_REQUEST_NOTIFICATIONS",
    }),
  );

  expect(reported).toMatchObject([
    {
      step: PERMISSION_STEP.ASK,
      failure: { code: "ERR_PERMISSIONS_REQUEST_NOTIFICATIONS", level: "error" },
    },
  ]);
  expect(reported[0]?.failure.error.message).toContain("Not allowed [redacted]");
  expect(captured).toEqual([]);
  expect(JSON.stringify(logged.mock.calls)).not.toContain(token);
});
