import { Sandbox as VercelSandbox } from "@vercel/sandbox";

export const BOX_NAME = "agent-sandbox-fixture";

export const BOX_AT = Date.UTC(2026, 11, 9);

export const BOX_SESSION_TIMEOUT = 60_000;

export function runningBox() {
  return new VercelSandbox({
    routes: [],
    session: {
      id: "sbx_session_fixture",
      memory: 4096,
      vcpus: 2,
      region: "iad1",
      timeout: BOX_SESSION_TIMEOUT,
      status: "running",
      requestedAt: BOX_AT,
      createdAt: BOX_AT,
      cwd: "/vercel/sandbox",
      updatedAt: BOX_AT,
    },
    sandbox: {
      name: BOX_NAME,
      persistent: false,
      createdAt: BOX_AT,
      updatedAt: BOX_AT,
      currentSessionId: "sbx_session_fixture",
      status: "running",
    },
  });
}
