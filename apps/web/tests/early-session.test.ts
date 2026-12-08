// @vitest-environment jsdom
import assert from "node:assert/strict";
import { afterEach, test, vi } from "vitest";

const SESSION_URL = new URL("/api/auth/get-session", location.origin);

const EARLY_BODY = '{"asked":"early"}';

const LATER_BODY = '{"asked":"later"}';

afterEach(() => {
  vi.restoreAllMocks();
  vi.resetModules();
});

async function earlySessionOver(early: typeof fetch) {
  const network = vi.spyOn(globalThis, "fetch").mockImplementationOnce(early);
  const { askSessionEarly, fetchTakingEarlySession } = await import("../src/app/early-session");

  askSessionEarly();
  network.mockImplementation(async (_input, init) => {
    init?.signal?.throwIfAborted();

    return new Response(LATER_BODY);
  });

  return { fetchTakingEarlySession };
}

test("the tab's first session read takes the answer asked at boot, and every later read asks again", async () => {
  const { fetchTakingEarlySession } = await earlySessionOver(async () => new Response(EARLY_BODY));

  const first = await fetchTakingEarlySession(SESSION_URL, { method: "GET" });
  const second = await fetchTakingEarlySession(SESSION_URL, { method: "GET" });

  assert.equal(await first.text(), EARLY_BODY);
  assert.equal(await second.text(), LATER_BODY);
});

test("a boot ask that failed leaves the first read to ask the network", async () => {
  const { fetchTakingEarlySession } = await earlySessionOver(async () => {
    throw new TypeError("Failed to fetch");
  });

  const first = await fetchTakingEarlySession(SESSION_URL, { method: "GET" });

  assert.equal(await first.text(), LATER_BODY);
});

test("a first read its caller cancels ends the boot ask with the caller's reason", async () => {
  let bootAsk: Promise<Response> | undefined;

  const { fetchTakingEarlySession } = await earlySessionOver((_input, init) => {
    bootAsk = new Promise<Response>((_resolve, reject) => {
      init?.signal?.addEventListener("abort", () => reject(init.signal?.reason), { once: true });
    });

    return bootAsk;
  });

  const caller = new AbortController();
  const reason = new Error("left the page");

  const first = fetchTakingEarlySession(SESSION_URL, { method: "GET", signal: caller.signal });

  caller.abort(reason);

  await assert.rejects(first, reason);
  assert.ok(bootAsk);
  await assert.rejects(bootAsk, reason);
});

test("a first read its caller canceled before asking leaves the boot answer to the next read", async () => {
  const { fetchTakingEarlySession } = await earlySessionOver(async () => new Response(EARLY_BODY));
  const caller = new AbortController();
  const reason = new Error("left the page");

  caller.abort(reason);

  await assert.rejects(
    fetchTakingEarlySession(SESSION_URL, { method: "GET", signal: caller.signal }),
    reason,
  );

  const next = await fetchTakingEarlySession(SESSION_URL, { method: "GET" });

  assert.equal(await next.text(), EARLY_BODY);
});
