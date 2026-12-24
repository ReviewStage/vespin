import { expect, it } from "@effect/vitest";
import { Cause, Context, Effect, ErrorReporter } from "effect";
import { HOSTED_HTTP_STATUS } from "../http/http.js";
import { queueConsumer } from "./queue-consumer.js";

const delivery = () =>
  new Request("https://app.test/api/queue", {
    method: "POST",
    headers: {
      "content-type": "application/json",
      "ce-type": "com.vercel.queue.v2beta",
      "ce-vqsqueuename": "test",
      "ce-vqsconsumergroup": "test",
      "ce-vqsmessageid": "message-1",
      "ce-vqsreceipthandle": "receipt-1",
    },
    body: "{}",
  });

it.effect("a consumer's defect is reported once, and an expected failure not at all", () =>
  Effect.gen(function* () {
    const defect = new TypeError("a defect");
    const reported: unknown[] = [];
    const recorder = ErrorReporter.make(({ cause }) => reported.push(Cause.squash(cause)));
    const services = Context.make(ErrorReporter.CurrentErrorReporters, new Set([recorder]));

    const delivered = (consumed: Effect.Effect<never, string>) =>
      Effect.promise(() => queueConsumer(services, () => consumed)(delivery()));

    const failed = yield* delivered(Effect.fail("refused"));
    expect(failed.status).toBe(HOSTED_HTTP_STATUS.INTERNAL_ERROR);
    expect(reported).toEqual([]);

    const died = yield* delivered(Effect.die(defect));
    expect(died.status).toBe(HOSTED_HTTP_STATUS.INTERNAL_ERROR);
    expect(reported).toEqual([defect]);
  }),
);
