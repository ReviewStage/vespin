import { afterEach, expect, it, vi } from "vitest";

afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
  vi.resetModules();
});

async function printedOnLoad(sessionSecret: string) {
  vi.resetModules();
  vi.stubEnv("BETTER_AUTH_SECRET", sessionSecret);
  vi.stubEnv("GITHUB_APP_CLIENT_SECRET", "private-github-secret");
  const printed = vi.spyOn(console, "log").mockImplementation(() => {});
  const unstructured = vi.spyOn(console, "error").mockImplementation(() => {});

  await import("./auth.js");
  expect(unstructured).not.toHaveBeenCalled();

  return printed.mock.calls.map(([line]) => String(line));
}

it("logs a missing session secret as one JSON line that holds no secret", async () => {
  const lines = await printedOnLoad("");
  expect(lines).toHaveLength(1);

  const [line = ""] = lines;
  expect(line).not.toContain("\n");
  expect(line).not.toContain("private-github-secret");
  expect(JSON.parse(line)).toMatchObject({
    level: "ERROR",
    message: "the auth service will refuse every request",
    annotations: { reason: "session_secret_missing" },
  });
});

it("logs nothing when the session secret is set", async () => {
  expect(await printedOnLoad("a-private-session-secret-of-enough-length")).toEqual([]);
});
