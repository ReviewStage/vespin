import {
  PRODUCT_EVENT,
  PRODUCT_PUSH_OUTCOME,
  PRODUCT_PUSH_STEP,
  type ProductEvent,
  type ProductPushStep,
  productEventFromWire,
} from "@repo/features/analytics";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { type PushFailure, pushSteps } from "./push-step.js";

const TOKEN = "0a1B2c3D".repeat(8);

let reported: { readonly step: ProductPushStep; readonly failure: PushFailure }[] = [];
let captured: ProductEvent[] = [];

const pushStep = pushSteps({
  report: (step, failure) => reported.push({ step, failure }),
  capture: (event) => captured.push(event),
});

const logged = vi.spyOn(console, "error");

beforeEach(() => {
  reported = [];
  captured = [];
  logged.mockReset().mockImplementation(() => undefined);
});

afterEach(() => {
  for (const event of captured) expect(productEventFromWire({ ...event })).toEqual(event);
});

const outcomes = () => captured.map(({ name, properties }) => [name, properties.push_outcome]);

it("counts a step that lands and reports nothing", async () => {
  const answer = await pushStep(PRODUCT_PUSH_STEP.REGISTER, async () => ({ done: true }));

  expect(answer).toEqual({ done: true });
  expect(outcomes()).toEqual([[PRODUCT_EVENT.PUSH_DEVICE_STEP, PRODUCT_PUSH_OUTCOME.DONE]]);
  expect(reported).toEqual([]);
});

it("reports a step the service refused or never answered by its code", async () => {
  const answer = await pushStep(PRODUCT_PUSH_STEP.UNREGISTER, async () => ({
    failure: "unanswered",
  }));

  expect(answer).toBeUndefined();
  expect(outcomes()).toEqual([[PRODUCT_EVENT.PUSH_DEVICE_STEP, PRODUCT_PUSH_OUTCOME.FAILED]]);
  expect(reported).toMatchObject([
    { step: PRODUCT_PUSH_STEP.UNREGISTER, failure: { code: "unanswered", level: "warning" } },
  ]);
});

it("reports a thrown step without the phone's token in any part of it", async () => {
  const cause = Object.assign(new Error(`Could not send ${TOKEN}`, { cause: { token: TOKEN } }), {
    code: "ERR_PUSH",
    input: { token: TOKEN },
  });

  const answer = await pushStep(PRODUCT_PUSH_STEP.TOKEN_READ, () => Promise.reject(cause));

  expect(answer).toBeUndefined();
  expect(outcomes()).toEqual([[PRODUCT_EVENT.PUSH_DEVICE_STEP, PRODUCT_PUSH_OUTCOME.FAILED]]);
  const [report] = reported;
  expect(report?.failure).toMatchObject({ code: "ERR_PUSH", level: "error" });
  expect(report?.failure.error.message).toContain("Could not send [redacted]");
  expect(report?.failure.error.cause).toBeUndefined();

  const sent = [report?.failure.error.stack, report?.failure, captured, logged.mock.calls];
  expect(JSON.stringify(sent)).not.toContain(TOKEN);
});
