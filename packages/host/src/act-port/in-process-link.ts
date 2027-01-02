import {
  AsyncIteratorClass,
  type ClientLink,
  createORPCErrorFromJson,
  toORPCError,
} from "@orpc/client";
import {
  createProcedureClient,
  getRouter,
  ORPCError,
  Procedure,
  type Router,
  unlazy,
} from "@orpc/server";
import { anyAbortSignal, isAsyncIteratorObject } from "@orpc/shared";
import type { ActPortCallContext } from "../contract/index.js";
import type { ActPortContext } from "./base.js";
import { servedAct } from "./served-act.js";

function unlessAborted<Answer>(
  signal: AbortSignal | undefined,
  work: () => Promise<Answer>,
): Promise<Answer> {
  if (signal === undefined) return work();

  return new Promise((resolve, reject) => {
    const abort = () => reject(signal.reason ?? new Error("The act was aborted."));

    if (signal.aborted) {
      abort();

      return;
    }

    signal.addEventListener("abort", abort);
    void work()
      .then(resolve, reject)
      .finally(() => signal.removeEventListener("abort", abort));
  });
}

function endedOnAbort<Event>(
  stream: AsyncIteratorObject<Event>,
  signal: AbortSignal | undefined,
): AsyncIteratorObject<Event> {
  if (signal === undefined) return stream;

  const end = () => {
    stream.return?.().catch(() => undefined);
  };

  if (signal.aborted) end();
  else signal.addEventListener("abort", end);

  return new AsyncIteratorClass(
    () => unlessAborted(signal, () => stream.next()),
    async () => {
      signal.removeEventListener("abort", end);
      await stream.return?.();
    },
  );
}

export function createInProcessActLink<Sender>(
  router: Router<ActPortContext<Sender>>,
  getContext: () => ActPortContext<Sender>,
  closed?: AbortSignal,
): ClientLink<ActPortCallContext> {
  return {
    call: (path, input, { context: sent, lastEventId, signal: asked }) => {
      const signal = anyAbortSignal([asked, closed]);

      return unlessAborted(signal, async () => {
        const { default: procedure } = await unlazy(getRouter(router, path));

        if (!(procedure instanceof Procedure)) throw new ORPCError("NOT_FOUND");

        try {
          const answer = await servedAct({ context: getContext(), procedure, sent }, (context) =>
            createProcedureClient(procedure, { context, path })(input, { lastEventId, signal }),
          );

          return isAsyncIteratorObject(answer) ? endedOnAbort(answer, signal) : answer;
        } catch (error) {
          const carried = toORPCError(error).toJSON();

          throw createORPCErrorFromJson(carried);
        }
      });
    },
  };
}
