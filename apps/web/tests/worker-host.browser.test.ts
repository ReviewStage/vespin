import { it } from "@effect/vitest";
import { ACCOUNT_STATUS } from "@repo/credentials/snapshot";
import { workerUncaughtHint } from "@repo/features/sentry-reporting";
import { memoryStorage } from "@repo/host/web-store";
import { actPort, installActPort } from "@repo/panel/app-bridge";
import { createMemoryHistory } from "@tanstack/react-router";
import { Effect, Layer } from "effect";
import * as HttpClient from "effect/http/HttpClient";
import * as HttpClientResponse from "effect/http/HttpClientResponse";
import { afterEach, expect, vi } from "vitest";
import { chooseHostInWorker, hostRunsInWorker } from "../src/app/host-choice";
import { WebHostTag } from "../src/app/web-host";
import { composeWebInWorker } from "../src/app/worker-host";

const signedOutService = Layer.succeed(
  HttpClient.HttpClient,
  HttpClient.make((request, url) =>
    Effect.succeed(
      HttpClientResponse.fromWeb(
        request,
        url.pathname.endsWith("/get-session")
          ? Response.json(null)
          : new Response(null, { status: 401 }),
      ),
    ),
  ),
);

const ignored = () => undefined;

afterEach(() => {
  vi.unstubAllGlobals();
});

it("keeps the host on the page until the flag asks for its worker", () => {
  const storage = memoryStorage();
  expect(hostRunsInWorker(storage)).toBe(false);

  chooseHostInWorker(storage, true);
  expect(hostRunsInWorker(storage)).toBe(true);

  chooseHostInWorker(storage, false);
  expect(hostRunsInWorker(storage)).toBe(false);
});

it("keeps the host on the page where the browser refuses to read its storage", () => {
  const refuses = () => {
    throw new DOMException("Denied", "SecurityError");
  };

  expect(hostRunsInWorker({ getItem: refuses })).toBe(false);
  expect(() => chooseHostInWorker({ setItem: refuses, removeItem: refuses }, true)).not.toThrow();
});

it.live("stands the host on the page, and ends the worker, where the worker does not load", () =>
  Effect.gen(function* () {
    const started: string[] = [];
    const ended: string[] = [];
    const BrowserWorker = globalThis.Worker;

    vi.stubGlobal(
      "Worker",
      class extends BrowserWorker {
        readonly #name: string;

        constructor(url: string | URL, options?: WorkerOptions) {
          const host = String(url).includes("host-worker");
          super(host ? "/no-such-worker.js" : url, options);
          this.#name = host ? "host" : "other";
          started.push(this.#name);
        }

        override terminate(): void {
          ended.push(this.#name);
          super.terminate();
        }
      },
    );

    yield* Effect.gen(function* () {
      const web = yield* WebHostTag;
      yield* Effect.acquireRelease(
        Effect.sync(() => installActPort(web.actPort, web.actPortClient)),
        (uninstall) => Effect.sync(uninstall),
      );
      const bridge = yield* Effect.promise(() => web.bridge(actPort()));
      const read = yield* Effect.promise(() => bridge.requestAppState());

      expect(read.account).toEqual({ status: ACCOUNT_STATUS.SIGNED_OUT });
      expect(started.filter((name) => name === "host")).toEqual(["host"]);
      expect(ended).toContain("host");
    }).pipe(
      Effect.provide(
        composeWebInWorker({
          httpClient: signedOutService,
          fork: (effect) => void Effect.runFork(effect),
          history: createMemoryHistory(),
          fixture: undefined,
          captureException: () => "",
          metrics: { count: ignored, gauge: ignored, distribution: ignored },
        }),
      ),
      Effect.scoped,
    );
  }),
);

it.live("reports a worker that fails after it started, by the error's type alone", () =>
  Effect.gen(function* () {
    const hosts: Worker[] = [];
    const BrowserWorker = globalThis.Worker;

    vi.stubGlobal(
      "Worker",
      class extends BrowserWorker {
        constructor(url: string | URL, options?: WorkerOptions) {
          super(url, options);

          if (String(url).includes("host-worker")) hosts.push(this);
        }
      },
    );
    const captureException = vi.fn((_error: Error) => "");

    yield* Effect.gen(function* () {
      yield* WebHostTag;
      expect(captureException).not.toHaveBeenCalled();
      const [worker] = hosts;

      for (const message of ["Uncaught TypeError: the member's words", "the member's words"]) {
        worker?.dispatchEvent(new ErrorEvent("error", { message, filename: location.href }));
      }

      worker?.dispatchEvent(new MessageEvent("messageerror"));

      expect(captureException.mock.calls).toEqual(
        ["TypeError", "Error", "MessageError"].map((name) => [
          expect.objectContaining({ name }),
          workerUncaughtHint(),
        ]),
      );

      for (const [error] of captureException.mock.calls) {
        expect(error.message).not.toContain("member");
      }
    }).pipe(
      Effect.provide(
        composeWebInWorker({
          httpClient: signedOutService,
          fork: (effect) => void Effect.runFork(effect),
          history: createMemoryHistory(),
          fixture: undefined,
          captureException,
          metrics: { count: ignored, gauge: ignored, distribution: ignored },
        }),
      ),
      Effect.scoped,
    );
  }),
);
