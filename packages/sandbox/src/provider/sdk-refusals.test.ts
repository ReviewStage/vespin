import assert from "node:assert/strict";
import { vercel } from "@computesdk/vercel";
import { APIError, Sandbox } from "@vercel/sandbox";
import { afterEach, it, vi } from "vitest";
import { REFUSAL, sandboxRefusal } from "../refusal.js";

const FIXTURE_CREDENTIAL = {
  token: "fixture-token",
  teamId: "team_fixture",
  projectId: "prj_fixture",
};

afterEach(() => {
  vi.restoreAllMocks();
});

it.each([
  {
    said: "a refused token the adapter rewrapped is the deployment's credential",
    response: new Response(null, { status: 401 }),
    server: "The token is not valid",
    code: REFUSAL.CREDENTIAL,
  },
  {
    said: "a taken name the adapter rewrapped as a project failure is a taken name",
    response: new Response(null, { status: 409 }),
    server: "A sandbox with this name already exists in the project",
    code: REFUSAL.NAME_TAKEN,
  },
])(
  "a create the provider refused keeps its status through the adapter: $said",
  async ({ response, server, code }) => {
    vi.spyOn(Sandbox, "create").mockRejectedValue(
      new APIError(response, { message: `Status code ${response.status} is not ok: ${server}` }),
    );

    await assert.rejects(vercel(FIXTURE_CREDENTIAL).instances.create({}), (cause) => {
      assert.equal(sandboxRefusal(cause).code, code);

      return true;
    });
  },
);

it("a 404 whose words name a snapshot but carry no code never forgets the snapshot", () => {
  const cause = Object.assign(new Error("Snapshot snap_fixture was not found"), { status: 404 });

  assert.equal(sandboxRefusal(cause).code, REFUSAL.GONE);
});
