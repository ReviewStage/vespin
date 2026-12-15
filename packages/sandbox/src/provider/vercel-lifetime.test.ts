import { vercel } from "@computesdk/vercel";
import { Session, Sandbox as VercelSandbox } from "@vercel/sandbox";
import { Duration } from "effect";
import { afterEach, expect, it, vi } from "vitest";
import { vercelEndsByOf } from "./states.js";

const NAME = "agent-sandbox-fixture";

const AT = Date.UTC(2026, 11, 9);

const SESSION_TIMEOUT = 60_000;

afterEach(() => {
  vi.restoreAllMocks();
  vi.useRealTimers();
});

function runningBox() {
  return new VercelSandbox({
    routes: [],
    session: {
      id: "sbx_session_fixture",
      memory: 4096,
      vcpus: 2,
      region: "iad1",
      timeout: SESSION_TIMEOUT,
      status: "running",
      requestedAt: AT,
      createdAt: AT,
      cwd: "/vercel/sandbox",
      updatedAt: AT,
    },
    sandbox: {
      name: NAME,
      persistent: false,
      createdAt: AT,
      updatedAt: AT,
      currentSessionId: "sbx_session_fixture",
      status: "running",
    },
  });
}

async function extendedOf(ms: number) {
  vi.useFakeTimers({ now: AT, toFake: ["Date"] });
  vi.spyOn(VercelSandbox, "get").mockResolvedValue(runningBox());
  const extend = vi.spyOn(Session.prototype, "extendTimeout").mockResolvedValue();

  const instance = await vercel({
    token: "fixture-token",
    teamId: "team_fixture",
    projectId: "prj_fixture",
  }).instances.getById(NAME);

  expect(instance?.extendLifetime).toBeDefined();
  await instance?.extendLifetime?.(ms);

  return {
    by: extend.mock.calls.map(([duration]) => duration),
    endsBy: instance ? vercelEndsByOf(instance) : undefined,
  };
}

async function extendedBy(ms: number) {
  return (await extendedOf(ms)).by;
}

it("a lifetime that outlasts the session by under a second asks Vercel for no extension", async () => {
  expect(await extendedBy(SESSION_TIMEOUT + 500)).toEqual([]);
});

it("a lifetime that outlasts the session extends it by the difference", async () => {
  expect(await extendedBy(SESSION_TIMEOUT + 30_000)).toEqual([30_000]);
});

it("a lifetime past a day from the session's start extends it only to a day, which it reads back as the latest it can run", async () => {
  const day = Duration.toMillis(Duration.days(1));

  expect(await extendedOf(day + Duration.toMillis(Duration.hours(1)))).toEqual({
    by: [day - SESSION_TIMEOUT],
    endsBy: AT + day,
  });
});
