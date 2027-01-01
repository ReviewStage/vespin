import type { RPCLinkOptions } from "@orpc/client/message-port";
import type { RPCHandlerOptions } from "@orpc/server/message-port";
import { Predicate } from "effect";

export interface IpcTiming {
  readonly queueMs: number;
  readonly workMs: number;
}

export type IpcTimed<Name extends string> = (name: Name, timing: IpcTiming) => void;

export function ipcTiming(roundTripMs: number, workMs: number): IpcTiming {
  return { queueMs: Math.max(0, roundTripMs - workMs), workMs };
}

const WORK_HEADER = "ipc-work-ms";

const CALL = Symbol("ipc-call");

interface TimedCall {
  workMs?: number;
}

interface Timed {
  readonly [CALL]?: TimedCall;
}

type WorkTimedHandling<Context extends object> = Required<
  Pick<RPCHandlerOptions<Context>, "routingInterceptors" | "clientInterceptors">
>;

type CallTimedLink<Context extends object> = Required<
  Pick<RPCLinkOptions<Context>, "interceptors" | "transportInterceptors">
>;

export function workTimedHandling<Context extends object>(): WorkTimedHandling<Context> {
  return {
    routingInterceptors: [
      async ({ next, context, ...options }) => {
        const call: TimedCall = {};
        const handled = await next({ ...options, context: { ...context, [CALL]: call } });

        if (!handled.matched || call.workMs === undefined) return handled;
        const { response } = handled;
        const headers = { ...response.headers, [WORK_HEADER]: String(call.workMs) };

        return { ...handled, response: { ...response, headers } };
      },
    ],
    clientInterceptors: [
      async ({ next, context }) => {
        // SAFETY: the routing interceptor above puts the call on every context it hands on.
        const call = (context as Timed)[CALL];
        const began = performance.now();

        try {
          return await next();
        } finally {
          if (call !== undefined) call.workMs = performance.now() - began;
        }
      },
    ],
  };
}

export function callTimedLink<Context extends object, Name extends string>(
  timed: IpcTimed<Name>,
): CallTimedLink<Context> {
  return {
    interceptors: [
      async ({ next, ...options }) => {
        const call: TimedCall = {};
        const began = performance.now();

        try {
          return await next({ ...options, context: { ...options.context, [CALL]: call } });
        } finally {
          const [name] = options.path;

          if (name !== undefined && call.workMs !== undefined)
            // SAFETY: the client made over this link names only the calls its own type declares.
            timed(name as Name, ipcTiming(performance.now() - began, call.workMs));
        }
      },
    ],
    transportInterceptors: [
      async ({ next, context }) => {
        const response = await next();
        const worked = response.headers[WORK_HEADER];
        // SAFETY: the interceptor above puts the call on every context it hands on.
        const call = (context as Timed)[CALL];

        if (call !== undefined && Predicate.isString(worked)) call.workMs = Number(worked);

        return response;
      },
    ],
  };
}
