import { joinWorkspace, openAccount, openWorkspace, WORKSPACE_ROLE } from "@repo/database/testing";
import type { WireBoundaryInput } from "@repo/wire";
import { type Context, Effect } from "effect";
import type { WebServices } from "../runtime.js";
import type { hostedFetchAsClient } from "./hosted-client.js";

const ORIGIN = "https://app.test";

export const installTeam = Effect.gen(function* () {
  const owner = yield* openAccount;
  const admin = yield* openAccount;
  const member = yield* openAccount;
  const stranger = yield* openAccount;
  const workspaceId = yield* openWorkspace(owner);
  yield* joinWorkspace(workspaceId, admin, WORKSPACE_ROLE.ADMIN);
  yield* joinWorkspace(workspaceId, member, WORKSPACE_ROLE.MEMBER);

  return { owner, admin, member, stranger, workspaceId };
});

export const signedInSender = (
  procedures: ReturnType<typeof hostedFetchAsClient>,
  context: Context.Context<never>,
) => {
  // SAFETY: a test provides only the services its procedures yield, which is all they read of the web runtime's.
  const webServices = context as Context.Context<WebServices>;

  return (path: string, userId: string, body?: WireBoundaryInput) =>
    Effect.gen(function* () {
      const response = yield* Effect.promise(() =>
        procedures(
          new Request(new URL(path, ORIGIN), {
            method: body === undefined ? "GET" : "POST",
            headers: {
              authorization: `Bearer ${userId}`,
              ...(body === undefined ? undefined : { "content-type": "application/json" }),
            },
            ...(body === undefined ? undefined : { body: JSON.stringify(body) }),
          }),
          webServices,
        ),
      );

      // SAFETY: the router answers JSON; the test compares it as the wire value it is.
      const answer = (yield* Effect.promise(() => response.json())) as WireBoundaryInput;

      return { status: response.status, body: answer };
    });
};
