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

async function earlySessionOver(early: () => Promise<Response>) {
  const network = vi.spyOn(globalThis, "fetch").mockImplementationOnce(early);
  const { fetchTakingEarlySession } = await import("../src/app/early-session");
  network.mockImplementation(async () => new Response(LATER_BODY));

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
