import { expect, it } from "@effect/vitest";
import { type ClientLink, createORPCClient, ORPCError } from "@orpc/client";
import type { Router } from "@orpc/server";
import { SENTRY_HOST_SPAN, SendSpans } from "@repo/features/sentry-tracing";
import { SentSendTrace } from "@repo/sync/send-trace";
import { Context, Deferred, Effect } from "effect";
import { afterEach, vi } from "vitest";
import { ACT_KIND } from "../acts.js";
import {
  ACT_ERROR,
  type ActPortCallContext,
  type ActPortClient,
  HOST_ACTS,
  WINDOW_SURFACE_ACT_KIND,
} from "../contract/index.js";
import { ActPress } from "../open-address.js";
import { type ActPortContext, actPortFor } from "./base.js";
import { createInProcessActLink } from "./in-process-link.js";
import { liveFollowProcedures } from "./live-follows.js";

const KIND = WINDOW_SURFACE_ACT_KIND.WINDOW_FOCUS_PANEL;

const act = actPortFor()[KIND];

const clientOf = (
  router: Router<ActPortContext>,
  {
    closed,
    services = Context.empty(),
    watch = (link) => link,
  }: {
    readonly closed?: AbortSignal;
    readonly services?: Context.Context<never>;
    readonly watch?: (link: ClientLink<ActPortCallContext>) => ClientLink<ActPortCallContext>;
  } = {},
): ActPortClient =>
  createORPCClient(
    watch(
      createInProcessActLink(
        router,
        () => ({
          actor: { sender: undefined, panel: true },
          trusted: true,
          "effect/context": services,
        }),
        closed,
      ),
    ),
  );

afterEach(() => {
  vi.restoreAllMocks();
});

it("answers through a wrapped link, with the press and a span of its trace around the act", async () => {
  const told: unknown[] = [];
  const pressed = { sentryTrace: "pressed" };
  const spanned = { sentryTrace: "spanned" };

  const services = Context.make(SendSpans, (trace, name) => {
    told.push([name, trace]);

    return { trace: spanned, end: (failed) => told.push({ failed }) };
  });

  const client = clientOf(
    {
      [KIND]: act.effect(function* () {
        told.push([yield* ActPress, yield* SentSendTrace]);
      }),
    },
    {
      services,
      watch: (link) => ({
        call: (path, input, options) => {
          told.push(path);

          return link.call(path, input, options);
        },
      }),
    },
  );

  await client[KIND](undefined, { context: { press: "press-1", trace: pressed } });

  expect(told).toEqual([
    [KIND],
    [SENTRY_HOST_SPAN.ACT, pressed],
    ["press-1", spanned],
    { failed: false },
  ]);
});

it("hands the caller a refusal's sentence without its cause, and logs nothing", async () => {
  const logged = vi.spyOn(console, "error").mockReturnValue(undefined);

  const client = clientOf({
    [KIND]: act.handler(({ errors }) => {
      throw errors.REFUSED({ message: "Not now.", cause: new Error("secret") });
    }),
  });

  const answer = client[KIND]();

  await expect(answer).rejects.toBeInstanceOf(ORPCError);
  await expect(answer).rejects.toMatchObject({
    code: ACT_ERROR.REFUSED,
    defined: true,
    message: "Not now.",
  });
  await expect(answer).rejects.not.toHaveProperty("cause");
  expect(logged).not.toHaveBeenCalled();
});

it("logs an unexpected failure and hands the caller the act's own refusal without it", async () => {
  const logged = vi.spyOn(console, "error").mockReturnValue(undefined);
  const broken = new Error("secret");

  const client = clientOf({
    [KIND]: act.handler(() => {
      throw broken;
    }),
  });

  const answer = client[KIND]();

  await expect(answer).rejects.toMatchObject({ code: ACT_ERROR.REFUSED, defined: true });
  await expect(answer).rejects.not.toHaveProperty("cause");
  expect(logged.mock.calls).toEqual([["An act failed on the act port.", broken]]);
});

it.effect("an abort rejects with its reason at once and interrupts the act", () =>
  Effect.gen(function* () {
    vi.spyOn(console, "error").mockReturnValue(undefined);
    const began = yield* Deferred.make<void>();
    const interrupted = yield* Deferred.make<void>();
    let runs = 0;

    const client = clientOf({
      [KIND]: act.effect(function* () {
        runs += 1;
        yield* Deferred.succeed(began, undefined);
        yield* Effect.onInterrupt(Effect.never, () => Deferred.succeed(interrupted, undefined));
      }),
    });

    const asked = new AbortController();
    const reason = new Error("Left the screen.");
    const call = () => client[KIND](undefined, { signal: asked.signal });
    const rejected = expect(call()).rejects.toBe(reason);
    yield* Deferred.await(began);
    asked.abort(reason);

    yield* Effect.promise(() => rejected);
    yield* Deferred.await(interrupted);

    yield* Effect.promise(() => expect(call()).rejects.toBe(reason));
    expect(runs).toBe(1);
  }),
);

it.effect.each(["return", "close"] as const)("a follow lets go of its hold on %s", (end) =>
  Effect.gen(function* () {
    const held = yield* Deferred.make<void>();
    const released = yield* Deferred.make<void>();
    const closing = new AbortController();
    const reason = new Error("The host closed.");

    const client = clientOf(
      liveFollowProcedures(HOST_ACTS, {
        AGENTS_SUGGESTION_FOLLOW: {
          hold: () =>
            Effect.acquireRelease(Deferred.succeed(held, undefined), () =>
              Deferred.succeed(released, undefined),
            ),
          retry: () => Effect.void,
        },
      }),
      { closed: closing.signal },
    );

    const stream = yield* Effect.promise(() =>
      client[ACT_KIND.AGENTS_SUGGESTION_FOLLOW]({ agentId: "agent-a" }),
    );

    const next = expect(stream.next());

    const ended =
      end === "close" ? next.rejects.toBe(reason) : next.resolves.toMatchObject({ done: true });

    yield* Deferred.await(held);

    if (end === "close") closing.abort(reason);
    else yield* Effect.promise(async () => stream.return?.(undefined));
    yield* Deferred.await(released);
    yield* Effect.promise(() => ended);
  }),
);
